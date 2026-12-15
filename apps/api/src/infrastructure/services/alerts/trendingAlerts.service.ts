/**
 * Trending alerts for a single user, extracted from alerts.service.ts.
 * Sends the top-ranked trending opportunity at most once per user
 * (deduped via AlertDelivery), falling through past already-sent items
 * to the first undelivered one. Mirrors the daily-digest / closing-soon
 * senders: the APP delivery row is the dedupe record and is created
 * first, the email is attempted afterwards and isolated (a channel
 * failure is logged FAILED/CHANNEL_ERROR and never loses the APP row).
 */

import prisma from '../../database/prisma';
import { filterAndRankOpportunitiesForUser, buildOpportunityUrl } from '@fresherflow/utils';
import type { Opportunity, Profile } from '@fresherflow/types';
import { AlertDispatchReason, AlertDispatchStatus, AlertKind } from '@fresherflow/database';
import { EmailService } from './email.service';
import { logAlertDispatch, newCorrelationId } from './alertsShared';

export async function sendTrendingAlertsForUser(
    frontendUrl: string,
    user: { id: string; email: string; fullName: string | null; profile: Profile | null },
    preference: { enabled: boolean; emailEnabled: boolean; minRelevanceScore: number },
    now: Date,
    trendingOpportunities: Opportunity[],
    controls: { userAlertsEnabled: boolean; userEmailNotificationsEnabled: boolean }
): Promise<boolean> {
    if (!controls.userAlertsEnabled) return false;
    if (!preference.enabled) return false;
    if (!user.profile) return false;

    const ranked = filterAndRankOpportunitiesForUser(
        trendingOpportunities,
        user.profile as Profile,
        user.id
    )
        .filter((item) => item.score >= (preference.minRelevanceScore || 40))
        .sort((a, b) => b.opportunity.trendingScore - a.opportunity.trendingScore);

    if (ranked.length === 0) return false;

    const shouldSendEmail = controls.userEmailNotificationsEnabled && preference.emailEnabled;

    for (const item of ranked) {
        const dedupeKey = `${user.id}:TRENDING:${item.opportunity.id}`;
        const correlationId = newCorrelationId();
        const alreadySent = await prisma.alertDelivery.findUnique({ where: { dedupeKey } });
        if (alreadySent) {
            await logAlertDispatch({
                correlationId,
                userId: user.id,
                opportunityId: item.opportunity.id,
                kind: 'HIGHLIGHT' as AlertKind,
                status: AlertDispatchStatus.SKIPPED,
                reason: AlertDispatchReason.DEDUPE_HIT,
                dedupeKey,
            });
            continue;
        }

        const metadata = JSON.stringify({
            trendingScore: item.opportunity.trendingScore,
            relevanceScore: item.score,
            type: 'TRENDING_ALERT'
        });

        // Create the APP delivery (dedupe record) first: a create failure
        // propagates before any email is sent, so a retry cannot re-email
        // without leaving a dedupe row behind.
        await prisma.alertDelivery.create({
            data: {
                userId: user.id,
                opportunityId: item.opportunity.id,
                kind: 'HIGHLIGHT',
                channel: 'APP',
                dedupeKey,
                metadata,
            },
        });

        let emailSent = false;
        if (shouldSendEmail) {
            try {
                // Fallback to digest style if specific trending email isn't ready
                await EmailService.sendNewJobAlert(user.email, user.fullName, {
                    title: `🔥 Trending: ${item.opportunity.title}`,
                    company: item.opportunity.company,
                    location: item.opportunity.locations?.[0] || 'Remote',
                    applyUrl: buildOpportunityUrl(frontendUrl, item.opportunity.slug, item.opportunity.category),
                });
                emailSent = true;
            } catch (error) {
                await logAlertDispatch({
                    correlationId,
                    userId: user.id,
                    opportunityId: item.opportunity.id,
                    kind: 'HIGHLIGHT' as AlertKind,
                    channel: 'EMAIL',
                    status: AlertDispatchStatus.FAILED,
                    reason: AlertDispatchReason.CHANNEL_ERROR,
                    dedupeKey: `${dedupeKey}:EMAIL`,
                    errorMessage: error instanceof Error ? error.message : String(error),
                });
            }
        }

        // Only record an EMAIL delivery when the email actually sent; a
        // failed send is already logged FAILED/CHANNEL_ERROR above.
        if (shouldSendEmail && emailSent) {
            await prisma.alertDelivery.create({
                data: {
                    userId: user.id,
                    opportunityId: item.opportunity.id,
                    kind: 'HIGHLIGHT',
                    channel: 'EMAIL',
                    dedupeKey: `${dedupeKey}:EMAIL`,
                    metadata,
                },
            });
        }

        await logAlertDispatch({
            correlationId,
            userId: user.id,
            opportunityId: item.opportunity.id,
            kind: 'HIGHLIGHT' as AlertKind,
            channel: 'APP',
            status: AlertDispatchStatus.SENT,
            reason: AlertDispatchReason.SENT_OK,
            dedupeKey,
        });
        return true;
    }
    return false;
}
