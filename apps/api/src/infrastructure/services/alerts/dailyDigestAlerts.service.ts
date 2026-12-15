/**
 * Daily digest alerts for a single user, extracted from alerts.service.ts.
 * Sends at most one digest per user per day (timezone-aware), deduped via
 * AlertDelivery and logged through logAlertDispatch.
 */

import prisma from '../../database/prisma';
import { filterAndRankOpportunitiesForUser, getTimezoneParts, buildOpportunityUrl } from '@fresherflow/utils';
import type { Opportunity, Profile } from '@fresherflow/types';
import { AlertDispatchReason, AlertDispatchStatus, AlertKind } from '@fresherflow/database';
import { EmailService } from './email.service';
import { logAlertDispatch, newCorrelationId } from './alertsShared';

export async function sendDailyDigestForUser(
    frontendUrl: string,
    user: { id: string; email: string; fullName: string | null; profile: Profile | null },
    preference: { dailyDigest: boolean; timezone?: string; preferredHour: number; lastDigestSentAt?: Date | null; emailEnabled: boolean; minRelevanceScore: number },
    now: Date,
    activeOpportunities: Opportunity[],
    controls: { userAlertsEnabled: boolean; userEmailNotificationsEnabled: boolean }
): Promise<boolean> {
    if (!controls.userAlertsEnabled) return false;
    if (!preference.dailyDigest) return false;
    if (!user.profile) return false;

    const timezone = preference.timezone || 'Asia/Kolkata';
    const current = getTimezoneParts(now, timezone);
    if (current.hour !== preference.preferredHour) return false;

    if (preference.lastDigestSentAt) {
        const last = getTimezoneParts(new Date(preference.lastDigestSentAt), timezone);
        if (last.dateKey === current.dateKey) return false;
    }

    const ranked = filterAndRankOpportunitiesForUser(
        activeOpportunities,
        user.profile as Profile,
        user.id
    )
        .filter((item) => item.score >= (preference.minRelevanceScore || 35))
        .slice(0, 8);

    if (ranked.length === 0) return false;

    const dedupeKey = `${user.id}:DAILY_DIGEST:${current.dateKey}`;
    // Rows below are written with :APP/:EMAIL suffixed keys, so the dedupe
    // lookup must query a suffixed key this function actually writes —
    // the bare base key can never match. The APP row is the marker that a
    // digest went out today (it is written in the same transaction as
    // lastDigestSentAt, which is checked above).
    const appDedupeKey = `${dedupeKey}:APP`;
    const correlationId = newCorrelationId();
    const existing = await prisma.alertDelivery.findUnique({ where: { dedupeKey: appDedupeKey } });
    if (existing) {
        await logAlertDispatch({
            correlationId,
            userId: user.id,
            kind: 'DAILY_DIGEST' as AlertKind,
            status: AlertDispatchStatus.SKIPPED,
            reason: AlertDispatchReason.DEDUPE_HIT,
            dedupeKey: appDedupeKey,
        });
        return false;
    }

    const shouldSendEmail = controls.userEmailNotificationsEnabled && preference.emailEnabled;

    let emailSent = false;
    if (shouldSendEmail) {
        try {
            await EmailService.sendOpportunityDigest(
                user.email,
                user.fullName,
                ranked.map((item) => ({
                    title: item.opportunity.title,
                    company: item.opportunity.company,
                    location: item.opportunity.locations?.[0] || null,
                    applyUrl: buildOpportunityUrl(frontendUrl, item.opportunity.slug, item.opportunity.category),
                }))
            );
            emailSent = true;
        } catch (error) {
            await logAlertDispatch({
                correlationId,
                userId: user.id,
                kind: 'DAILY_DIGEST' as AlertKind,
                channel: 'EMAIL',
                status: AlertDispatchStatus.FAILED,
                reason: AlertDispatchReason.CHANNEL_ERROR,
                dedupeKey: `${dedupeKey}:EMAIL`,
                errorMessage: error instanceof Error ? error.message : String(error),
            });
        }
    }

    const operations = [
        prisma.alertDelivery.create({
            data: {
                userId: user.id,
                kind: 'DAILY_DIGEST',
                channel: 'APP',
                dedupeKey: `${dedupeKey}:APP`,
                metadata: JSON.stringify({
                    count: ranked.length,
                    opportunityIds: ranked.map((item) => item.opportunity.id),
                    generatedAt: now.toISOString(),
                    rankVersion: 'v1'
                }),
            },
        }),
        prisma.alertPreference.update({
            where: { userId: user.id },
            data: { lastDigestSentAt: now },
        }),
    ];

    // Only record an EMAIL delivery when the email actually sent; a failed
    // send is already logged FAILED/CHANNEL_ERROR above.
    if (shouldSendEmail && emailSent) {
        operations.unshift(
            prisma.alertDelivery.create({
                data: {
                    userId: user.id,
                    kind: 'DAILY_DIGEST',
                    channel: 'EMAIL',
                    dedupeKey: `${dedupeKey}:EMAIL`,
                    metadata: JSON.stringify({ count: ranked.length }),
                },
            })
        );
    }

    await prisma.$transaction(operations);
    await logAlertDispatch({
        correlationId,
        userId: user.id,
        kind: 'DAILY_DIGEST' as AlertKind,
        channel: 'APP',
        status: AlertDispatchStatus.SENT,
        reason: AlertDispatchReason.SENT_OK,
        dedupeKey: `${dedupeKey}:APP`,
    });
    return true;
}
