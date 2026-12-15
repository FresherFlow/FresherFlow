import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Alerts cycle orchestration (runAlertsCycle in alertsCycle.service.ts).
 *
 * Seam: the public cycle export observed at its module boundaries --
 * Prisma (infrastructure/database/prisma), @fresherflow/utils (env/logger),
 * the admin delivery controls, the public-site URL, the four per-user
 * sender modules and the registration producer (dynamic import).
 *
 * Pins two behaviours flagged by the event-reminder suite:
 *  1. The upcoming-events fetch lower bound matches the sender's minimum
 *     window (T0D starts at -0.5h), so events 31-60 minutes past due are
 *     not fetched every cycle only to be discarded as out-of-window.
 *  2. A sender failure for one user is isolated at the cycle level: it is
 *     logged with user/alert-type context and neither later alert types
 *     for that user nor any later user is aborted. Sender-level error
 *     propagation stays pinned by event-reminder-alerts.test.ts (matching
 *     daily-digest / closing-soon, which only isolate email-channel
 *     failures internally and propagate ranker/create failures).
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        opportunity: { findMany: vi.fn() },
        opportunityEvent: { findMany: vi.fn() },
        user: { findMany: vi.fn() },
    };
    const utilsMock = {
        env: {},
        logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    };
    const controlsMock = { getAdminDeliveryControls: vi.fn() };
    const runtimeMock = { getPublicSiteUrl: vi.fn() };
    const sendersMock = {
        sendDailyDigestForUser: vi.fn(),
        sendClosingSoonForUser: vi.fn(),
        sendEventRemindersForUser: vi.fn(),
        sendTrendingAlertsForUser: vi.fn(),
    };
    const registrationMock = { runRegistrationAlertsCycle: vi.fn() };
    return { prismaMock, utilsMock, controlsMock, runtimeMock, sendersMock, registrationMock };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
    prisma: h.prismaMock,
}));

vi.mock('@fresherflow/utils', () => h.utilsMock);

vi.mock('../infrastructure/services/platform/adminDeliveryControl.service', () => ({
    getAdminDeliveryControls: h.controlsMock.getAdminDeliveryControls,
}));

vi.mock('../utils/runtimeConfig', () => ({
    getPublicSiteUrl: h.runtimeMock.getPublicSiteUrl,
}));

vi.mock('../infrastructure/services/alerts/dailyDigestAlerts.service', () => ({
    sendDailyDigestForUser: h.sendersMock.sendDailyDigestForUser,
}));

vi.mock('../infrastructure/services/alerts/closingSoonAlerts.service', () => ({
    sendClosingSoonForUser: h.sendersMock.sendClosingSoonForUser,
}));

vi.mock('../infrastructure/services/alerts/eventReminderAlerts.service', () => ({
    sendEventRemindersForUser: h.sendersMock.sendEventRemindersForUser,
}));

vi.mock('../infrastructure/services/alerts/trendingAlerts.service', () => ({
    sendTrendingAlertsForUser: h.sendersMock.sendTrendingAlertsForUser,
}));

vi.mock('../infrastructure/services/alerts/registrationAlerts.service', () => ({
    runRegistrationAlertsCycle: h.registrationMock.runRegistrationAlertsCycle,
}));

import { runAlertsCycle } from '../infrastructure/services/alerts/alertsCycle.service';

const { prismaMock, utilsMock, controlsMock, runtimeMock, sendersMock, registrationMock } = h;

const NOW = new Date('2026-04-10T02:30:00.000Z');

function makeUser(id: string) {
    return {
        id,
        email: id + '@example.test',
        fullName: 'Test ' + id,
        profile: { id: 'profile-' + id },
        alertPreference: {
            enabled: true,
            emailEnabled: true,
            dailyDigest: true,
            closingSoon: true,
            minRelevanceScore: 35,
            preferredHour: 8,
            timezone: 'Asia/Kolkata',
            lastDigestSentAt: null,
        },
    };
}

