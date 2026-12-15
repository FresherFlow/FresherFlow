import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Direct-service slice of notificationDispatch.service.ts
 * (sendNewJobAlerts), previously at 0% lines (isolated probe: no existing
 * suite loads this module — every publish-path suite mocks the
 * notification.service facade instead).
 *
 * Seam: sendNewJobAlerts observed at its module boundaries — Prisma,
 * evaluateNewJobEligibility, the channel senders, notificationShared
 * helpers, and admin delivery controls, all mocked; correlation ids are
 * pinned via a stubbed global crypto. Expected values are literals.
 *
 * Documented extraction semantics pinned here (notificationShared header:
 * logDispatch is never-caught, so a logging failure propagates): a throwing
 * INITIATED log aborts the run, and a throwing createMany aborts before
 * that user's push is attempted. Callers (publish.service, listingPayload)
 * already catch at the fire-and-forget call site.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        opportunity: { findFirst: vi.fn() },
        user: { findMany: vi.fn() },
        alertDelivery: {
            groupBy: vi.fn(),
            findFirst: vi.fn(),
            createMany: vi.fn(),
        },
    };
    const eligibilityMock = { evaluateNewJobEligibility: vi.fn() };
    const channelsMock = {
        sendNewJobEmailAlert: vi.fn(),
        sendNewJobPushAlert: vi.fn(),
    };
    const sharedMock = {
        logDispatch: vi.fn(),
        resolveNewJobKind: vi.fn(),
        getDispatchDateBucket: vi.fn(),
    };
    const controlsMock = { getAdminDeliveryControls: vi.fn() };
    const loggerMock = {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
    };
    return { prismaMock, eligibilityMock, channelsMock, sharedMock, controlsMock, loggerMock };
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

vi.mock('@fresherflow/utils', () => ({
    logger: h.loggerMock,
}));

vi.mock('../utils/runtimeConfig', () => ({
    getPublicSiteUrl: () => 'https://example.test',
}));

vi.mock('../infrastructure/services/platform/adminDeliveryControl.service', () => ({
    getAdminDeliveryControls: h.controlsMock.getAdminDeliveryControls,
}));

vi.mock('../infrastructure/services/alerts/notificationShared', () => ({
    logDispatch: h.sharedMock.logDispatch,
    resolveNewJobKind: h.sharedMock.resolveNewJobKind,
    getDispatchDateBucket: h.sharedMock.getDispatchDateBucket,
}));

vi.mock('../infrastructure/services/alerts/notificationEligibility', () => ({
    evaluateNewJobEligibility: h.eligibilityMock.evaluateNewJobEligibility,
}));

vi.mock('../infrastructure/services/alerts/notificationChannels.service', () => ({
    sendNewJobEmailAlert: h.channelsMock.sendNewJobEmailAlert,
    sendNewJobPushAlert: h.channelsMock.sendNewJobPushAlert,
}));

import { sendNewJobAlerts } from '../infrastructure/services/alerts/notificationDispatch.service';

const { prismaMock, eligibilityMock, channelsMock, sharedMock, controlsMock, loggerMock } = h;

const NOW = new Date('2026-04-10T02:30:00.000Z');
const OPP_ID = 'opp-1';
const DEDUPE_BASE = 'user-1:NEW_JOB:opp-1:2026-04-10';
const ZEROS = { usersSent: 0, emailsSent: 0, appAlertsSent: 0, pushSent: 0 };

function oppRow(overrides: Record<string, unknown> = {}) {
    return { id: OPP_ID, status: 'PUBLISHED', title: 'Backend Intern', ...overrides };
}

function userRow(overrides: Record<string, unknown> = {}) {
    return {
        id: 'user-1',
        email: 'u@example.test',
        fullName: 'Test User',
        profile: { id: 'profile-1' },
        alertPreference: { enabled: true, emailEnabled: true, minRelevanceScore: 35 },
        follows: [],
        ...overrides,
    };
}

