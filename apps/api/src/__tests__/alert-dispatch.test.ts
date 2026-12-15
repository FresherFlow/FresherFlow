import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Direct-service slice of alertDispatch.service.ts (dispatchAlert +
 * retryFailedDispatches), complementing the real-dispatch coverage in
 * savedSearchAlerts.test.ts.
 *
 * Before this suite (isolated probe running savedSearchAlerts.test.ts with
 * --coverage.include scoped to this file):
 *   alertDispatch.service.ts  lines 51.47% (35/68), branches 44.57% (37/83),
 *   functions 66.66% (4/6).
 * Uncovered: the retry path, no-sender skips, unique-violation races,
 * channel failure logging, and the correlation-id fallback.
 *
 * Seam: the public exports observed at the mocked Prisma boundary
 * (alertDelivery / alertDispatchLog) and a mocked crypto.randomUUID.
 * Expected values are independent literals.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        alertDelivery: {
            findUnique: vi.fn(),
            create: vi.fn(),
        },
        alertDispatchLog: {
            create: vi.fn(),
            findMany: vi.fn(),
        },
    };
    const cryptoMock = {
        randomUUID: vi.fn(),
    };
    const loggerMock = {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
    };
    return { prismaMock, cryptoMock, loggerMock };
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

vi.mock('crypto', () => ({
    default: { randomUUID: h.cryptoMock.randomUUID },
}));

import {
    __testables,
    dispatchAlert,
    getDispatchDateBucket,
    newCorrelationId,
    retryFailedDispatches,
} from '../infrastructure/services/alerts/alertDispatch.service';

const { prismaMock, cryptoMock, loggerMock } = h;

const NOW = new Date('2026-04-10T02:30:00.000Z');
const SINCE_7D = new Date(NOW.getTime() - 7 * 24 * 60 * 60 * 1000);
const DEDUPE_BASE = 'user-1:TEST:opp-1';

function dispatchRequest(overrides: Record<string, unknown> = {}) {
    return {
        userId: 'user-1',
        opportunityId: 'opp-1',
        kind: 'NEW_JOB' as never,
        dedupeKeyBase: DEDUPE_BASE,
        correlationId: 'corr-1',
        ...overrides,
    };
}

function logCreates() {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return prismaMock.alertDispatchLog.create.mock.calls.map((c: any[]) => c[0].data);
}

function failedRow(overrides: Record<string, unknown> = {}) {
    return {
        id: 'log-failed-1',
        correlationId: 'corr-old',
        userId: 'user-1',
        opportunityId: 'opp-1',
        kind: 'NEW_JOB',
        dedupeKey: `${DEDUPE_BASE}:APP`,
        ...overrides,
    };
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.clearAllMocks();
    cryptoMock.randomUUID.mockReturnValue('uuid-fixed-1');
    prismaMock.alertDispatchLog.create.mockResolvedValue({ id: 'log-1' });
    prismaMock.alertDispatchLog.findMany.mockResolvedValue([]);
    prismaMock.alertDelivery.findUnique.mockResolvedValue(null);
    prismaMock.alertDelivery.create.mockResolvedValue({ id: 'ad-1' });
});

afterEach(() => {
    vi.useRealTimers();
});

describe('newCorrelationId and getDispatchDateBucket', () => {
    it('returns crypto.randomUUID()', () => {
        expect(newCorrelationId()).toBe('uuid-fixed-1');
        expect(cryptoMock.randomUUID).toHaveBeenCalledTimes(1);
    });

    it('falls back to a timestamp-random id when randomUUID throws', () => {
        cryptoMock.randomUUID.mockImplementation(() => {
            throw new Error('no entropy');
        });

        const id = newCorrelationId();

        expect(id).toMatch(new RegExp(`^${NOW.getTime()}-[0-9a-z]+$`));
    });

    it('buckets dates by UTC ISO day, defaulting to today', () => {
        expect(getDispatchDateBucket(new Date('2026-01-02T23:59:59.000Z'))).toBe('2026-01-02');
        expect(getDispatchDateBucket()).toBe('2026-04-10');
    });
});

