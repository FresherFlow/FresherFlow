import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Opportunity } from '@fresherflow/types';

/**
 * Direct-service slice of notificationChannels.service.ts
 * (sendNewJobEmailAlert / sendNewJobPushAlert), previously at 0% lines
 * (isolated probe via notification-eligibility.test.ts, which never loads
 * this module: 0/21 lines, 0/12 branches, 0/3 functions).
 *
 * Seam: the two channel senders observed at their module boundaries —
 * EmailService, sendNewJobPush, logDispatch and prisma.alertDelivery —
 * with the real buildOpportunityUrl from @fresherflow/utils. Expected
 * values are independent literals.
 *
 * Note on semantics pinned here: both senders increment their counter
 * after the channel send succeeds and before the SENT dispatch log, so a
 * throwing SENT log still counts the send (original inline behaviour the
 * extraction preserved, per the module header). The push delivery-row
 * create is swallowed on failure, also as before.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        alertDelivery: {
            create: vi.fn(),
        },
    };
    const emailMock = {
        sendNewJobAlert: vi.fn(),
    };
    const pushMock = {
        sendNewJobPush: vi.fn(),
    };
    const sharedMock = {
        logDispatch: vi.fn(),
    };
    const loggerMock = {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
    };
    return { prismaMock, emailMock, pushMock, sharedMock, loggerMock };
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

vi.mock('@fresherflow/utils', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@fresherflow/utils')>();
    return { ...actual, logger: h.loggerMock };
});

vi.mock('../infrastructure/services/alerts/email.service', () => ({
    EmailService: { sendNewJobAlert: h.emailMock.sendNewJobAlert },
}));

vi.mock('../infrastructure/services/alerts/push.service', () => ({
    sendNewJobPush: h.pushMock.sendNewJobPush,
}));

vi.mock('../infrastructure/services/alerts/notificationShared', () => ({
    logDispatch: h.sharedMock.logDispatch,
}));

import { sendNewJobEmailAlert, sendNewJobPushAlert } from '../infrastructure/services/alerts/notificationChannels.service';

const { prismaMock, emailMock, pushMock, sharedMock, loggerMock } = h;

const NOW = new Date('2026-04-10T02:30:00.000Z');
const ATTEMPTED = new Date('2026-04-10T02:29:00.000Z');
const DEDUPE_BASE = 'user-1:NEW_JOB:opp-1:2026-04-10';

function oppRow(overrides: Record<string, unknown> = {}) {
    return {
        id: 'opp-1',
        slug: 'backend-intern-at-acme',
        title: 'Backend Intern',
        company: 'Acme',
        locations: ['Hyderabad', 'Remote'],
        category: 'EMPLOYMENT',
        ...overrides,
    } as unknown as Opportunity;
}

function emailParams(overrides: Record<string, unknown> = {}) {
    return {
        correlationId: 'corr-1',
        user: { id: 'user-1', email: 'u@example.test', fullName: 'Test User' },
        opportunity: oppRow(),
        opportunityId: 'opp-1',
        alertKind: 'NEW_JOB' as never,
        frontendUrl: 'https://example.test',
        dedupeKeyBase: DEDUPE_BASE,
        relevanceScore: 85,
        relevanceReason: 'skills overlap',
        userAttemptedAt: ATTEMPTED,
        enabled: true,
        deliveriesToCreate: [] as Array<Record<string, unknown>>,
        ...overrides,
    };
}

function pushParams(overrides: Record<string, unknown> = {}) {
    return {
        correlationId: 'corr-1',
        user: { id: 'user-1' },
        opportunity: oppRow(),
        alertKind: 'NEW_JOB' as never,
        dedupeKeyBase: DEDUPE_BASE,
        relevanceScore: 85,
        relevanceReason: 'skills overlap',
        userAttemptedAt: ATTEMPTED,
        ...overrides,
    };
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.clearAllMocks();
    emailMock.sendNewJobAlert.mockResolvedValue(undefined);
    pushMock.sendNewJobPush.mockResolvedValue(true);
    sharedMock.logDispatch.mockResolvedValue(undefined);
    prismaMock.alertDelivery.create.mockResolvedValue({ id: 'ad-1' });
});

afterEach(() => {
    vi.useRealTimers();
});

describe('sendNewJobEmailAlert gates', () => {
    it('returns 0 without sending when the channel is disabled', async () => {
        const params = emailParams({ enabled: false });

        const sent = await sendNewJobEmailAlert(params);

        expect(sent).toBe(0);
        expect(emailMock.sendNewJobAlert).not.toHaveBeenCalled();
        expect(params.deliveriesToCreate).toEqual([]);
        expect(sharedMock.logDispatch).not.toHaveBeenCalled();
    });

    it('returns 0 without sending when the user has no email address', async () => {
        const params = emailParams({ user: { id: 'user-1', email: null, fullName: 'Test User' } });

        const sent = await sendNewJobEmailAlert(params);

        expect(sent).toBe(0);
        expect(emailMock.sendNewJobAlert).not.toHaveBeenCalled();
        expect(params.deliveriesToCreate).toEqual([]);
    });
});

describe('sendNewJobEmailAlert delivery', () => {
    it('sends the email, queues the EMAIL delivery entry, counts 1, and logs SENT', async () => {
        const params = emailParams();

        const sent = await sendNewJobEmailAlert(params);

        expect(sent).toBe(1);
        expect(emailMock.sendNewJobAlert).toHaveBeenCalledWith('u@example.test', 'Test User', {
            title: 'Backend Intern',
            company: 'Acme',
            location: 'Hyderabad',
            applyUrl: 'https://example.test/jobs/backend-intern-at-acme',
        });
        expect(params.deliveriesToCreate).toEqual([
            {
                userId: 'user-1',
                opportunityId: 'opp-1',
                kind: 'NEW_JOB',
                channel: 'EMAIL',
                dedupeKey: `${DEDUPE_BASE}:EMAIL`,
                metadata: JSON.stringify({ relevanceScore: 85, relevanceReason: 'skills overlap' }),
            },
        ]);
        expect(sharedMock.logDispatch).toHaveBeenCalledWith({
            correlationId: 'corr-1',
            userId: 'user-1',
            opportunityId: 'opp-1',
            kind: 'NEW_JOB',
            channel: 'EMAIL',
            status: 'SENT',
            reason: 'SENT_OK',
            dedupeKey: `${DEDUPE_BASE}:EMAIL`,
            metadata: { relevanceScore: 85, relevanceReason: 'skills overlap' },
            attemptedAt: ATTEMPTED,
            deliveredAt: NOW,
        });
    });

    it('falls back to the name "User" and a null location when they are missing', async () => {
        const params = emailParams({
            user: { id: 'user-1', email: 'u@example.test', fullName: null },
            opportunity: oppRow({ locations: [] }),
        });

        await sendNewJobEmailAlert(params);

        expect(emailMock.sendNewJobAlert).toHaveBeenCalledWith('u@example.test', 'User', {
            title: 'Backend Intern',
            company: 'Acme',
            location: null,
            applyUrl: 'https://example.test/jobs/backend-intern-at-acme',
        });
    });

    it('returns 1 and queues the delivery even when the SENT log throws (count-before-log semantics)', async () => {
        sharedMock.logDispatch
            .mockRejectedValueOnce(new Error('log down'))
            .mockResolvedValue(undefined);
        const params = emailParams();

        const sent = await sendNewJobEmailAlert(params);

        expect(sent).toBe(1);
        expect(params.deliveriesToCreate).toHaveLength(1);
        expect(sharedMock.logDispatch).toHaveBeenCalledTimes(2);
        expect(sharedMock.logDispatch.mock.calls[1][0]).toMatchObject({
            status: 'FAILED',
            reason: 'CHANNEL_ERROR',
            errorMessage: 'log down',
        });
    });
});

describe('sendNewJobEmailAlert failures', () => {
    it('returns 0, queues nothing, and logs FAILED with the Error message when the send throws', async () => {
        const smtpError = new Error('smtp down');
        emailMock.sendNewJobAlert.mockRejectedValue(smtpError);
        const params = emailParams();

        const sent = await sendNewJobEmailAlert(params);

        expect(sent).toBe(0);
        expect(params.deliveriesToCreate).toEqual([]);
        expect(loggerMock.error).toHaveBeenCalledWith('Failed to send new job email', {
            userId: 'user-1',
            opportunityId: 'opp-1',
            error: smtpError,
        });
        expect(sharedMock.logDispatch).toHaveBeenCalledWith({
            correlationId: 'corr-1',
            userId: 'user-1',
            opportunityId: 'opp-1',
            kind: 'NEW_JOB',
            channel: 'EMAIL',
            status: 'FAILED',
            reason: 'CHANNEL_ERROR',
            dedupeKey: `${DEDUPE_BASE}:EMAIL`,
            errorMessage: 'smtp down',
            metadata: { relevanceScore: 85, relevanceReason: 'skills overlap' },
            attemptedAt: ATTEMPTED,
        });
    });

    it('stringifies a non-Error send failure into the FAILED log', async () => {
        emailMock.sendNewJobAlert.mockRejectedValue('smtp-boom');
        const params = emailParams();

        const sent = await sendNewJobEmailAlert(params);

        expect(sent).toBe(0);
        expect(sharedMock.logDispatch).toHaveBeenCalledWith(
            expect.objectContaining({ status: 'FAILED', errorMessage: 'smtp-boom' }),
        );
    });
});

describe('sendNewJobPushAlert delivery', () => {
    it('queues the push, writes the PUSH delivery row, counts 1, and logs SENT with queued:true', async () => {
        const sent = await sendNewJobPushAlert(pushParams());

        expect(sent).toBe(1);
        expect(pushMock.sendNewJobPush).toHaveBeenCalledWith('user-1', {
            title: 'Backend Intern',
            company: 'Acme',
            opportunityId: 'opp-1',
            opportunitySlug: 'backend-intern-at-acme',
            category: 'EMPLOYMENT',
        });
        expect(prismaMock.alertDelivery.create).toHaveBeenCalledWith({
            data: {
                userId: 'user-1',
                opportunityId: 'opp-1',
                kind: 'NEW_JOB',
                channel: 'PUSH',
                dedupeKey: `${DEDUPE_BASE}:PUSH`,
                metadata: JSON.stringify({ relevanceScore: 85, relevanceReason: 'skills overlap' }),
            },
        });
        expect(sharedMock.logDispatch).toHaveBeenCalledWith({
            correlationId: 'corr-1',
            userId: 'user-1',
            opportunityId: 'opp-1',
            kind: 'NEW_JOB',
            channel: 'PUSH',
            status: 'SENT',
            reason: 'SENT_OK',
            dedupeKey: `${DEDUPE_BASE}:PUSH`,
            metadata: { relevanceScore: 85, relevanceReason: 'skills overlap', queued: true },
            attemptedAt: ATTEMPTED,
            deliveredAt: NOW,
        });
    });

    it('Fix: returns 0 with no delivery row and no SENT log when sendNewJobPush queued nothing', async () => {
        // sendNewJobPush resolves false when the user has no subscription or an
        // unsupported platform row; nothing was queued, so nothing may be
        // counted, recorded, or logged as sent.
        pushMock.sendNewJobPush.mockResolvedValue(false);

        const sent = await sendNewJobPushAlert(pushParams());

        expect(sent).toBe(0);
        expect(prismaMock.alertDelivery.create).not.toHaveBeenCalled();
        expect(sharedMock.logDispatch).not.toHaveBeenCalled();
    });

    it('still counts the push and logs SENT when the delivery-row create fails (swallowed)', async () => {
        prismaMock.alertDelivery.create.mockRejectedValue(new Error('fk violation'));

        const sent = await sendNewJobPushAlert(pushParams());

        expect(sent).toBe(1);
        expect(sharedMock.logDispatch).toHaveBeenCalledWith(
            expect.objectContaining({ status: 'SENT', channel: 'PUSH' }),
        );
    });

    it('returns 1 even when the SENT log throws after a successful queue (count-before-log semantics)', async () => {
        sharedMock.logDispatch
            .mockRejectedValueOnce(new Error('log down'))
            .mockResolvedValue(undefined);

        const sent = await sendNewJobPushAlert(pushParams());

        expect(sent).toBe(1);
        expect(prismaMock.alertDelivery.create).toHaveBeenCalledTimes(1);
        expect(sharedMock.logDispatch).toHaveBeenCalledTimes(2);
        expect(sharedMock.logDispatch.mock.calls[1][0]).toMatchObject({
            status: 'FAILED',
            channel: 'PUSH',
            errorMessage: 'log down',
        });
    });
});

describe('sendNewJobPushAlert failures', () => {
    it('returns 0 and logs FAILED with the Error message when queueing throws', async () => {
        pushMock.sendNewJobPush.mockRejectedValue(new Error('queue down'));

        const sent = await sendNewJobPushAlert(pushParams());

        expect(sent).toBe(0);
        expect(prismaMock.alertDelivery.create).not.toHaveBeenCalled();
        expect(sharedMock.logDispatch).toHaveBeenCalledWith({
            correlationId: 'corr-1',
            userId: 'user-1',
            opportunityId: 'opp-1',
            kind: 'NEW_JOB',
            channel: 'PUSH',
            status: 'FAILED',
            reason: 'CHANNEL_ERROR',
            dedupeKey: `${DEDUPE_BASE}:PUSH`,
            errorMessage: 'queue down',
            metadata: { relevanceScore: 85, relevanceReason: 'skills overlap' },
            attemptedAt: ATTEMPTED,
        });
    });

    it('uses the fixed message for a non-Error queue failure', async () => {
        pushMock.sendNewJobPush.mockRejectedValue('queue-boom');

        const sent = await sendNewJobPushAlert(pushParams());

        expect(sent).toBe(0);
        expect(sharedMock.logDispatch).toHaveBeenCalledWith(
            expect.objectContaining({ status: 'FAILED', errorMessage: 'Failed to queue push' }),
        );
    });
});