function initiatedLog(userId = 'user-1') {
    return {
        correlationId: 'corr-fixed-1',
        userId,
        opportunityId: OPP_ID,
        kind: 'NEW_JOB',
        status: 'INITIATED',
        reason: null,
        metadata: { stage: 'user_dispatch_started' },
        attemptedAt: NOW,
    };
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.stubGlobal('crypto', { randomUUID: () => 'corr-fixed-1' });
    vi.clearAllMocks();
    sharedMock.resolveNewJobKind.mockResolvedValue('NEW_JOB');
    sharedMock.getDispatchDateBucket.mockReturnValue('2026-04-10');
    sharedMock.logDispatch.mockResolvedValue(undefined);
    controlsMock.getAdminDeliveryControls.mockResolvedValue({
        userAlertsEnabled: true,
        userEmailNotificationsEnabled: true,
    });
    prismaMock.opportunity.findFirst.mockResolvedValue(oppRow());
    prismaMock.user.findMany.mockResolvedValue([userRow()]);
    prismaMock.alertDelivery.groupBy.mockResolvedValue([]);
    prismaMock.alertDelivery.findFirst.mockResolvedValue(null);
    prismaMock.alertDelivery.createMany.mockResolvedValue({ count: 1 });
    eligibilityMock.evaluateNewJobEligibility.mockResolvedValue({
        eligible: true,
        relevanceScore: 85,
        relevanceReason: 'skills overlap',
    });
    // Mirror the real channel: a successful email queues its EMAIL entry.
    channelsMock.sendNewJobEmailAlert.mockImplementation(
        async (params: { deliveriesToCreate: Array<Record<string, unknown>>; dedupeKeyBase: string }) => {
            params.deliveriesToCreate.push({
                userId: 'user-1',
                opportunityId: OPP_ID,
                kind: 'NEW_JOB',
                channel: 'EMAIL',
                dedupeKey: `${params.dedupeKeyBase}:EMAIL`,
                metadata: JSON.stringify({ relevanceScore: 85, relevanceReason: 'skills overlap' }),
            });
            return 1;
        },
    );
    channelsMock.sendNewJobPushAlert.mockResolvedValue(1);
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('sendNewJobAlerts gates', () => {
    it('returns zeros without loading the opportunity when admin controls disable user alerts', async () => {
        controlsMock.getAdminDeliveryControls.mockResolvedValue({
            userAlertsEnabled: false,
            userEmailNotificationsEnabled: true,
        });

        const result = await sendNewJobAlerts(OPP_ID);

        expect(result).toEqual(ZEROS);
        expect(prismaMock.opportunity.findFirst).not.toHaveBeenCalled();
        expect(sharedMock.logDispatch).not.toHaveBeenCalled();
        expect(loggerMock.info).toHaveBeenCalledWith(
            'Skipping user job alerts because admin delivery controls disabled them',
            { opportunityId: OPP_ID },
        );
    });

    it('logs ENUM_FALLBACK and returns zeros when NEW_JOB is absent from the DB enum', async () => {
        sharedMock.resolveNewJobKind.mockResolvedValue('HIGHLIGHT');
        prismaMock.opportunity.findFirst.mockResolvedValue(null);

        const result = await sendNewJobAlerts(OPP_ID);

        expect(result).toEqual(ZEROS);
        expect(loggerMock.warn).toHaveBeenCalledWith(
            'AlertKind.NEW_JOB not present in DB enum, falling back to HIGHLIGHT',
            { alertKind: 'HIGHLIGHT' },
        );
        expect(sharedMock.logDispatch).toHaveBeenCalledWith({
            correlationId: 'corr-fixed-1',
            opportunityId: OPP_ID,
            kind: 'HIGHLIGHT',
            status: 'SKIPPED',
            reason: 'ENUM_FALLBACK',
            errorMessage: 'AlertKind.NEW_JOB not present in DB enum; used fallback kind.',
            metadata: { fallbackKind: 'HIGHLIGHT' },
        });
    });

    it('returns zeros for a missing opportunity, loading it with the soft-delete guard', async () => {
        prismaMock.opportunity.findFirst.mockResolvedValue(null);

        const result = await sendNewJobAlerts(OPP_ID);

        expect(result).toEqual(ZEROS);
        expect(prismaMock.opportunity.findFirst).toHaveBeenCalledWith({
            where: { id: OPP_ID, deletedAt: null },
            include: { driveDetails: true },
        });
        expect(prismaMock.user.findMany).not.toHaveBeenCalled();
        expect(loggerMock.info).toHaveBeenCalledWith('Skipping alerts for non-published opportunity', {
            opportunityId: OPP_ID,
        });
    });

    it('returns zeros for a non-PUBLISHED (DRAFT) opportunity', async () => {
        prismaMock.opportunity.findFirst.mockResolvedValue(oppRow({ status: 'DRAFT' }));

        const result = await sendNewJobAlerts(OPP_ID);

        expect(result).toEqual(ZEROS);
        expect(prismaMock.user.findMany).not.toHaveBeenCalled();
    });
});

describe('sendNewJobAlerts happy path', () => {
    it('runs INITIATED → eligibility → dedupe → email → createMany → SENT → push for one eligible user', async () => {
        const result = await sendNewJobAlerts(OPP_ID);

        expect(result).toEqual({ usersSent: 1, emailsSent: 1, appAlertsSent: 1, pushSent: 1 });

        expect(prismaMock.user.findMany).toHaveBeenCalledWith({
            where: { role: { in: ['USER', 'ADMIN'] } },
            select: { id: true, email: true, fullName: true, profile: true, alertPreference: true, follows: true },
        });
        const groupByArg = prismaMock.alertDelivery.groupBy.mock.calls[0][0];
        expect(groupByArg.by).toEqual(['userId']);
        expect(groupByArg.where).toMatchObject({ kind: 'NEW_JOB', channel: 'APP' });
        const gte = groupByArg.where.sentAt.gte as Date;
        expect(gte.getHours()).toBe(0);
        expect(gte.getMinutes()).toBe(0);
        expect(gte.getTime()).toBeLessThanOrEqual(NOW.getTime());
        expect(gte.getTime()).toBeGreaterThan(NOW.getTime() - 24 * 60 * 60 * 1000);

        expect(sharedMock.logDispatch).toHaveBeenNthCalledWith(1, initiatedLog());
        expect(eligibilityMock.evaluateNewJobEligibility).toHaveBeenCalledWith(
            expect.objectContaining({
                correlationId: 'corr-fixed-1',
                alertKind: 'NEW_JOB',
                preference: { enabled: true, emailEnabled: true, minRelevanceScore: 35 },
                alreadySentToday: 0,
                userAttemptedAt: NOW,
            }),
        );
        expect(sharedMock.getDispatchDateBucket).toHaveBeenCalledWith(NOW);
        expect(prismaMock.alertDelivery.findFirst).toHaveBeenCalledWith({
            where: {
                OR: [
                    { dedupeKey: `${DEDUPE_BASE}:APP` },
                    { dedupeKey: `${DEDUPE_BASE}:EMAIL` },
                    { dedupeKey: `${DEDUPE_BASE}:PUSH` },
                ],
            },
            select: { id: true },
        });

        expect(channelsMock.sendNewJobEmailAlert).toHaveBeenCalledWith(
            expect.objectContaining({
                correlationId: 'corr-fixed-1',
                opportunityId: OPP_ID,
                alertKind: 'NEW_JOB',
                frontendUrl: 'https://example.test',
                dedupeKeyBase: DEDUPE_BASE,
                relevanceScore: 85,
                relevanceReason: 'skills overlap',
                enabled: true,
            }),
        );
        expect(prismaMock.alertDelivery.createMany).toHaveBeenCalledWith({
            data: [
                {
                    userId: 'user-1',
                    opportunityId: OPP_ID,
                    kind: 'NEW_JOB',
                    channel: 'APP',
                    dedupeKey: `${DEDUPE_BASE}:APP`,
                    metadata: JSON.stringify({ relevanceScore: 85, relevanceReason: 'skills overlap' }),
                },
                {
                    userId: 'user-1',
                    opportunityId: OPP_ID,
                    kind: 'NEW_JOB',
                    channel: 'EMAIL',
                    dedupeKey: `${DEDUPE_BASE}:EMAIL`,
                    metadata: JSON.stringify({ relevanceScore: 85, relevanceReason: 'skills overlap' }),
                },
            ],
            skipDuplicates: true,
        });
        expect(sharedMock.logDispatch).toHaveBeenNthCalledWith(2, {
            correlationId: 'corr-fixed-1',
            userId: 'user-1',
            opportunityId: OPP_ID,
            kind: 'NEW_JOB',
            channel: 'APP',
            status: 'SENT',
            reason: 'SENT_OK',
            dedupeKey: `${DEDUPE_BASE}:APP`,
            metadata: { relevanceScore: 85, relevanceReason: 'skills overlap' },
            attemptedAt: NOW,
            deliveredAt: NOW,
        });
        expect(channelsMock.sendNewJobPushAlert).toHaveBeenCalledWith(
            expect.objectContaining({ correlationId: 'corr-fixed-1', dedupeKeyBase: DEDUPE_BASE, relevanceScore: 85 }),
        );
        expect(loggerMock.info).toHaveBeenCalledWith('New job alerts sent', {
            opportunityId: OPP_ID,
            usersSent: 1,
            emailsSent: 1,
            appAlertsSent: 1,
            skippedDisabled: 0,
            skippedDailyCap: 0,
            skippedNotEligible: 0,
            pushSent: 1,
        });
    });

    it('aggregates counts across two eligible users (push returns 1 then 0)', async () => {
        prismaMock.user.findMany.mockResolvedValue([
            userRow(),
            userRow({ id: 'user-2', email: 'two@example.test' }),
        ]);
        channelsMock.sendNewJobPushAlert.mockResolvedValueOnce(1).mockResolvedValueOnce(0);

        const result = await sendNewJobAlerts(OPP_ID);

        expect(result).toEqual({ usersSent: 2, emailsSent: 2, appAlertsSent: 2, pushSent: 1 });
        expect(prismaMock.alertDelivery.createMany).toHaveBeenCalledTimes(2);
    });
});

describe('sendNewJobAlerts preference and email gating', () => {
    it('passes the default preference when the user has no alertPreference row', async () => {
        prismaMock.user.findMany.mockResolvedValue([userRow({ alertPreference: null })]);
        channelsMock.sendNewJobEmailAlert.mockResolvedValue(0);

        await sendNewJobAlerts(OPP_ID);

        const eligibilityArg = eligibilityMock.evaluateNewJobEligibility.mock.calls[0][0];
        expect(eligibilityArg.preference).toEqual({ enabled: true, emailEnabled: false, minRelevanceScore: 35 });
        // Default preference disables email even with admin email controls on.
        expect(channelsMock.sendNewJobEmailAlert.mock.calls[0][0].enabled).toBe(false);
    });

    it('disables the email channel when admin email controls are off', async () => {
        controlsMock.getAdminDeliveryControls.mockResolvedValue({
            userAlertsEnabled: true,
            userEmailNotificationsEnabled: false,
        });
        channelsMock.sendNewJobEmailAlert.mockResolvedValue(0);

        const result = await sendNewJobAlerts(OPP_ID);

        expect(channelsMock.sendNewJobEmailAlert.mock.calls[0][0].enabled).toBe(false);
        expect(result.emailsSent).toBe(0);
        expect(result.appAlertsSent).toBe(1);
    });

    it('disables the email channel when the user has no email address', async () => {
        prismaMock.user.findMany.mockResolvedValue([userRow({ email: null })]);
        channelsMock.sendNewJobEmailAlert.mockResolvedValue(0);

        await sendNewJobAlerts(OPP_ID);

        expect(channelsMock.sendNewJobEmailAlert.mock.calls[0][0].enabled).toBe(false);
    });

    it('feeds groupBy daily counts into eligibility as alreadySentToday per user', async () => {
        prismaMock.user.findMany.mockResolvedValue([userRow(), userRow({ id: 'user-2', email: 'two@example.test' })]);
        prismaMock.alertDelivery.groupBy.mockResolvedValue([{ userId: 'user-1', _count: { _all: 3 } }]);
        eligibilityMock.evaluateNewJobEligibility.mockResolvedValue({
            eligible: false,
            reason: 'daily-cap',
        });

        await sendNewJobAlerts(OPP_ID);

        const calls = eligibilityMock.evaluateNewJobEligibility.mock.calls;
        expect(calls[0][0].alreadySentToday).toBe(3);
        expect(calls[1][0].alreadySentToday).toBe(0);
    });
});

describe('sendNewJobAlerts eligibility skips and dedupe', () => {
    it.each([
        ['disabled', 'skippedDisabled'],
        ['daily-cap', 'skippedDailyCap'],
        ['not-eligible', 'skippedNotEligible'],
    ])('counts reason %s in the final summary and sends nothing', async (reason, counter) => {
        eligibilityMock.evaluateNewJobEligibility.mockResolvedValue({ eligible: false, reason });

        const result = await sendNewJobAlerts(OPP_ID);

        expect(result).toEqual(ZEROS);
        expect(sharedMock.logDispatch).toHaveBeenCalledTimes(1);
        expect(sharedMock.logDispatch).toHaveBeenCalledWith(initiatedLog());
        expect(prismaMock.alertDelivery.findFirst).not.toHaveBeenCalled();
        expect(channelsMock.sendNewJobEmailAlert).not.toHaveBeenCalled();
        expect(prismaMock.alertDelivery.createMany).not.toHaveBeenCalled();
        expect(loggerMock.info).toHaveBeenCalledWith(
            'New job alerts sent',
            expect.objectContaining({ [counter]: 1, usersSent: 0 }),
        );
    });

    it('skips as pre_delivery_dedupe when any channel delivery already exists for the bucket', async () => {
        prismaMock.alertDelivery.findFirst.mockResolvedValue({ id: 'ad-existing' });

        const result = await sendNewJobAlerts(OPP_ID);

        expect(result).toEqual(ZEROS);
        expect(sharedMock.logDispatch).toHaveBeenNthCalledWith(2, {
            correlationId: 'corr-fixed-1',
            userId: 'user-1',
            opportunityId: OPP_ID,
            kind: 'NEW_JOB',
            status: 'SKIPPED',
            reason: 'DEDUPE_HIT',
            dedupeKey: DEDUPE_BASE,
            metadata: { stage: 'pre_delivery_dedupe' },
            attemptedAt: NOW,
        });
        expect(channelsMock.sendNewJobEmailAlert).not.toHaveBeenCalled();
        expect(prismaMock.alertDelivery.createMany).not.toHaveBeenCalled();
    });
});

describe('sendNewJobAlerts documented propagation semantics', () => {
    it('rejects when the INITIATED logDispatch throws, before eligibility runs', async () => {
        sharedMock.logDispatch.mockRejectedValue(new Error('log db down'));

        await expect(sendNewJobAlerts(OPP_ID)).rejects.toThrow('log db down');
        expect(eligibilityMock.evaluateNewJobEligibility).not.toHaveBeenCalled();
    });

    it('rejects when createMany throws, before that user push is attempted', async () => {
        prismaMock.alertDelivery.createMany.mockRejectedValue(new Error('db down'));

        await expect(sendNewJobAlerts(OPP_ID)).rejects.toThrow('db down');
        expect(channelsMock.sendNewJobEmailAlert).toHaveBeenCalledTimes(1);
        expect(channelsMock.sendNewJobPushAlert).not.toHaveBeenCalled();
    });
});

describe('sendNewJobAlerts correlation id fallback', () => {
    it('falls back to a timestamp-random id when crypto.randomUUID is absent', async () => {
        vi.stubGlobal('crypto', {});

        await sendNewJobAlerts(OPP_ID);

        expect(sharedMock.logDispatch.mock.calls[0][0].correlationId).toMatch(
            new RegExp(`^${NOW.getTime()}-[0-9a-z]+$`),
        );
    });

    it('falls back when global crypto is undefined', async () => {
        vi.stubGlobal('crypto', undefined);

        await sendNewJobAlerts(OPP_ID);

        expect(sharedMock.logDispatch.mock.calls[0][0].correlationId).toMatch(
            new RegExp(`^${NOW.getTime()}-[0-9a-z]+$`),
        );
    });
});