function resetDefaultMocks() {
    controlsMock.getAdminDeliveryControls.mockResolvedValue({
        userAlertsEnabled: true,
        userEmailNotificationsEnabled: true,
        socialAutoPostingEnabled: true,
    });
    runtimeMock.getPublicSiteUrl.mockReturnValue('https://example.test');
    prismaMock.opportunity.findMany.mockResolvedValue([]);
    prismaMock.opportunityEvent.findMany.mockResolvedValue([]);
    prismaMock.user.findMany.mockResolvedValue([makeUser('user-1'), makeUser('user-2')]);
    sendersMock.sendDailyDigestForUser.mockResolvedValue(false);
    sendersMock.sendClosingSoonForUser.mockResolvedValue(false);
    sendersMock.sendEventRemindersForUser.mockResolvedValue(false);
    sendersMock.sendTrendingAlertsForUser.mockResolvedValue(false);
    registrationMock.runRegistrationAlertsCycle.mockResolvedValue({
        registrationOpen: 0,
        registrationClosing: 0,
        campusDrive: 0,
        closingSoonDeadline: 0,
    });
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.clearAllMocks();
    resetDefaultMocks();
});

afterEach(() => {
    vi.useRealTimers();
});

describe('runAlertsCycle event fetch window', () => {
    it('fetches upcoming events from the sender T0D lower bound (-30m), not -1h', async () => {
        await runAlertsCycle();

        expect(prismaMock.opportunityEvent.findMany).toHaveBeenCalledTimes(1);
        const arg = prismaMock.opportunityEvent.findMany.mock.calls[0][0];
        expect(arg.where.eventDate.gte).toEqual(new Date(NOW.getTime() - 30 * 60 * 1000));
        expect(arg.where.eventDate.lte).toEqual(new Date(NOW.getTime() + 4 * 24 * 60 * 60 * 1000));
    });
});

describe('runAlertsCycle per-user error isolation', () => {
    it('logs an event-reminder failure for the first user and still sends later types and users', async () => {
        const boom = new Error('ranker down');
        sendersMock.sendEventRemindersForUser.mockImplementation(async (_url: string, user: { id: string }) => {
            if (user.id === 'user-1') throw boom;
            return true;
        });
        sendersMock.sendDailyDigestForUser.mockResolvedValue(true);
        sendersMock.sendClosingSoonForUser.mockResolvedValue(true);
        sendersMock.sendTrendingAlertsForUser.mockResolvedValue(true);

        const result = await runAlertsCycle();

        // Later alert type for the failing user still ran.
        expect(sendersMock.sendTrendingAlertsForUser).toHaveBeenCalledTimes(2);
        // Every sender still ran for the second user.
        expect(sendersMock.sendDailyDigestForUser).toHaveBeenCalledTimes(2);
        expect(sendersMock.sendClosingSoonForUser).toHaveBeenCalledTimes(2);
        expect(sendersMock.sendEventRemindersForUser).toHaveBeenCalledTimes(2);
        // Failure logged with user / alert-type context; counts only
        // include the deliveries that actually succeeded.
        expect(utilsMock.logger.error).toHaveBeenCalledWith(
            expect.stringContaining('EVENT_REMINDER'),
            expect.objectContaining({ userId: 'user-1', alertType: 'EVENT_REMINDER', error: 'ranker down' }),
        );
        expect(result).toMatchObject({
            usersChecked: 2,
            digestSent: 2,
            closingSoonSent: 2,
            eventRemindersSent: 1,
            trendingSent: 2,
        });
    });

    it('isolates a daily-digest failure so later types for that user and later users still process', async () => {
        sendersMock.sendDailyDigestForUser.mockImplementation(async (_url: string, user: { id: string }) => {
            if (user.id === 'user-1') throw new Error('digest create failed');
            return true;
        });
        sendersMock.sendClosingSoonForUser.mockResolvedValue(true);
        sendersMock.sendEventRemindersForUser.mockResolvedValue(true);
        sendersMock.sendTrendingAlertsForUser.mockResolvedValue(true);

        const result = await runAlertsCycle();

        expect(sendersMock.sendClosingSoonForUser).toHaveBeenCalledTimes(2);
        expect(sendersMock.sendEventRemindersForUser).toHaveBeenCalledTimes(2);
        expect(sendersMock.sendTrendingAlertsForUser).toHaveBeenCalledTimes(2);
        expect(utilsMock.logger.error).toHaveBeenCalledWith(
            expect.stringContaining('DAILY_DIGEST'),
            expect.objectContaining({ userId: 'user-1', alertType: 'DAILY_DIGEST', error: 'digest create failed' }),
        );
        expect(result).toMatchObject({ usersChecked: 2, digestSent: 1, closingSoonSent: 2, eventRemindersSent: 2, trendingSent: 2 });
    });
});

