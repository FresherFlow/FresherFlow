/**
 * Alerts cycle orchestration, extracted from alerts.service.ts.
 *
 * Fetches the active opportunities / events / trending set and the
 * alert-enabled users once per cycle, then delegates per-user delivery to
 * the daily-digest, closing-soon, event-reminder and trending modules.
 * Registration / campus-drive producers share the same cycle (dynamic
 * import, so a failure there never fails the core counts).
 */

import prisma from '../../database/prisma';
import { OpportunityStatus, Opportunity, Profile } from '@fresherflow/types';
import { env, logger } from '@fresherflow/utils';
import { getAdminDeliveryControls } from '../platform/adminDeliveryControl.service';
import { getPublicSiteUrl } from '../../../utils/runtimeConfig';
import { sendDailyDigestForUser } from './dailyDigestAlerts.service';
import { sendClosingSoonForUser } from './closingSoonAlerts.service';
import { sendEventRemindersForUser } from './eventReminderAlerts.service';
import { sendTrendingAlertsForUser } from './trendingAlerts.service';
import type { OpportunityEvent } from './alertsShared';

export async function runAlertsCycle() {

    const now = new Date();
    const frontendUrl = getPublicSiteUrl();
    const maxUsers = Number(env.ALERTS_MAX_USERS || 250);
    const maxOpportunities = Number(env.ALERTS_MAX_OPPORTUNITIES || 120);
    const maxEvents = Number(env.ALERTS_MAX_EVENTS || 80);
    const deliveryControls = await getAdminDeliveryControls();

    if (!deliveryControls.userAlertsEnabled) {
        logger.info('Skipping alerts cycle because admin delivery controls disabled user alerts');
        return { usersChecked: 0, digestSent: 0, closingSoonSent: 0, eventRemindersSent: 0 };
    }

    // OPTIMIZATION: Fetch active data ONCE per cycle instead of per user (saves thousands of DB calls)
    const [activeOpportunities, activeEvents, trendingOpportunities] = await Promise.all([
        prisma.opportunity.findMany({
            where: {
                status: OpportunityStatus.PUBLISHED,
                deletedAt: null,
                expiredAt: null,
                OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
            },
            include: { driveDetails: true },
            orderBy: { postedAt: 'desc' },
            take: maxOpportunities,
        }) as unknown as Promise<Opportunity[]>,
        prisma.opportunityEvent.findMany({
            where: {
                eventDate: {
                    // Matches the sender's minimum window (T0D lower bound -0.5h in
                    // eventReminderAlerts.service.ts); a wider grace would fetch
                    // events that can never be reminded.
                    gte: new Date(now.getTime() - 30 * 60 * 1000),
                    lte: new Date(now.getTime() + 4 * 24 * 60 * 60 * 1000),
                },
                opportunity: {
                    status: OpportunityStatus.PUBLISHED,
                    deletedAt: null,
                }
            },
            include: {
                opportunity: {
                    include: { driveDetails: true }
                }
            },
            orderBy: { eventDate: 'asc' },
            take: maxEvents
        }),
        prisma.opportunity.findMany({
            where: {
                status: OpportunityStatus.PUBLISHED,
                deletedAt: null,
                trendingScore: { gt: 1.0 }
            },
            orderBy: { trendingScore: 'desc' },
            take: 10
        }) as unknown as Promise<Opportunity[]>
    ]);

    const users = await prisma.user.findMany({
        where: {
            role: { in: ['USER', 'ADMIN'] },
            profile: { isNot: null },
            alertPreference: {
                is: {
                    enabled: true,
                }
            }
        },
        select: {
            id: true,
            email: true,
            fullName: true,
            profile: true,
            alertPreference: true,
        },
        take: maxUsers,
    });

    let digestSent = 0;
    let closingSoonSent = 0;
    let eventRemindersSent = 0;
    let trendingSent = 0;

    for (const user of users) {
        const preference = (user.alertPreference as {
            enabled: boolean;
            emailEnabled: boolean;
            dailyDigest: boolean;
            closingSoon: boolean;
            minRelevanceScore: number;
            preferredHour: number;
            timezone: string;
            lastDigestSentAt: Date | null;
        }) ?? {
            enabled: true,
            emailEnabled: true,
            dailyDigest: true,
            closingSoon: true,
            minRelevanceScore: 35,
            preferredHour: 8,
            timezone: 'Asia/Kolkata',
            lastDigestSentAt: null,
        };

        if (!preference.enabled || !user.profile) {
            continue;
        }

        // Isolate each sender at the cycle level: sibling senders only
        // contain email-channel failures internally (logAlertDispatch
        // FAILED/CHANNEL_ERROR) and propagate ranker/create failures, so
        // one user's failure must not abort later alert types or users.
        const attemptSend = async (alertType: string, send: () => Promise<boolean>): Promise<boolean> => {
            try {
                return await send();
            } catch (error) {
                logger.error(`[alerts] ${alertType} alert failed`, {
                    userId: user.id,
                    alertType,
                    error: error instanceof Error ? error.message : String(error),
                });
                return false;
            }
        };

        const sentDigest = await attemptSend('DAILY_DIGEST', () => sendDailyDigestForUser(frontendUrl, user as unknown as { id: string; email: string; fullName: string | null; profile: Profile | null }, preference, now, activeOpportunities as Opportunity[], deliveryControls));
        const sentClosingSoon = await attemptSend('CLOSING_SOON', () => sendClosingSoonForUser(frontendUrl, user as unknown as { id: string; email: string; fullName: string | null; profile: Profile | null }, preference, now, activeOpportunities as Opportunity[], deliveryControls));
        const sentEventReminder = await attemptSend('EVENT_REMINDER', () => sendEventRemindersForUser(frontendUrl, user as unknown as { id: string; profile: Profile | null }, preference, now, activeEvents as unknown as OpportunityEvent[], deliveryControls));
        const sentTrending = await attemptSend('TRENDING', () => sendTrendingAlertsForUser(frontendUrl, user as unknown as { id: string; email: string; fullName: string | null; profile: Profile | null }, preference, now, trendingOpportunities, deliveryControls));

        if (sentDigest) digestSent += 1;
        if (sentClosingSoon) closingSoonSent += 1;
        if (sentEventReminder) eventRemindersSent += 1;
        if (sentTrending) trendingSent += 1;
    }

    logger.info('Alerts cycle completed', {
        usersChecked: users.length,
        digestSent,
        closingSoonSent,
        eventRemindersSent,
        trendingSent
    });

    // Phase 7 registration / campus-drive producers share the same cycle so one
    // cron tick covers every alert kind. Failures here never fail the core
    // digest/closing counts above.
    let registration: { registrationOpen: number; registrationClosing: number; campusDrive: number; closingSoonDeadline: number } = {
        registrationOpen: 0,
        registrationClosing: 0,
        campusDrive: 0,
        closingSoonDeadline: 0,
    };
    try {
        const { runRegistrationAlertsCycle } = await import('./registrationAlerts.service');
        registration = await runRegistrationAlertsCycle(now);
    } catch (error) {
        logger.warn('[alerts] Registration alerts cycle failed', {
            error: error instanceof Error ? error.message : String(error),
        });
    }

    return { usersChecked: users.length, digestSent, closingSoonSent, eventRemindersSent, trendingSent, ...registration };
}
