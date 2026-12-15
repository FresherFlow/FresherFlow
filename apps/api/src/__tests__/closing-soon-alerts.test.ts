import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Opportunity, Profile } from '@fresherflow/types';

/**
 * Closing-soon per-user slice of closingSoonAlerts.service.ts
 * (sendClosingSoonForUser), following daily-digest-alerts.test.ts.
 *
 * Seam: the public export observed at its module boundaries — Prisma,
 * the @fresherflow/utils helpers, EmailService and alertsShared.
 * Expected values are independent literals.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        alertDelivery: {
            findUnique: vi.fn(),
            createMany: vi.fn(),
        },
    };
    const utilsMock = {
        filterAndRankOpportunitiesForUser: vi.fn(),
        getClosingSoonHours: vi.fn(),
        formatExpiresText: vi.fn(),
        buildOpportunityUrl: vi.fn(),
    };
    const emailMock = {
        sendClosingSoonAlert: vi.fn(),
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
    EmailService: { sendClosingSoonAlert: h.emailMock.sendClosingSoonAlert },
}));

vi.mock('../infrastructure/services/alerts/alertsShared', () => ({
    logAlertDispatch: h.sharedMock.logAlertDispatch,
    newCorrelationId: h.sharedMock.newCorrelationId,
}));

import { sendClosingSoonForUser } from '../infrastructure/services/alerts/closingSoonAlerts.service';

const { prismaMock, utilsMock, emailMock, sharedMock } = h;

const NOW = new Date('2026-04-10T02:30:00.000Z');
const FRONTEND_URL = 'https://example.test';
const USER_ID = 'user-1';
const APP_DEDUPE_KEY = 'user-1:CLOSING_SOON:opp-1:2026-04-10:APP';
const EMAIL_DEDUPE_KEY = 'user-1:CLOSING_SOON:opp-1:2026-04-10:EMAIL';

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
        closingSoon: true,
        emailEnabled: true,
        minRelevanceScore: 35,
        ...overrides,
    };
}

const CONTROLS_ON = { userAlertsEnabled: true, userEmailNotificationsEnabled: true };

function deliveryRowByChannel(channel: string) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const call = prismaMock.alertDelivery.createMany.mock.calls.find((c: any[]) => c[0]?.data?.some((row: any) => row.channel === channel));
    return call?.[0]?.data?.find((row: { channel: string }) => row.channel === channel);
}

function resetDefaultMocks() {
    utilsMock.filterAndRankOpportunitiesForUser.mockReturnValue([{ opportunity: OPP_1, score: 90 }]);
    utilsMock.getClosingSoonHours.mockReturnValue(12);
    utilsMock.formatExpiresText.mockReturnValue('in 12 hours');
    utilsMock.buildOpportunityUrl.mockImplementation(
        (frontendUrl: string, slug: string, category?: string) =>
            `${frontendUrl}/${category === 'GOVERNMENT' ? 'govt' : 'jobs'}/${slug}`,
    );
    emailMock.sendClosingSoonAlert.mockResolvedValue(undefined);
    sharedMock.newCorrelationId.mockReturnValue('corr-fixed-1');
    sharedMock.logAlertDispatch.mockResolvedValue(undefined);
    prismaMock.alertDelivery.findUnique.mockResolvedValue(null);
    prismaMock.alertDelivery.createMany.mockResolvedValue({ count: 2 });
}

beforeEach(() => {
    vi.clearAllMocks();
    resetDefaultMocks();
});

describe('sendClosingSoonForUser dedupe', () => {
    it('logs SKIPPED/DEDUPE_HIT and sends nothing when a prior APP delivery row exists under the suffixed key', async () => {
        prismaMock.alertDelivery.findUnique.mockImplementation(async (args: { where: { dedupeKey: string } }) =>
            args?.where?.dedupeKey === APP_DEDUPE_KEY ? { id: 'ad-existing-app' } : null,
        );

        const result = await sendClosingSoonForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference(),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(false);
        expect(prismaMock.alertDelivery.findUnique).toHaveBeenCalledWith({
            where: { dedupeKey: APP_DEDUPE_KEY },
        });
        expect(sharedMock.logAlertDispatch).toHaveBeenCalledWith({
            correlationId: 'corr-fixed-1',
            userId: USER_ID,
            opportunityId: 'opp-1',
            kind: 'CLOSING_SOON',
            status: 'SKIPPED',
            reason: 'DEDUPE_HIT',
            dedupeKey: APP_DEDUPE_KEY,
        });
        expect(prismaMock.alertDelivery.createMany).not.toHaveBeenCalled();
        expect(emailMock.sendClosingSoonAlert).not.toHaveBeenCalled();
    });
});

describe('sendClosingSoonForUser delivery', () => {
    it('sends the email and records APP+EMAIL deliveries with suffixed dedupe keys', async () => {
        const result = await sendClosingSoonForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference(),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        expect(emailMock.sendClosingSoonAlert).toHaveBeenCalledWith('user@example.test', 'Test User', {
            title: 'Title opp-1',
            company: 'Company opp-1',
            expiresText: 'in 12 hours',
            applyUrl: 'https://example.test/jobs/opp-1',
        });
        expect(deliveryRowByChannel('APP')).toMatchObject({
            userId: USER_ID,
            opportunityId: 'opp-1',
            kind: 'CLOSING_SOON',
            channel: 'APP',
            dedupeKey: APP_DEDUPE_KEY,
            metadata: JSON.stringify({ hoursLeft: 12, relevanceScore: 90 }),
        });
        expect(deliveryRowByChannel('EMAIL')).toMatchObject({
            userId: USER_ID,
            opportunityId: 'opp-1',
            kind: 'CLOSING_SOON',
            channel: 'EMAIL',
            dedupeKey: EMAIL_DEDUPE_KEY,
            metadata: JSON.stringify({ hoursLeft: 12, relevanceScore: 90 }),
        });
        expect(prismaMock.alertDelivery.createMany).toHaveBeenCalledWith(
            expect.objectContaining({ skipDuplicates: true }),
        );
    });

    it('still records the APP delivery and logs FAILED, but records no EMAIL row, when the email send throws', async () => {
        emailMock.sendClosingSoonAlert.mockRejectedValue(new Error('resend down'));

        const result = await sendClosingSoonForUser(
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
            opportunityId: 'opp-1',
            kind: 'CLOSING_SOON',
            channel: 'EMAIL',
            status: 'FAILED',
            reason: 'CHANNEL_ERROR',
            dedupeKey: EMAIL_DEDUPE_KEY,
            errorMessage: 'resend down',
        });
        expect(deliveryRowByChannel('APP')).toBeDefined();
        expect(deliveryRowByChannel('EMAIL')).toBeUndefined();
    });

    it('stringifies a non-Error email failure and records no EMAIL row', async () => {
        emailMock.sendClosingSoonAlert.mockRejectedValue('boom-string');

        const result = await sendClosingSoonForUser(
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
        expect(deliveryRowByChannel('APP')).toBeDefined();
        expect(deliveryRowByChannel('EMAIL')).toBeUndefined();
    });
});

describe('sendClosingSoonForUser gates, ordering, and score floor', () => {
    it('returns false without ranking when admin controls disable user alerts', async () => {
        const result = await sendClosingSoonForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference(),
            NOW,
            [OPP_1 as unknown as Opportunity],
            { userAlertsEnabled: false, userEmailNotificationsEnabled: true },
        );

        expect(result).toBe(false);
        expect(utilsMock.filterAndRankOpportunitiesForUser).not.toHaveBeenCalled();
    });

    it('returns false when the closingSoon preference is off', async () => {
        const result = await sendClosingSoonForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference({ closingSoon: false }),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(false);
        expect(utilsMock.filterAndRankOpportunitiesForUser).not.toHaveBeenCalled();
    });

    it('returns false when the user has no profile', async () => {
        const result = await sendClosingSoonForUser(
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

    it('approaches ranked items highest-score first (sort comparator)', async () => {
        const low = opportunityRow('opp-low');
        utilsMock.filterAndRankOpportunitiesForUser.mockReturnValue([
            { opportunity: low, score: 40 },
            { opportunity: OPP_1, score: 90 },
        ]);

        const result = await sendClosingSoonForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference(),
            NOW,
            [low, OPP_1] as unknown as Opportunity[],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        const appRow = deliveryRowByChannel('APP');
        expect(appRow.opportunityId).toBe('opp-1');
        expect(JSON.parse(appRow.metadata as string)).toMatchObject({ relevanceScore: 90 });
    });

    it('skips a ranked item outside the closing window and sends for the next one', async () => {
        utilsMock.filterAndRankOpportunitiesForUser.mockReturnValue([
            { opportunity: OPP_1, score: 90 },
            { opportunity: opportunityRow('opp-2'), score: 80 },
        ]);
        utilsMock.getClosingSoonHours.mockImplementation((opp: { id: string }) => (opp.id === 'opp-1' ? null : 5));

        const result = await sendClosingSoonForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference(),
            NOW,
            [OPP_1, opportunityRow('opp-2')] as unknown as Opportunity[],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        expect(deliveryRowByChannel('APP').opportunityId).toBe('opp-2');
    });

    it('falls back to a score floor of 35 when minRelevanceScore is 0', async () => {
        utilsMock.filterAndRankOpportunitiesForUser.mockReturnValue([
            { opportunity: OPP_1, score: 40 },
            { opportunity: opportunityRow('opp-2'), score: 34 },
        ]);
        utilsMock.getClosingSoonHours.mockImplementation((opp: { id: string }) => (opp.id === 'opp-1' ? null : 5));

        const result = await sendClosingSoonForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference({ minRelevanceScore: 0 }),
            NOW,
            [OPP_1, opportunityRow('opp-2')] as unknown as Opportunity[],
            CONTROLS_ON,
        );

        // opp-1 is out of window; opp-2 (34) is below the fallback floor of 35.
        expect(result).toBe(false);
        expect(prismaMock.alertDelivery.createMany).not.toHaveBeenCalled();
    });

    it('records only the APP row when the user disabled email', async () => {
        const result = await sendClosingSoonForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference({ emailEnabled: false }),
            NOW,
            [OPP_1 as unknown as Opportunity],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        expect(emailMock.sendClosingSoonAlert).not.toHaveBeenCalled();
        expect(deliveryRowByChannel('APP')).toBeDefined();
        expect(deliveryRowByChannel('EMAIL')).toBeUndefined();
    });

    it('records only the APP row when admin email controls are off', async () => {
        const result = await sendClosingSoonForUser(
            FRONTEND_URL,
            makeUser(),
            makePreference(),
            NOW,
            [OPP_1 as unknown as Opportunity],
            { userAlertsEnabled: true, userEmailNotificationsEnabled: false },
        );

        expect(result).toBe(true);
        expect(emailMock.sendClosingSoonAlert).not.toHaveBeenCalled();
        expect(deliveryRowByChannel('APP')).toBeDefined();
        expect(deliveryRowByChannel('EMAIL')).toBeUndefined();
    });
});