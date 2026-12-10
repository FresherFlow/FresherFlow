/**
 * Event reminder alerts for a single user, extracted from alerts.service.ts.
 * Reminds inside the T3D / T1D / T0D windows before an opportunity event,
 * deduped via AlertDelivery.
 */

import prisma from '../../database/prisma';
import { filterAndRankOpportunitiesForUser, buildOpportunityUrl } from '@fresherflow/utils';
import type { Opportunity, Profile } from '@fresherflow/types';
import type { OpportunityEvent } from './alertsShared';

export async function sendEventRemindersForUser(
    frontendUrl: string,
    user: { id: string; profile: Profile | null },
    preference: { enabled: boolean },
    now: Date,
    activeEvents: OpportunityEvent[],
    controls: { userAlertsEnabled: boolean }
): Promise<boolean> {
    if (!controls.userAlertsEnabled) return false;
    if (!preference.enabled) return false;
    if (!user.profile) return false;

    if (activeEvents.length === 0) return false;
    for (const event of activeEvents) {
        const ranked = filterAndRankOpportunitiesForUser(
            [event.opportunity as unknown as Opportunity],
            user.profile as Profile,
            user.id
        );
        if (ranked.length === 0) continue;

        const diffHours = (new Date(event.eventDate).getTime() - now.getTime()) / (1000 * 60 * 60);
        const windows = [
            { key: 'T3D', lower: 48, upper: 72 },
            { key: 'T1D', lower: 12, upper: 24 },
            { key: 'T0D', lower: -0.5, upper: 6 },
        ] as const;
        const window = windows.find((w) => diffHours >= w.lower && diffHours <= w.upper);
        if (!window) continue;

        const dedupeKey = `${user.id}:EVENT_REMINDER:${event.id}:${window.key}`;
        const exists = await prisma.alertDelivery.findUnique({ where: { dedupeKey } });
        if (exists) continue;

        await prisma.alertDelivery.create({
            data: {
                userId: user.id,
                opportunityId: event.opportunityId,
                kind: 'EVENT_REMINDER',
                channel: 'APP',
                dedupeKey,
                metadata: JSON.stringify({
                    eventId: event.id,
                    eventType: event.eventType,
                    eventTitle: event.title,
                    eventDate: event.eventDate,
                    reminderWindow: window.key,
                    sourceLink: event.sourceLink || null,
                    applyUrl: buildOpportunityUrl(frontendUrl, event.opportunity.slug, event.opportunity.category),
                })
            }
        });
        return true;
    }

    return false;
}