describe('runAlertsCycle control and preference gates', () => {
    it('returns the early-exit shape without fetching when admin controls disable user alerts', async () => {
        controlsMock.getAdminDeliveryControls.mockResolvedValue({
            userAlertsEnabled: false,
            userEmailNotificationsEnabled: true,
            socialAutoPostingEnabled: true,
        });

        const result = await runAlertsCycle();

        // Early-exit shape as implemented: no trendingSent / registration keys.
        expect(result).toEqual({ usersChecked: 0, digestSent: 0, closingSoonSent: 0, eventRemindersSent: 0 });
        expect(prismaMock.opportunity.findMany).not.toHaveBeenCalled();
        expect(prismaMock.user.findMany).not.toHaveBeenCalled();
        expect(utilsMock.logger.info).toHaveBeenCalledWith(
            'Skipping alerts cycle because admin delivery controls disabled user alerts',
        );
    });

    it('passes the default preference object when a fetched user has a null alertPreference', async () => {
        // Defensive branch: the users query requires an enabled preference,
        // so this is unreachable with real rows, but the fallback object is
        // pinned here at the mocked-Prisma seam.
        prismaMock.user.findMany.mockResolvedValue([{ ...makeUser('user-1'), alertPreference: null }]);

        await runAlertsCycle();

        expect(sendersMock.sendDailyDigestForUser.mock.calls[0][2]).toEqual({
            enabled: true,
            emailEnabled: true,
            dailyDigest: true,
            closingSoon: true,
            minRelevanceScore: 35,
            preferredHour: 8,
            timezone: 'Asia/Kolkata',
            lastDigestSentAt: null,
        });
    });

    it('skips users with a disabled preference or no profile, still counting them as checked', async () => {
        const disabled = {
            ...makeUser('user-off'),
            alertPreference: { ...makeUser('user-off').alertPreference, enabled: false },
        };
        const noProfile = { ...makeUser('user-noprof'), profile: null };
        prismaMock.user.findMany.mockResolvedValue([disabled, noProfile, makeUser('user-good')]);

        const result = await runAlertsCycle();

        expect(sendersMock.sendDailyDigestForUser).toHaveBeenCalledTimes(1);
        expect(sendersMock.sendDailyDigestForUser.mock.calls[0][1]).toMatchObject({ id: 'user-good' });
        expect(result).toMatchObject({ usersChecked: 3, digestSent: 0, closingSoonSent: 0, eventRemindersSent: 0, trendingSent: 0 });
    });
});

describe('runAlertsCycle failure isolation details', () => {
    it('stringifies a non-Error sender failure in attemptSend and keeps later types/users running', async () => {
        sendersMock.sendDailyDigestForUser.mockImplementation(async (_url: string, user: { id: string }) => {
            if (user.id === 'user-1') {
                // Intentional non-Error throw: exercises the String(error) branch.
                throw 'digest-boom-string';
            }
            return true;
        });

        const result = await runAlertsCycle();

        expect(utilsMock.logger.error).toHaveBeenCalledWith(
            expect.stringContaining('DAILY_DIGEST'),
            expect.objectContaining({ userId: 'user-1', alertType: 'DAILY_DIGEST', error: 'digest-boom-string' }),
        );
        expect(sendersMock.sendClosingSoonForUser).toHaveBeenCalledTimes(2);
        expect(result).toMatchObject({ usersChecked: 2, digestSent: 1 });
    });

    it('logs a registration-cycle Error failure and still returns the core counts with zeroed registration counts', async () => {
        registrationMock.runRegistrationAlertsCycle.mockRejectedValue(new Error('registration db down'));
        sendersMock.sendDailyDigestForUser.mockResolvedValue(true);

        const result = await runAlertsCycle();

        expect(utilsMock.logger.warn).toHaveBeenCalledWith('[alerts] Registration alerts cycle failed', {
            error: 'registration db down',
        });
        expect(result).toEqual({
            usersChecked: 2,
            digestSent: 2,
            closingSoonSent: 0,
            eventRemindersSent: 0,
            trendingSent: 0,
            registrationOpen: 0,
            registrationClosing: 0,
            campusDrive: 0,
            closingSoonDeadline: 0,
        });
    });

    it('stringifies a non-Error registration-cycle failure', async () => {
        registrationMock.runRegistrationAlertsCycle.mockRejectedValue('reg-boom');

        const result = await runAlertsCycle();

        expect(utilsMock.logger.warn).toHaveBeenCalledWith('[alerts] Registration alerts cycle failed', {
            error: 'reg-boom',
        });
        expect(result).toMatchObject({ usersChecked: 2, registrationOpen: 0 });
    });
});
