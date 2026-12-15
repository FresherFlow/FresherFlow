/**
 * Closing-soon alerts for a single user, extracted from alerts.service.ts.
 * Sends at most one closing-soon alert per user per opportunity per day,
 * deduped via AlertDelivery and logged through logAlertDispatch.
 */

import prisma from '../../database/prisma';
import { filterAndRankOpportunitiesForUser, getClosingSoonHours, formatExpiresText, buildOpportunityUrl } from '@fresherflow/utils';
import type { Opportunity, Profile } from '@fresherflow/types';
import { AlertDispatchReason, AlertDispatchStatus, AlertKind } from '@fresherflow/database';
import { EmailService } from './email.service';
import { logAlertDispatch, newCorrelationId } from './alertsShared';

export async function sendClosingSoonForUser(
    frontendUrl: string,
    user: { id: string; email: string; fullName: string | null; profile: Profile | null },
    preference: { closingSoon: boolean; emailEnabled: boolean; minRelevanceScore: number },
    now: Date,
    activeOpportunities: Opportunity[],
    controls: { userAlertsEnabled: boolean; userEmailNotificationsEnabled: boolean }
): Promise<boolean> {
    if (!controls.userAlertsEnabled) return false;
    if (!preference.closingSoon) return false;
    if (!user.profile) return false;

    const ranked = filterAndRankOpportunitiesForUser(
        activeOpportunities,
        user.profile as Profile,
        user.id
    )
        .filter((item) => item.score >= (preference.minRelevanceScore || 35))
        .sort((a, b) => b.score - a.score);

    for (const item of ranked) {
        const hoursLeft = getClosingSoonHours(item.opportunity, now);
        if (!hoursLeft) continue;

        const dayKey = now.toISOString().slice(0, 10);
        const dedupeKey = `${user.id}:CLOSING_SOON:${item.opportunity.id}:${dayKey}`;
        // Rows below are written with :APP/:EMAIL suffixed keys, so the
        // dedupe lookup must query a suffixed key this function actually
        // writes — the bare base key can never match. The APP row is the
        // marker that an alert went out for this opportunity today.
        const appDedupeKey = `${dedupeKey}:APP`;
        const correlationId = newCorrelationId();
        const alreadySent = await prisma.alertDelivery.findUnique({ where: { dedupeKey: appDedupeKey } });
        if (alreadySent) {
            await logAlertDispatch({
                correlationId,
                userId: user.id,
                opportunityId: item.opportunity.id,
                kind: 'CLOSING_SOON' as AlertKind,
                status: AlertDispatchStatus.SKIPPED,
                reason: AlertDispatchReason.DEDUPE_HIT,
                dedupeKey: appDedupeKey,
            });
            continue;
        }

        const expiresText = formatExpiresText(hoursLeft);

        const shouldSendEmail = controls.userEmailNotificationsEnabled && preference.emailEnabled;

        let emailSent = false;
        if (shouldSendEmail) {
            try {
                await EmailService.sendClosingSoonAlert(user.email, user.fullName, {
                    title: item.opportunity.title,
                    company: item.opportunity.company,
                    expiresText,
                    applyUrl: buildOpportunityUrl(frontendUrl, item.opportunity.slug, item.opportunity.category),
                });
                emailSent = true;
            } catch (error) {
                await logAlertDispatch({
                    correlationId,
                    userId: user.id,
                    opportunityId: item.opportunity.id,
                    kind: 'CLOSING_SOON' as AlertKind,
                    channel: 'EMAIL',
                    status: AlertDispatchStatus.FAILED,
                    reason: AlertDispatchReason.CHANNEL_ERROR,
                    dedupeKey: `${dedupeKey}:EMAIL`,
                    errorMessage: error instanceof Error ? error.message : String(error),
                });
            }
        }

        await prisma.alertDelivery.createMany({
            data: [
                {
                    userId: user.id,
                    opportunityId: item.opportunity.id,
                    kind: 'CLOSING_SOON',
                    channel: 'APP',
                    dedupeKey: `${dedupeKey}:APP`,
                    metadata: JSON.stringify({ hoursLeft: Math.round(hoursLeft), relevanceScore: item.score }),
                },
                // Only record an EMAIL delivery when the email actually sent;
                // a failed send is already logged FAILED/CHANNEL_ERROR above.
                ...(shouldSendEmail && emailSent ? [{
                    userId: user.id,
                    opportunityId: item.opportunity.id,
                    kind: 'CLOSING_SOON' as const,
                    channel: 'EMAIL' as const,
                    dedupeKey: `${dedupeKey}:EMAIL`,
                    metadata: JSON.stringify({ hoursLeft: Math.round(hoursLeft), relevanceScore: item.score }),
                }] : [])
            ],
            skipDuplicates: true
        });
        await logAlertDispatch({
            correlationId,
            userId: user.id,
            opportunityId: item.opportunity.id,
            kind: 'CLOSING_SOON' as AlertKind,
            channel: 'APP',
            status: AlertDispatchStatus.SENT,
            reason: AlertDispatchReason.SENT_OK,
            dedupeKey: `${dedupeKey}:APP`,
        });
        return true;
    }
    return false;
}