describe('logDispatch (internal, via __testables)', () => {
    it('writes nulls for absent optional fields and undefined metadata', async () => {
        await __testables.logDispatch({ correlationId: 'c-1', kind: 'NEW_JOB' as never, status: 'SENT' as never });

        expect(prismaMock.alertDispatchLog.create).toHaveBeenCalledWith({
            data: {
                correlationId: 'c-1',
                userId: null,
                opportunityId: null,
                kind: 'NEW_JOB',
                channel: null,
                status: 'SENT',
                reason: null,
                dedupeKey: null,
                errorMessage: null,
                metadata: undefined,
                attemptedAt: undefined,
                deliveredAt: undefined,
            },
        });
    });

    it('swallows a logging failure and warns with the Error message', async () => {
        prismaMock.alertDispatchLog.create.mockRejectedValue(new Error('log db down'));

        await expect(
            __testables.logDispatch({ correlationId: 'c-1', kind: 'NEW_JOB' as never, status: 'SENT' as never }),
        ).resolves.toBeUndefined();
        expect(loggerMock.warn).toHaveBeenCalledWith('[dispatch] Failed to write dispatch log', {
            error: 'log db down',
        });
    });

    it('stringifies a non-Error logging failure into the warn', async () => {
        prismaMock.alertDispatchLog.create.mockRejectedValue('log-boom');

        await __testables.logDispatch({ correlationId: 'c-1', kind: 'NEW_JOB' as never, status: 'SENT' as never });

        expect(loggerMock.warn).toHaveBeenCalledWith('[dispatch] Failed to write dispatch log', {
            error: 'log-boom',
        });
    });
});

describe('dispatchAlert happy paths', () => {
    it('defaults to the APP channel with a generated correlation id, logs INITIATED then SENT', async () => {
        const result = await dispatchAlert({
            userId: 'user-1',
            opportunityId: 'opp-1',
            kind: 'NEW_JOB' as never,
            dedupeKeyBase: DEDUPE_BASE,
            metadata: { source: 'test' },
        });

        expect(result).toEqual({ correlationId: 'uuid-fixed-1', delivered: ['APP'], skipped: [], failed: [] });
        expect(prismaMock.alertDelivery.findUnique).toHaveBeenCalledWith({
            where: { dedupeKey: `${DEDUPE_BASE}:APP` },
            select: { id: true },
        });
        expect(prismaMock.alertDelivery.create).toHaveBeenCalledWith({
            data: {
                userId: 'user-1',
                opportunityId: 'opp-1',
                kind: 'NEW_JOB',
                channel: 'APP',
                dedupeKey: `${DEDUPE_BASE}:APP`,
                metadata: JSON.stringify({ source: 'test' }),
            },
        });
        const logs = logCreates();
        expect(logs).toHaveLength(2);
        expect(logs[0]).toMatchObject({
            status: 'INITIATED',
            correlationId: 'uuid-fixed-1',
            channel: null,
            metadata: { stage: 'dispatch_started', channels: ['APP'], source: 'test' },
            attemptedAt: NOW,
        });
        expect(logs[1]).toMatchObject({
            status: 'SENT',
            reason: 'SENT_OK',
            channel: 'APP',
            dedupeKey: `${DEDUPE_BASE}:APP`,
            deliveredAt: NOW,
        });
    });

    it('stores null delivery metadata when the request carries none', async () => {
        await dispatchAlert(dispatchRequest());

        expect(prismaMock.alertDelivery.create.mock.calls[0][0].data.metadata).toBeNull();
        // logDispatch maps a null metadata param to undefined (field omitted).
        expect(logCreates()[1].metadata).toBeUndefined();
    });

    it('passes a null opportunityId through INITIATED, delivery, and SENT logs', async () => {
        const result = await dispatchAlert(dispatchRequest({ opportunityId: null }));

        expect(result.delivered).toEqual(['APP']);
        expect(prismaMock.alertDelivery.create.mock.calls[0][0].data.opportunityId).toBeNull();
        expect(logCreates().every((l: { opportunityId: unknown }) => l.opportunityId === null)).toBe(true);
    });

    it('delivers EMAIL via the supplied sender before writing the delivery row', async () => {
        const sendEmail = vi.fn(async () => undefined);

        const result = await dispatchAlert(dispatchRequest({ channels: ['EMAIL'], sendEmail }));

        expect(result.delivered).toEqual(['EMAIL']);
        expect(sendEmail).toHaveBeenCalledTimes(1);
        expect(prismaMock.alertDelivery.create.mock.calls[0][0].data).toMatchObject({
            channel: 'EMAIL',
            dedupeKey: `${DEDUPE_BASE}:EMAIL`,
        });
    });

    it('delivers PUSH via the supplied sender with the PUSH channel enum', async () => {
        const sendPush = vi.fn(async () => undefined);

        const result = await dispatchAlert(dispatchRequest({ channels: ['PUSH'], sendPush }));

        expect(result.delivered).toEqual(['PUSH']);
        expect(sendPush).toHaveBeenCalledTimes(1);
        expect(prismaMock.alertDelivery.create.mock.calls[0][0].data.channel).toBe('PUSH');
    });

    it('delivers multiple channels in request order with per-channel dedupe keys', async () => {
        const sendEmail = vi.fn(async () => undefined);
        const sendPush = vi.fn(async () => undefined);

        const result = await dispatchAlert(
            dispatchRequest({ channels: ['APP', 'EMAIL', 'PUSH'], sendEmail, sendPush }),
        );

        expect(result.delivered).toEqual(['APP', 'EMAIL', 'PUSH']);
        expect(prismaMock.alertDelivery.create.mock.calls.map((c) => c[0].data.dedupeKey)).toEqual([
            `${DEDUPE_BASE}:APP`,
            `${DEDUPE_BASE}:EMAIL`,
            `${DEDUPE_BASE}:PUSH`,
        ]);
        expect(logCreates()[0].metadata).toMatchObject({ channels: ['APP', 'EMAIL', 'PUSH'] });
    });

    it('does nothing per-channel for an empty channel list beyond the INITIATED log', async () => {
        const result = await dispatchAlert(dispatchRequest({ channels: [] }));

        expect(result).toEqual({ correlationId: 'corr-1', delivered: [], skipped: [], failed: [] });
        expect(prismaMock.alertDelivery.findUnique).not.toHaveBeenCalled();
        expect(logCreates()).toHaveLength(1);
    });
});

