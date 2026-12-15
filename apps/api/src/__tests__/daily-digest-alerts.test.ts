import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Opportunity, Profile } from '@fresherflow/types';

/**
 * Daily digest per-user slice of dailyDigestAlerts.service.ts
 * (sendDailyDigestForUser).
 *
 * Seam: the public export observed at its module boundaries — Prisma
 * (infrastructure/database/prisma), the @fresherflow/utils ranker/timezone
 * helpers, EmailService and alertsShared — exactly as in
 * rooms-posts.test.ts / savedSearchAlerts.test.ts. Expected values are
 * independent literals.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        alertDelivery: {
            findUnique: vi.fn(),
            create: vi.fn(),
        },
        alertPreference: {
            update: vi.fn(),
        },
        $transaction: vi.fn(),
    };
    const utilsMock = {
        filterAndRankOpportunitiesForUser: vi.fn(),
        getTimezoneParts: vi.fn(),
        buildOpportunityUrl: vi.fn(),
    };
    const emailMock = {
        sendOpportunityDigest: vi.fn(),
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
    EmailService: { sendOpportunityDigest: h.emailMock.sendOpportunityDigest },
}));

vi.mock('../infrastructure/services/alerts/alertsShared', () => ({
    logAlertDispatch: h.sharedMock.logAlertDispatch,
    newCorrelationId: h.sharedMock.newCorrelationId,
}));

import { sendDailyDigestForUser } from '../infrastructure/services/alerts/dailyDigestAlerts.service';

const { prismaMock, utilsMock, emailMock, sharedMock } = h;

const NOW = new Date('2026-04-10T02:30:00.000Z');
const FRONTEND_URL = 'https://example.test';
const USER_ID = 'user-1';

function opportunityRow(id: string, overrides: Record<string, unknown> = {}) {
    return {
        id,
        slug: id,
        title: `Title ${id}`,
        company: `Company ${id}`,
        category: 'EMPLOYMENT',
        locations: [`City ${id}`],
        ...overrides,
    };
}

const OPP_1 = opportunityRow('opp-1');
const OPP_2 = opportunityRow('opp-2', { locations: [] });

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
        dailyDigest: true,
        timezone: 'Asia/Kolkata',
        preferredHour: 8,
        lastDigestSentAt: null,
        emailEnabled: true,
        minRelevanceScore: 35,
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
    utilsMock.getTimezoneParts.mockImplementation((date: Date) => ({
        hour: 8,
        dateKey: date.toISOString().slice(0, 10),
    }));
    utilsMock.buildOpportunityUrl.mockImplementation(
        (frontendUrl: string, slug: string, category?: string) =>
            `${frontendUrl}/${category === 'GOVERNMENT' ? 'govt' : 'jobs'}/${slug}`,
    );
    utilsMock.filterAndRankOpportunitiesForUser.mockReturnValue([
        rankedItem(OPP_1, 90),
        rankedItem(OPP_2, 40),
    ]);
    emailMock.sendOpportunityDigest.mockResolvedValue(undefined);
    sharedMock.newCorrelationId.mockReturnValue('corr-fixed-1');
    sharedMock.logAlertDispatch.mockResolvedValue(undefined);
    prismaMock.alertDelivery.findUnique.mockResolvedValue(null);
    prismaMock.alertDelivery.create.mockResolvedValue({ id: 'ad-1' });
    prismaMock.alertPreference.update.mockResolvedValue({});
    prismaMock.$transaction.mockResolvedValue([]);
}

beforeEach(() => {
    vi.clearAllMocks();
    resetDefaultMocks();
});

describe('sendDailyDigestForUser gates', () => {
    it('returns false without ranking when admin controls disable user alerts', async () => {
        const result = await sendDailyDigestForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference(),
            NOW,
            [OPP_1 as unknown as Opportunity],
            { userAlertsEnabled: false, userEmailNotificationsEnabled: true },
        );

        expect(result).toBe(false);
        expect(utilsMock.filterAndRankOpportunitiesForUser).not.toHaveBeenCalled();
        expect(prismaMock.alertDelivery.create).not.toHaveBeenCalled();
    });

    it('returns false when the user disabled the daily digest preference', async () => {
        const result = await sendDailyDigestForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference({ dailyDigest: false }),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(false);
        expect(utilsMock.filterAndRankOpportunitiesForUser).not.toHaveBeenCalled();
    });

    it('returns false when the user has no profile', async () => {
        const result = await sendDailyDigestForUser(
            FRONTEND_URL,
            makeUser({ profile: null }),
            makePreference(),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(false);
        expect(utilsMock.filterAndRankOpportunitiesForUser).not.toHaveBeenCalled();
    });

    it('returns false outside the preferred hour instead of sending a late digest', async () => {
        utilsMock.getTimezoneParts.mockReturnValue({ hour: 7, dateKey: '2026-04-10' });

        const result = await sendDailyDigestForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference({ preferredHour: 8 }),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(false);
        expect(prismaMock.alertDelivery.create).not.toHaveBeenCalled();
        expect(emailMock.sendOpportunityDigest).not.toHaveBeenCalled();
    });

    it('returns false when a digest already went out today in the user timezone (daily cap)', async () => {
        const result = await sendDailyDigestForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference({ lastDigestSentAt: new Date('2026-04-10T01:00:00.000Z') }),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(false);
        expect(prismaMock.alertDelivery.create).not.toHaveBeenCalled();
    });

    it('defaults the timezone to Asia/Kolkata and passes a custom timezone through', async () => {
        await sendDailyDigestForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference({ timezone: undefined }),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );
        expect(utilsMock.getTimezoneParts.mock.calls[0][1]).toBe('Asia/Kolkata');

        vi.clearAllMocks();
        resetDefaultMocks();

        await sendDailyDigestForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference({ timezone: 'America/New_York' }),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );
        expect(utilsMock.getTimezoneParts.mock.calls[0][1]).toBe('America/New_York');
    });
});

describe('sendDailyDigestForUser ranking and score floor', () => {
    it('ranks with the active opportunities, the user profile and the user id', async () => {
        const user = makeUser();
        const active = [OPP_1, OPP_2] as unknown as Opportunity[];

        await sendDailyDigestForUser(FRONTEND_URL, user, makePreference(), NOW, active, CONTROLS_ON);

        expect(utilsMock.filterAndRankOpportunitiesForUser.mock.calls[0][0]).toBe(active);
        expect(utilsMock.filterAndRankOpportunitiesForUser.mock.calls[0][1]).toBe(user.profile);
        expect(utilsMock.filterAndRankOpportunitiesForUser.mock.calls[0][2]).toBe(USER_ID);
    });

    it('drops ranked items below minRelevanceScore', async () => {
        const result = await sendDailyDigestForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference({ minRelevanceScore: 50 }),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        const appDelivery = deliveryCreateByChannel('APP');
        expect(JSON.parse(appDelivery.data.metadata)).toEqual({
            count: 1,
            opportunityIds: ['opp-1'],
            generatedAt: NOW.toISOString(),
            rankVersion: 'v1',
        });
    });

    it('falls back to a score floor of 35 when minRelevanceScore is 0', async () => {
        utilsMock.filterAndRankOpportunitiesForUser.mockReturnValue([
            rankedItem(OPP_1, 40),
            rankedItem(OPP_2, 34),
        ]);

        const result = await sendDailyDigestForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference({ minRelevanceScore: 0 }),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        expect(JSON.parse(deliveryCreateByChannel('APP').data.metadata).opportunityIds).toEqual(['opp-1']);
    });

    it('returns false and writes nothing when every ranked item is below the floor', async () => {
        utilsMock.filterAndRankOpportunitiesForUser.mockReturnValue([
            rankedItem(OPP_1, 10),
            rankedItem(OPP_2, 20),
        ]);

        const result = await sendDailyDigestForUser(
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
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it('caps the digest at the first 8 ranked opportunities', async () => {
        const ten = Array.from({ length: 10 }, (_, i) => rankedItem(opportunityRow(`opp-${i + 1}`), 90 - i));
        utilsMock.filterAndRankOpportunitiesForUser.mockReturnValue(ten);

        const result = await sendDailyDigestForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference(),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        expect(emailMock.sendOpportunityDigest.mock.calls[0][2]).toHaveLength(8);
        expect(JSON.parse(deliveryCreateByChannel('APP').data.metadata).opportunityIds).toEqual([
            'opp-1', 'opp-2', 'opp-3', 'opp-4', 'opp-5', 'opp-6', 'opp-7', 'opp-8',
        ]);
    });
});

describe('sendDailyDigestForUser dedupe', () => {
    it("logs SKIPPED/DEDUPE_HIT and sends nothing when today's delivery already exists", async () => {
        prismaMock.alertDelivery.findUnique.mockResolvedValue({ id: 'ad-existing' });

        const result = await sendDailyDigestForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference(),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(false);
        expect(prismaMock.alertDelivery.findUnique).toHaveBeenCalledWith({
            where: { dedupeKey: 'user-1:DAILY_DIGEST:2026-04-10:APP' },
        });
        expect(sharedMock.logAlertDispatch).toHaveBeenCalledWith({
            correlationId: 'corr-fixed-1',
            userId: USER_ID,
            kind: 'DAILY_DIGEST',
            status: 'SKIPPED',
            reason: 'DEDUPE_HIT',
            dedupeKey: 'user-1:DAILY_DIGEST:2026-04-10:APP',
        });
        expect(prismaMock.alertDelivery.create).not.toHaveBeenCalled();
        expect(emailMock.sendOpportunityDigest).not.toHaveBeenCalled();
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it('blocks resend when a prior APP delivery row exists under the suffixed key this function writes', async () => {
        // Key-aware mock: only the :APP row (the key sendDailyDigestForUser
        // itself writes) matches; the bare base key has no row.
        prismaMock.alertDelivery.findUnique.mockImplementation(async (args: { where: { dedupeKey: string } }) =>
            args?.where?.dedupeKey === 'user-1:DAILY_DIGEST:2026-04-10:APP' ? { id: 'ad-existing-app' } : null,
        );

        const result = await sendDailyDigestForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference(),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(false);
        expect(sharedMock.logAlertDispatch).toHaveBeenCalledWith({
            correlationId: 'corr-fixed-1',
            userId: USER_ID,
            kind: 'DAILY_DIGEST',
            status: 'SKIPPED',
            reason: 'DEDUPE_HIT',
            dedupeKey: 'user-1:DAILY_DIGEST:2026-04-10:APP',
        });
        expect(prismaMock.alertDelivery.create).not.toHaveBeenCalled();
        expect(emailMock.sendOpportunityDigest).not.toHaveBeenCalled();
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
        expect(prismaMock.alertPreference.update).not.toHaveBeenCalled();
    });
});

describe('sendDailyDigestForUser delivery', () => {
    it('sends the email digest and records APP+EMAIL deliveries plus lastDigestSentAt in one transaction', async () => {
        const result = await sendDailyDigestForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference({ lastDigestSentAt: new Date('2026-04-09T02:30:00.000Z') }),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        expect(emailMock.sendOpportunityDigest).toHaveBeenCalledWith('user@example.test', 'Test User', [
            {
                title: 'Title opp-1',
                company: 'Company opp-1',
                location: 'City opp-1',
                applyUrl: 'https://example.test/jobs/opp-1',
            },
            {
                title: 'Title opp-2',
                company: 'Company opp-2',
                location: null,
                applyUrl: 'https://example.test/jobs/opp-2',
            },
        ]);

        const appDelivery = deliveryCreateByChannel('APP');
        expect(appDelivery.data).toMatchObject({
            userId: USER_ID,
            kind: 'DAILY_DIGEST',
            channel: 'APP',
            dedupeKey: 'user-1:DAILY_DIGEST:2026-04-10:APP',
        });
        expect(JSON.parse(appDelivery.data.metadata)).toEqual({
            count: 2,
            opportunityIds: ['opp-1', 'opp-2'],
            generatedAt: NOW.toISOString(),
            rankVersion: 'v1',
        });

        const emailDelivery = deliveryCreateByChannel('EMAIL');
        expect(emailDelivery.data).toEqual({
            userId: USER_ID,
            kind: 'DAILY_DIGEST',
            channel: 'EMAIL',
            dedupeKey: 'user-1:DAILY_DIGEST:2026-04-10:EMAIL',
            metadata: JSON.stringify({ count: 2 }),
        });

        expect(prismaMock.alertPreference.update).toHaveBeenCalledWith({
            where: { userId: USER_ID },
            data: { lastDigestSentAt: NOW },
        });
        expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
        expect(prismaMock.$transaction.mock.calls[0][0]).toHaveLength(3);

        expect(sharedMock.logAlertDispatch).toHaveBeenCalledWith({
            correlationId: 'corr-fixed-1',
            userId: USER_ID,
            kind: 'DAILY_DIGEST',
            channel: 'APP',
            status: 'SENT',
            reason: 'SENT_OK',
            dedupeKey: 'user-1:DAILY_DIGEST:2026-04-10:APP',
        });
    });

    it('skips the email channel when the preference disables email, but still records the APP delivery', async () => {
        const result = await sendDailyDigestForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference({ emailEnabled: false }),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        expect(emailMock.sendOpportunityDigest).not.toHaveBeenCalled();
        expect(deliveryCreateByChannel('EMAIL')).toBeUndefined();
        expect(deliveryCreateByChannel('APP')).toBeDefined();
        expect(prismaMock.$transaction.mock.calls[0][0]).toHaveLength(2);
    });

    it('skips the email channel when admin controls disable email notifications', async () => {
        const result = await sendDailyDigestForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference({ emailEnabled: true }),
            NOW,
            [OPP_1 as unknown as Opportunity],
            { userAlertsEnabled: true, userEmailNotificationsEnabled: false },
        );

        expect(result).toBe(true);
        expect(emailMock.sendOpportunityDigest).not.toHaveBeenCalled();
        expect(deliveryCreateByChannel('EMAIL')).toBeUndefined();
        expect(deliveryCreateByChannel('APP')).toBeDefined();
    });

    it('still records the APP delivery and logs FAILED when the email send throws an Error', async () => {
        emailMock.sendOpportunityDigest.mockRejectedValue(new Error('resend down'));

        const result = await sendDailyDigestForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference(),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        expect(sharedMock.logAlertDispatch).toHaveBeenCalledWith({
            correlationId: 'corr-fixed-1',
            userId: USER_ID,
            kind: 'DAILY_DIGEST',
            channel: 'EMAIL',
            status: 'FAILED',
            reason: 'CHANNEL_ERROR',
            dedupeKey: 'user-1:DAILY_DIGEST:2026-04-10:EMAIL',
            errorMessage: 'resend down',
        });
        expect(deliveryCreateByChannel('APP')).toBeDefined();
        expect(deliveryCreateByChannel('EMAIL')).toBeUndefined();
        expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
        expect(prismaMock.$transaction.mock.calls[0][0]).toHaveLength(2);
    });

    it('stringifies a non-Error email failure into the FAILED log', async () => {
        emailMock.sendOpportunityDigest.mockRejectedValue('boom-string');

        const result = await sendDailyDigestForUser(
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
        expect(deliveryCreateByChannel('EMAIL')).toBeUndefined();
    });
});