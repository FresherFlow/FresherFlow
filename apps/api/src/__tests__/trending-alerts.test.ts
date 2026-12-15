import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Opportunity, Profile } from '@fresherflow/types';

/**
 * Trending per-user slice of trendingAlerts.service.ts
 * (sendTrendingAlertsForUser), following daily-digest-alerts.test.ts /
 * closing-soon-alerts.test.ts / event-reminder-alerts.test.ts.
 *
 * Before this suite the file sat at 0% lines (0/16), 0% branches (0/18),
 * 0/21 statements and 0/3 functions in a scoped coverage run with the
 * sibling alert suites (alerts-cycle mocks this sender, so it never
 * exercised the real module).
 *
 * Seam: the public export observed at its module boundaries -- Prisma
 * (infrastructure/database/prisma), the @fresherflow/utils ranker/URL
 * helpers, EmailService and alertsShared (logAlertDispatch), mirroring
 * daily-digest-alerts.test.ts / closing-soon-alerts.test.ts. alertsCycle
 * isolates per-user failures at cycle level; sender-level propagation of
 * ranker/create failures is still pinned here (Bug 5: unchanged).
 *
 * Fix notes (previously characterized bugs, now fixed to the sibling pattern):
 * - // Fix: Bug 1/2 -- the APP (HIGHLIGHT) delivery row is created FIRST
 *   (dedupe record), then the email is attempted in a try/catch; an email
 *   failure logs FAILED/CHANNEL_ERROR via logAlertDispatch and the function
 *   still returns true (APP delivered), like daily-digest / closing-soon.
 * - // Fix: Bug 3 -- on email success an EMAIL AlertDelivery row is also
 *   recorded with dedupeKey `${dedupeKey}:EMAIL`; the dedupe lookup stays
 *   on the base APP key (`user-1:TRENDING:opp-1`).
 * - // Fix: Bug 4 -- ranked items above the floor are probed in order;
 *   deduped items are skipped (SKIPPED/DEDUPE_HIT logged) and the first
 *   undelivered item is delivered (max one alert per call).
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        alertDelivery: {
            findUnique: vi.fn(),
            create: vi.fn(),
        },
    };
    const utilsMock = {
        filterAndRankOpportunitiesForUser: vi.fn(),
        buildOpportunityUrl: vi.fn(),
    };
    const emailMock = {
        sendNewJobAlert: vi.fn(),
    };
    const sharedMock = {
        logAlertDispatch: vi.fn(),
        newCorrelationId: vi.fn(),
    };
    return { prismaMock, utilsMock, emailMock, sharedMock };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
    prisma: h.prismaMock,
}));

vi.mock('@fresherflow/database', async () => ({
    ...(await import('./helpers/dbEnums')),
    prisma: h.prismaMock,
    redis: {},
}));

vi.mock('@fresherflow/utils', () => h.utilsMock);

vi.mock('../infrastructure/services/alerts/email.service', () => ({
    EmailService: { sendNewJobAlert: h.emailMock.sendNewJobAlert },
}));

vi.mock('../infrastructure/services/alerts/alertsShared', () => ({
    logAlertDispatch: h.sharedMock.logAlertDispatch,
    newCorrelationId: h.sharedMock.newCorrelationId,
}));

import { sendTrendingAlertsForUser } from '../infrastructure/services/alerts/trendingAlerts.service';

const { prismaMock, utilsMock, emailMock, sharedMock } = h;

const NOW = new Date('2026-04-10T02:30:00.000Z');
const FRONTEND_URL = 'https://example.test';
const USER_ID = 'user-1';

function opportunityRow(id: string, overrides: Record<string, unknown> = {}) {
    return {
        id,
        slug: id,
        title: 'Title ' + id,
        company: 'Company ' + id,
        category: 'EMPLOYMENT',
        locations: ['City ' + id],
        trendingScore: 12.5,
        ...overrides,
    };
}

const OPP_1 = opportunityRow('opp-1');
const OPP_2 = opportunityRow('opp-2', { trendingScore: 3.5 });

function makeUser(overrides: Record<string, unknown> = {}) {
    return {
        id: USER_ID,
        email: 'user@example.test',
        fullName: 'Test User',
        profile: { id: 'profile-1' } as unknown as Profile,
        ...overrides,
    };
}

function makePreference(overrides: Record<string, unknown> = {}) {
    return {
        enabled: true,
        emailEnabled: true,
        minRelevanceScore: 40,
        ...overrides,
    };
}

const CONTROLS_ON = { userAlertsEnabled: true, userEmailNotificationsEnabled: true };

function rankedItem(opportunity: Record<string, unknown>, score: number) {
    return { opportunity, score };
}

function deliveryCreateByChannel(channel: string) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const call = prismaMock.alertDelivery.create.mock.calls.find((c: any[]) => c[0]?.data?.channel === channel);
    return call?.[0];
}

function resetDefaultMocks() {
    utilsMock.filterAndRankOpportunitiesForUser.mockReturnValue([rankedItem(OPP_1, 90)]);
    utilsMock.buildOpportunityUrl.mockImplementation(
        (frontendUrl: string, slug: string, category?: string) =>
            frontendUrl + '/' + (category === 'GOVERNMENT' ? 'govt' : 'jobs') + '/' + slug,
    );
    emailMock.sendNewJobAlert.mockResolvedValue(undefined);
    sharedMock.newCorrelationId.mockReturnValue('corr-fixed-1');
    sharedMock.logAlertDispatch.mockResolvedValue(undefined);
    prismaMock.alertDelivery.findUnique.mockResolvedValue(null);
    prismaMock.alertDelivery.create.mockResolvedValue({ id: 'ad-1' });
}

beforeEach(() => {
    vi.clearAllMocks();
    resetDefaultMocks();
});

describe('sendTrendingAlertsForUser gates', () => {
    it('returns false without ranking when admin controls disable user alerts', async () => {
        const result = await sendTrendingAlertsForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference(),
            NOW,
            [OPP_1 as unknown as Opportunity],
            { userAlertsEnabled: false, userEmailNotificationsEnabled: true },
        );

        expect(result).toBe(false);
        expect(utilsMock.filterAndRankOpportunitiesForUser).not.toHaveBeenCalled();
        expect(prismaMock.alertDelivery.findUnique).not.toHaveBeenCalled();
        expect(prismaMock.alertDelivery.create).not.toHaveBeenCalled();
        expect(emailMock.sendNewJobAlert).not.toHaveBeenCalled();
    });

    it('returns false without ranking when the user disabled the trending preference (enabled)', async () => {
        const result = await sendTrendingAlertsForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference({ enabled: false }),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(false);
        expect(utilsMock.filterAndRankOpportunitiesForUser).not.toHaveBeenCalled();
        expect(prismaMock.alertDelivery.create).not.toHaveBeenCalled();
        expect(emailMock.sendNewJobAlert).not.toHaveBeenCalled();
    });

    it('returns false without ranking when the user has no profile', async () => {
        const result = await sendTrendingAlertsForUser(
            FRONTEND_URL,
            makeUser({ profile: null }),
            makePreference(),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(false);
        expect(utilsMock.filterAndRankOpportunitiesForUser).not.toHaveBeenCalled();
        expect(prismaMock.alertDelivery.findUnique).not.toHaveBeenCalled();
        expect(prismaMock.alertDelivery.create).not.toHaveBeenCalled();
        expect(emailMock.sendNewJobAlert).not.toHaveBeenCalled();
    });
});

describe('sendTrendingAlertsForUser ranking and score floor', () => {
    it('ranks with the trending opportunities, the user profile and the user id', async () => {
        const user = makeUser();
        const trending = [OPP_1, OPP_2] as unknown as Opportunity[];

        await sendTrendingAlertsForUser(FRONTEND_URL, user, makePreference(), NOW, trending, CONTROLS_ON);

        expect(utilsMock.filterAndRankOpportunitiesForUser).toHaveBeenCalledTimes(1);
        expect(utilsMock.filterAndRankOpportunitiesForUser.mock.calls[0][0]).toBe(trending);
        expect(utilsMock.filterAndRankOpportunitiesForUser.mock.calls[0][1]).toBe(user.profile);
        expect(utilsMock.filterAndRankOpportunitiesForUser.mock.calls[0][2]).toBe(USER_ID);
    });

    it('picks the highest trendingScore above the floor, not the highest relevance score or first ranked item', async () => {
        const lowTrend = opportunityRow('opp-low-trend', { trendingScore: 1.5 });
        const highTrend = opportunityRow('opp-high-trend', { trendingScore: 9.5 });
        utilsMock.filterAndRankOpportunitiesForUser.mockReturnValue([
            rankedItem(lowTrend, 95),
            rankedItem(highTrend, 60),
        ]);

        const result = await sendTrendingAlertsForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference({ minRelevanceScore: 40 }),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        expect(prismaMock.alertDelivery.findUnique).toHaveBeenCalledWith({
            where: { dedupeKey: 'user-1:TRENDING:opp-high-trend' },
        });
        expect(emailMock.sendNewJobAlert.mock.calls[0][2].title).toBe('🔥 Trending: Title opp-high-trend');
        const metadata = JSON.parse(prismaMock.alertDelivery.create.mock.calls[0][0].data.metadata);
        expect(metadata).toEqual({ trendingScore: 9.5, relevanceScore: 60, type: 'TRENDING_ALERT' });
    });

    it('falls back to a score floor of 40 when minRelevanceScore is 0, keeping the exact-boundary item only', async () => {
        // The below-floor item has the far higher trendingScore, so it would
        // win the sort if the (0 || 40) fallback did not drop it.
        const below = opportunityRow('opp-below', { trendingScore: 100 });
        const atFloor = opportunityRow('opp-at-floor', { trendingScore: 10 });
        utilsMock.filterAndRankOpportunitiesForUser.mockReturnValue([
            rankedItem(below, 39),
            rankedItem(atFloor, 40),
        ]);

        const result = await sendTrendingAlertsForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference({ minRelevanceScore: 0 }),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        expect(prismaMock.alertDelivery.findUnique).toHaveBeenCalledWith({
            where: { dedupeKey: 'user-1:TRENDING:opp-at-floor' },
        });
    });

    it('uses an explicit truthy minRelevanceScore as the floor, keeping the exact-boundary item', async () => {
        const below = opportunityRow('opp-below-50', { trendingScore: 100 });
        const atFloor = opportunityRow('opp-at-50', { trendingScore: 5 });
        utilsMock.filterAndRankOpportunitiesForUser.mockReturnValue([
            rankedItem(below, 49),
            rankedItem(atFloor, 50),
        ]);

        const result = await sendTrendingAlertsForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference({ minRelevanceScore: 50 }),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        expect(prismaMock.alertDelivery.findUnique).toHaveBeenCalledWith({
            where: { dedupeKey: 'user-1:TRENDING:opp-at-50' },
        });
    });

    it('returns false and writes nothing when every ranked item is below the floor', async () => {
        utilsMock.filterAndRankOpportunitiesForUser.mockReturnValue([
            rankedItem(OPP_1, 10),
            rankedItem(OPP_2, 20),
        ]);

        const result = await sendTrendingAlertsForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference({ minRelevanceScore: 35 }),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(false);
        expect(prismaMock.alertDelivery.findUnique).not.toHaveBeenCalled();
        expect(prismaMock.alertDelivery.create).not.toHaveBeenCalled();
        expect(emailMock.sendNewJobAlert).not.toHaveBeenCalled();
    });

    it('returns false and writes nothing when the ranker returns no items', async () => {
        utilsMock.filterAndRankOpportunitiesForUser.mockReturnValue([]);

        const result = await sendTrendingAlertsForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference(),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(false);
        expect(prismaMock.alertDelivery.findUnique).not.toHaveBeenCalled();
        expect(prismaMock.alertDelivery.create).not.toHaveBeenCalled();
        expect(emailMock.sendNewJobAlert).not.toHaveBeenCalled();
    });
});

describe('sendTrendingAlertsForUser dedupe', () => {
    it('returns false and sends nothing when the top item was already sent (dedupe hit)', async () => {
        prismaMock.alertDelivery.findUnique.mockResolvedValue({ id: 'ad-existing' });

        const result = await sendTrendingAlertsForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference(),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(false);
        expect(prismaMock.alertDelivery.findUnique).toHaveBeenCalledWith({
            where: { dedupeKey: 'user-1:TRENDING:opp-1' },
        });
        // // Fix: SKIPPED/DEDUPE_HIT dispatch log, mirroring daily/closing-soon.
        expect(sharedMock.logAlertDispatch).toHaveBeenCalledWith({
            correlationId: 'corr-fixed-1',
            userId: USER_ID,
            opportunityId: 'opp-1',
            kind: 'HIGHLIGHT',
            status: 'SKIPPED',
            reason: 'DEDUPE_HIT',
            dedupeKey: 'user-1:TRENDING:opp-1',
        });
        expect(prismaMock.alertDelivery.create).not.toHaveBeenCalled();
        expect(emailMock.sendNewJobAlert).not.toHaveBeenCalled();
    });

    // // Fix: Bug 4 -- fall through past a deduped top item to the first
    // undelivered eligible item (still max one alert per call).
    it('falls through to the second ranked item when the top item dedupes and delivers it with its own dedupe key', async () => {
        const top = opportunityRow('opp-1', { trendingScore: 10 });
        const second = opportunityRow('opp-2', { trendingScore: 1 });
        utilsMock.filterAndRankOpportunitiesForUser.mockReturnValue([
            rankedItem(top, 90),
            rankedItem(second, 80),
        ]);
        prismaMock.alertDelivery.findUnique.mockImplementation(
            async (args: { where: { dedupeKey: string } }) =>
                args?.where?.dedupeKey === 'user-1:TRENDING:opp-1' ? { id: 'ad-existing' } : null,
        );

        const result = await sendTrendingAlertsForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference(),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        expect(prismaMock.alertDelivery.findUnique).toHaveBeenCalledTimes(2);
        expect(prismaMock.alertDelivery.findUnique).toHaveBeenNthCalledWith(1, {
            where: { dedupeKey: 'user-1:TRENDING:opp-1' },
        });
        expect(prismaMock.alertDelivery.findUnique).toHaveBeenNthCalledWith(2, {
            where: { dedupeKey: 'user-1:TRENDING:opp-2' },
        });
        expect(sharedMock.logAlertDispatch).toHaveBeenCalledWith({
            correlationId: 'corr-fixed-1',
            userId: USER_ID,
            opportunityId: 'opp-1',
            kind: 'HIGHLIGHT',
            status: 'SKIPPED',
            reason: 'DEDUPE_HIT',
            dedupeKey: 'user-1:TRENDING:opp-1',
        });
        expect(emailMock.sendNewJobAlert).toHaveBeenCalledTimes(1);
        expect(emailMock.sendNewJobAlert.mock.calls[0][2].title).toBe('🔥 Trending: Title opp-2');
        expect(deliveryCreateByChannel('APP')?.data).toMatchObject({
            userId: USER_ID,
            opportunityId: 'opp-2',
            kind: 'HIGHLIGHT',
            channel: 'APP',
            dedupeKey: 'user-1:TRENDING:opp-2',
        });
        expect(JSON.parse(deliveryCreateByChannel('APP').data.metadata)).toEqual({
            trendingScore: 1,
            relevanceScore: 80,
            type: 'TRENDING_ALERT',
        });
    });

    // // Fix: Bug 4 -- false (and no sends) only when every eligible item dedupes.
    it('returns false and sends nothing when every ranked item above the floor already dedupes', async () => {
        const top = opportunityRow('opp-1', { trendingScore: 10 });
        const second = opportunityRow('opp-2', { trendingScore: 1 });
        utilsMock.filterAndRankOpportunitiesForUser.mockReturnValue([
            rankedItem(top, 90),
            rankedItem(second, 80),
        ]);
        prismaMock.alertDelivery.findUnique.mockImplementation(
            async (args: { where: { dedupeKey: string } }) =>
                args?.where?.dedupeKey === 'user-1:TRENDING:opp-1' ||
                args?.where?.dedupeKey === 'user-1:TRENDING:opp-2'
                    ? { id: 'ad-existing' }
                    : null,
        );

        const result = await sendTrendingAlertsForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference(),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(false);
        expect(prismaMock.alertDelivery.findUnique).toHaveBeenCalledTimes(2);
        expect(sharedMock.logAlertDispatch).toHaveBeenCalledTimes(2);
        expect(prismaMock.alertDelivery.create).not.toHaveBeenCalled();
        expect(emailMock.sendNewJobAlert).not.toHaveBeenCalled();
    });
});

describe('sendTrendingAlertsForUser delivery', () => {
    // // Fix: Bug 2 (APP row created before the email) + Bug 3 (EMAIL row on success).
    it('sends the trending email and records APP (HIGHLIGHT) then EMAIL deliveries with trending metadata', async () => {
        const result = await sendTrendingAlertsForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference(),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        expect(emailMock.sendNewJobAlert).toHaveBeenCalledTimes(1);
        expect(emailMock.sendNewJobAlert).toHaveBeenCalledWith('user@example.test', 'Test User', {
            title: '🔥 Trending: Title opp-1',
            company: 'Company opp-1',
            location: 'City opp-1',
            applyUrl: 'https://example.test/jobs/opp-1',
        });
        expect(utilsMock.buildOpportunityUrl).toHaveBeenCalledWith(FRONTEND_URL, 'opp-1', 'EMPLOYMENT');

        // // Fix: Bug 2/Bug 3 -- APP create is calls[0] (written before the
        // email attempt), EMAIL create is calls[1] (written after it succeeds).
        expect(prismaMock.alertDelivery.create).toHaveBeenCalledTimes(2);
        const data = prismaMock.alertDelivery.create.mock.calls[0][0].data;
        expect(data).toMatchObject({
            userId: USER_ID,
            opportunityId: 'opp-1',
            kind: 'HIGHLIGHT',
            channel: 'APP',
            dedupeKey: 'user-1:TRENDING:opp-1',
        });
        expect(JSON.parse(data.metadata)).toEqual({
            trendingScore: 12.5,
            relevanceScore: 90,
            type: 'TRENDING_ALERT',
        });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const channels = prismaMock.alertDelivery.create.mock.calls.map((c: any[]) => c[0]?.data?.channel);
        expect(channels).toEqual(['APP', 'EMAIL']);
        // The APP dedupe row is created before the email send is attempted.
        expect(prismaMock.alertDelivery.create.mock.invocationCallOrder[0]).toBeLessThan(
            emailMock.sendNewJobAlert.mock.invocationCallOrder[0],
        );
        expect(emailMock.sendNewJobAlert.mock.invocationCallOrder[0]).toBeLessThan(
            prismaMock.alertDelivery.create.mock.invocationCallOrder[1],
        );
        expect(sharedMock.logAlertDispatch).toHaveBeenCalledWith({
            correlationId: 'corr-fixed-1',
            userId: USER_ID,
            opportunityId: 'opp-1',
            kind: 'HIGHLIGHT',
            channel: 'APP',
            status: 'SENT',
            reason: 'SENT_OK',
            dedupeKey: 'user-1:TRENDING:opp-1',
        });
    });

    // // Fix: Bug 3 -- an EMAIL AlertDelivery row exists on email success,
    // keyed `${dedupeKey}:EMAIL` (dedupe lookup stays on the base APP key).
    it('records an EMAIL delivery row with the :EMAIL-suffixed dedupe key when the email succeeds (Bug 3)', async () => {
        const result = await sendTrendingAlertsForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference(),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        expect(emailMock.sendNewJobAlert).toHaveBeenCalledTimes(1);
        expect(deliveryCreateByChannel('EMAIL')?.data).toMatchObject({
            userId: USER_ID,
            opportunityId: 'opp-1',
            kind: 'HIGHLIGHT',
            channel: 'EMAIL',
            dedupeKey: 'user-1:TRENDING:opp-1:EMAIL',
        });
        expect(JSON.parse(deliveryCreateByChannel('EMAIL').data.metadata)).toEqual({
            trendingScore: 12.5,
            relevanceScore: 90,
            type: 'TRENDING_ALERT',
        });
        expect(prismaMock.alertDelivery.findUnique).toHaveBeenCalledWith({
            where: { dedupeKey: 'user-1:TRENDING:opp-1' },
        });
    });

    it('passes a null fullName through to the email send', async () => {
        const result = await sendTrendingAlertsForUser(
            FRONTEND_URL,
            makeUser({ fullName: null }),
            makePreference(),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        expect(emailMock.sendNewJobAlert.mock.calls[0][0]).toBe('user@example.test');
        expect(emailMock.sendNewJobAlert.mock.calls[0][1]).toBeNull();
    });

    it('falls back to Remote as the email location when locations is empty', async () => {
        utilsMock.filterAndRankOpportunitiesForUser.mockReturnValue([
            rankedItem(opportunityRow('opp-1', { locations: [] }), 90),
        ]);

        const result = await sendTrendingAlertsForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference(),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        expect(emailMock.sendNewJobAlert.mock.calls[0][2].location).toBe('Remote');
    });

    it('falls back to Remote as the email location when locations is missing', async () => {
        utilsMock.filterAndRankOpportunitiesForUser.mockReturnValue([
            rankedItem(opportunityRow('opp-1', { locations: undefined }), 90),
        ]);

        const result = await sendTrendingAlertsForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference(),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        expect(emailMock.sendNewJobAlert.mock.calls[0][2].location).toBe('Remote');
    });

    it('skips the email when the preference disables email, but still records the APP delivery', async () => {
        const result = await sendTrendingAlertsForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference({ emailEnabled: false }),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        expect(emailMock.sendNewJobAlert).not.toHaveBeenCalled();
        expect(utilsMock.buildOpportunityUrl).not.toHaveBeenCalled();
        expect(prismaMock.alertDelivery.create).toHaveBeenCalledTimes(1);
        expect(prismaMock.alertDelivery.create.mock.calls[0][0].data.channel).toBe('APP');
        // // Fix: Bug 3 -- no EMAIL row when no email is sent.
        expect(deliveryCreateByChannel('EMAIL')).toBeUndefined();
    });

    it('skips the email when admin controls disable email notifications, but still records the APP delivery', async () => {
        const result = await sendTrendingAlertsForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference({ emailEnabled: true }),
            NOW,
            [OPP_1 as unknown as Opportunity],
            { userAlertsEnabled: true, userEmailNotificationsEnabled: false },
        );

        expect(result).toBe(true);
        expect(emailMock.sendNewJobAlert).not.toHaveBeenCalled();
        expect(prismaMock.alertDelivery.create).toHaveBeenCalledTimes(1);
        expect(prismaMock.alertDelivery.create.mock.calls[0][0].data.channel).toBe('APP');
        // // Fix: Bug 3 -- no EMAIL row when no email is sent.
        expect(deliveryCreateByChannel('EMAIL')).toBeUndefined();
    });
});

describe('sendTrendingAlertsForUser errors', () => {
    // // Fix: Bug 1/Bug 2 -- APP row is created first; an email failure is
    // caught, logged FAILED/CHANNEL_ERROR (sibling shape), and the function
    // still returns true with the APP row in place and no EMAIL row.
    it('logs FAILED/CHANNEL_ERROR and still returns true with the APP row when the email send throws an Error', async () => {
        emailMock.sendNewJobAlert.mockRejectedValue(new Error('resend down'));

        const result = await sendTrendingAlertsForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference(),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        expect(prismaMock.alertDelivery.findUnique).toHaveBeenCalledTimes(1);
        expect(emailMock.sendNewJobAlert).toHaveBeenCalledTimes(1);
        expect(sharedMock.logAlertDispatch).toHaveBeenCalledWith({
            correlationId: 'corr-fixed-1',
            userId: USER_ID,
            opportunityId: 'opp-1',
            kind: 'HIGHLIGHT',
            channel: 'EMAIL',
            status: 'FAILED',
            reason: 'CHANNEL_ERROR',
            dedupeKey: 'user-1:TRENDING:opp-1:EMAIL',
            errorMessage: 'resend down',
        });
        expect(prismaMock.alertDelivery.create).toHaveBeenCalledTimes(1);
        expect(deliveryCreateByChannel('APP')?.data).toMatchObject({
            userId: USER_ID,
            opportunityId: 'opp-1',
            kind: 'HIGHLIGHT',
            channel: 'APP',
            dedupeKey: 'user-1:TRENDING:opp-1',
        });
        expect(deliveryCreateByChannel('EMAIL')).toBeUndefined();
        // APP dedupe row precedes the (failing) email attempt.
        expect(prismaMock.alertDelivery.create.mock.invocationCallOrder[0]).toBeLessThan(
            emailMock.sendNewJobAlert.mock.invocationCallOrder[0],
        );
    });

    // // Fix: Bug 1 -- a non-Error email rejection is stringified into the
    // FAILED log; APP row still recorded and the function returns true.
    it('stringifies a non-Error email failure into the FAILED log and still records the APP row', async () => {
        emailMock.sendNewJobAlert.mockRejectedValue('boom-string');

        const result = await sendTrendingAlertsForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference(),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        expect(sharedMock.logAlertDispatch).toHaveBeenCalledWith(
            expect.objectContaining({ status: 'FAILED', reason: 'CHANNEL_ERROR', errorMessage: 'boom-string' }),
        );
        expect(deliveryCreateByChannel('APP')).toBeDefined();
        expect(deliveryCreateByChannel('EMAIL')).toBeUndefined();
    });

    it('propagates a ranker failure unchanged and writes or sends nothing', async () => {
        const boom = new Error('ranker down');
        utilsMock.filterAndRankOpportunitiesForUser.mockImplementation(() => {
            throw boom;
        });

        await expect(
            sendTrendingAlertsForUser(
                FRONTEND_URL,
                makeUser(),
                makePreference(),
                NOW,
                [OPP_1 as unknown as Opportunity],
                CONTROLS_ON,
            ),
        ).rejects.toBe(boom);

        expect(prismaMock.alertDelivery.findUnique).not.toHaveBeenCalled();
        expect(prismaMock.alertDelivery.create).not.toHaveBeenCalled();
        expect(emailMock.sendNewJobAlert).not.toHaveBeenCalled();
    });

    it('propagates a dedupe lookup failure unchanged and sends nothing', async () => {
        const boom = new Error('connection reset');
        prismaMock.alertDelivery.findUnique.mockRejectedValue(boom);

        await expect(
            sendTrendingAlertsForUser(
                FRONTEND_URL,
                makeUser(),
                makePreference(),
                NOW,
                [OPP_1 as unknown as Opportunity],
                CONTROLS_ON,
            ),
        ).rejects.toBe(boom);

        expect(emailMock.sendNewJobAlert).not.toHaveBeenCalled();
        expect(prismaMock.alertDelivery.create).not.toHaveBeenCalled();
    });

    // // Fix: Bug 2/Bug 5 -- the APP create goes first and still propagates
    // (no sender-level catch for create failures, like the siblings), but
    // because it precedes the email attempt, NO email has been sent when it
    // fails, so a retry cannot re-email without a dedupe row.
    it('propagates a delivery-create failure unchanged and sends no email (APP create precedes the email attempt)', async () => {
        const boom = new Error('connection reset');
        prismaMock.alertDelivery.create.mockRejectedValue(boom);

        await expect(
            sendTrendingAlertsForUser(
                FRONTEND_URL,
                makeUser(),
                makePreference(),
                NOW,
                [OPP_1 as unknown as Opportunity],
                CONTROLS_ON,
            ),
        ).rejects.toBe(boom);

        expect(emailMock.sendNewJobAlert).not.toHaveBeenCalled();
        expect(prismaMock.alertDelivery.create).toHaveBeenCalledTimes(1);
    });
});