describe('dispatchAlert skips', () => {
    it('skips EMAIL with NO_SENDER when no email sender is supplied, before any dedupe probe', async () => {
        const result = await dispatchAlert(dispatchRequest({ channels: ['EMAIL'] }));

        expect(result.skipped).toEqual([{ channel: 'EMAIL', reason: 'NO_SENDER' }]);
        expect(result.delivered).toEqual([]);
        expect(prismaMock.alertDelivery.findUnique).not.toHaveBeenCalled();
        expect(logCreates()[1]).toMatchObject({
            status: 'SKIPPED',
            reason: 'CHANNEL_ERROR',
            channel: 'EMAIL',
            errorMessage: 'No email sender supplied for EMAIL channel',
        });
    });

    it('skips PUSH with NO_SENDER when no push sender is supplied', async () => {
        const result = await dispatchAlert(dispatchRequest({ channels: ['PUSH'] }));

        expect(result.skipped).toEqual([{ channel: 'PUSH', reason: 'NO_SENDER' }]);
        expect(logCreates()[1]).toMatchObject({
            status: 'SKIPPED',
            channel: 'PUSH',
            errorMessage: 'No push sender supplied for PUSH channel',
        });
    });

    it('skips as DEDUPE_HIT when the delivery row already exists, without calling the sender', async () => {
        prismaMock.alertDelivery.findUnique.mockResolvedValue({ id: 'ad-existing' });
        const sendEmail = vi.fn(async () => undefined);

        const result = await dispatchAlert(dispatchRequest({ channels: ['EMAIL'], sendEmail }));

        expect(result.skipped).toEqual([{ channel: 'EMAIL', reason: 'DEDUPE_HIT' }]);
        expect(sendEmail).not.toHaveBeenCalled();
        expect(prismaMock.alertDelivery.create).not.toHaveBeenCalled();
        expect(logCreates()[1]).toMatchObject({ status: 'SKIPPED', reason: 'DEDUPE_HIT', channel: 'EMAIL' });
    });

    it('treats a unique-violation on create as a raced DEDUPE_HIT skip', async () => {
        prismaMock.alertDelivery.create.mockRejectedValue({ code: 'P2002' });

        const result = await dispatchAlert(dispatchRequest());

        expect(result.skipped).toEqual([{ channel: 'APP', reason: 'DEDUPE_HIT' }]);
        expect(result.delivered).toEqual([]);
        expect(result.failed).toEqual([]);
        expect(logCreates()[1]).toMatchObject({ status: 'SKIPPED', reason: 'DEDUPE_HIT' });
    });
});

