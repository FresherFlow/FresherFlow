/**
 * Trending alerts for a single user, extracted from alerts.service.ts.
 * Sends the top-ranked trending opportunity at most once per user
 * (deduped via AlertDelivery).
 */

import prisma from '../../database/prisma';
import { filterAndRankOpportunitiesForUser, buildOpportunityUrl } from '@fresherflow/utils';
import type { Opportunity, Profile } from '@fresherflow/types';
import { EmailService } from './email.service';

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

    // Pick the top trending one that matches the user
    const item = ranked[0];
    const dedupeKey = `${user.id}:TRENDING:${item.opportunity.id}`;
    const alreadySent = await prisma.alertDelivery.findUnique({ where: { dedupeKey } });
    if (alreadySent) return false;

    const shouldSendEmail = controls.userEmailNotificationsEnabled && preference.emailEnabled;

    if (shouldSendEmail) {
        // Fallback to digest style if specific trending email isn't ready
        await EmailService.sendNewJobAlert(user.email, user.fullName, {
            title: `🔥 Trending: ${item.opportunity.title}`,
            company: item.opportunity.company,
            location: item.opportunity.locations?.[0] || 'Remote',
            applyUrl: buildOpportunityUrl(frontendUrl, item.opportunity.slug, item.opportunity.category),
        });
    }

    await prisma.alertDelivery.create({
        data: {
            userId: user.id,
            opportunityId: item.opportunity.id,
            kind: 'HIGHLIGHT',
            channel: 'APP',
            dedupeKey,
            metadata: JSON.stringify({
                trendingScore: item.opportunity.trendingScore,
                relevanceScore: item.score,
                type: 'TRENDING_ALERT'
            }),
        },
    });

    return true;
}