describe('dispatchAlert failures', () => {
    it('records FAILED and returns the failure when the email sender throws an Error', async () => {
        const sendEmail = vi.fn(async () => {
            throw new Error('smtp down');
        });

        const result = await dispatchAlert(dispatchRequest({ channels: ['EMAIL'], sendEmail }));

        expect(result.failed).toEqual([{ channel: 'EMAIL', error: 'smtp down' }]);
        expect(result.delivered).toEqual([]);
        expect(prismaMock.alertDelivery.create).not.toHaveBeenCalled();
        expect(loggerMock.warn).toHaveBeenCalledWith('[dispatch] Channel dispatch failed', {
            correlationId: 'corr-1',
            userId: 'user-1',
            channel: 'EMAIL',
            error: 'smtp down',
        });
        expect(logCreates()[1]).toMatchObject({
            status: 'FAILED',
            reason: 'CHANNEL_ERROR',
            channel: 'EMAIL',
            errorMessage: 'smtp down',
        });
    });

    it('stringifies a non-Error sender failure', async () => {
        const sendPush = vi.fn(async () => {
            // Intentional non-Error throw: exercises the String(error) branch.
            throw 'push-boom';
        });

        const result = await dispatchAlert(dispatchRequest({ channels: ['PUSH'], sendPush }));

        expect(result.failed).toEqual([{ channel: 'PUSH', error: 'push-boom' }]);
    });

    it('records FAILED when delivery creation throws a non-unique Error after the sender ran', async () => {
        const sendEmail = vi.fn(async () => undefined);
        prismaMock.alertDelivery.create.mockRejectedValue(new Error('db down'));

        const result = await dispatchAlert(dispatchRequest({ channels: ['EMAIL'], sendEmail }));

        expect(sendEmail).toHaveBeenCalledTimes(1);
        expect(result.failed).toEqual([{ channel: 'EMAIL', error: 'db down' }]);
        expect(logCreates()[1]).toMatchObject({ status: 'FAILED', errorMessage: 'db down' });
    });

    it('stringifies a non-Error delivery-create failure', async () => {
        prismaMock.alertDelivery.create.mockRejectedValue('db-boom');

        const result = await dispatchAlert(dispatchRequest());

        expect(result.failed).toEqual([{ channel: 'APP', error: 'db-boom' }]);
    });

    it('still delivers when the INITIATED log write itself fails (logging never throws)', async () => {
        prismaMock.alertDispatchLog.create
            .mockRejectedValueOnce(new Error('log down'))
            .mockResolvedValue({ id: 'log-2' });

        const result = await dispatchAlert(dispatchRequest());

        expect(result.delivered).toEqual(['APP']);
        expect(loggerMock.warn).toHaveBeenCalledWith('[dispatch] Failed to write dispatch log', {
            error: 'log down',
        });
    });
});

describe('retryFailedDispatches', () => {
    it('Fix: queries FAILED APP-channel logs from the last 7 days only', async () => {
        const result = await retryFailedDispatches();

        expect(prismaMock.alertDispatchLog.findMany).toHaveBeenCalledWith({
            where: { status: 'FAILED', channel: 'APP', createdAt: { gte: SINCE_7D } },
            orderBy: { createdAt: 'asc' },
            take: 50,
            select: { id: true, correlationId: true, userId: true, opportunityId: true, kind: true, dedupeKey: true },
        });
        expect(result).toEqual({ retried: 0, delivered: 0, alreadyDelivered: 0 });
    });

    it('clamps the limit into [1, 200]', async () => {
        await retryFailedDispatches(0);
        await retryFailedDispatches(999);

        const calls = prismaMock.alertDispatchLog.findMany.mock.calls;
        expect(calls[0][0].take).toBe(1);
        expect(calls[1][0].take).toBe(200);
    });

    it('recreates the APP delivery for a failed row and logs retry_succeeded', async () => {
        prismaMock.alertDispatchLog.findMany.mockResolvedValue([failedRow()]);

        const result = await retryFailedDispatches(10);

        expect(result).toEqual({ retried: 1, delivered: 1, alreadyDelivered: 0 });
        expect(prismaMock.alertDelivery.create).toHaveBeenCalledWith({
            data: {
                userId: 'user-1',
                opportunityId: 'opp-1',
                kind: 'NEW_JOB',
                channel: 'APP',
                dedupeKey: `${DEDUPE_BASE}:APP`,
                metadata: JSON.stringify({ retriedFrom: 'log-failed-1' }),
            },
        });
        expect(logCreates()[0]).toMatchObject({
            correlationId: 'corr-old',
            status: 'SENT',
            reason: 'SENT_OK',
            channel: 'APP',
            metadata: { stage: 'retry_succeeded' },
            deliveredAt: NOW,
        });
    });

    it('counts already-delivered rows and logs a single SKIPPED no-op per row', async () => {
        prismaMock.alertDispatchLog.findMany.mockResolvedValue([failedRow()]);
        prismaMock.alertDelivery.findUnique.mockResolvedValue({ id: 'ad-existing' });

        const result = await retryFailedDispatches();

        expect(result).toEqual({ retried: 1, delivered: 0, alreadyDelivered: 1 });
        expect(prismaMock.alertDelivery.create).not.toHaveBeenCalled();
        expect(logCreates()[0]).toMatchObject({
            status: 'SKIPPED',
            reason: 'DEDUPE_HIT',
            metadata: { stage: 'retry_noop_already_delivered' },
        });
    });

    it('skips rows without userId or dedupeKey without probing deliveries', async () => {
        prismaMock.alertDispatchLog.findMany.mockResolvedValue([
            failedRow({ id: 'log-no-user', userId: null }),
            failedRow({ id: 'log-no-key', dedupeKey: null }),
            failedRow({ id: 'log-good' }),
        ]);

        const result = await retryFailedDispatches();

        // retried counts fetched rows; only the complete row is acted on.
        expect(result).toEqual({ retried: 3, delivered: 1, alreadyDelivered: 0 });
        expect(prismaMock.alertDelivery.findUnique).toHaveBeenCalledTimes(1);
        expect(prismaMock.alertDelivery.create).toHaveBeenCalledTimes(1);
    });

    it('counts a unique-violation race on retry create as alreadyDelivered, with no log', async () => {
        prismaMock.alertDispatchLog.findMany.mockResolvedValue([failedRow()]);
        prismaMock.alertDelivery.create.mockRejectedValue({ code: 'P2002' });

        const result = await retryFailedDispatches();

        expect(result).toEqual({ retried: 1, delivered: 0, alreadyDelivered: 1 });
        expect(prismaMock.alertDispatchLog.create).not.toHaveBeenCalled();
    });

    it('logs retry_failed with the Error message when retry creation fails', async () => {
        prismaMock.alertDispatchLog.findMany.mockResolvedValue([failedRow()]);
        prismaMock.alertDelivery.create.mockRejectedValue(new Error('db down'));

        const result = await retryFailedDispatches();

        expect(result).toEqual({ retried: 1, delivered: 0, alreadyDelivered: 0 });
        expect(logCreates()[0]).toMatchObject({
            status: 'FAILED',
            reason: 'CHANNEL_ERROR',
            channel: 'APP',
            errorMessage: 'db down',
            metadata: { stage: 'retry_failed' },
        });
    });

    it('stringifies a non-Error retry creation failure', async () => {
        prismaMock.alertDispatchLog.findMany.mockResolvedValue([failedRow()]);
        prismaMock.alertDelivery.create.mockRejectedValue('retry-boom');

        const result = await retryFailedDispatches();

        expect(result).toEqual({ retried: 1, delivered: 0, alreadyDelivered: 0 });
        expect(logCreates()[0]).toMatchObject({ status: 'FAILED', errorMessage: 'retry-boom' });
    });
});