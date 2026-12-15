import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Direct-service slice of notificationShared.ts
 * (getDispatchDateBucket / logDispatch / resolveNewJobKind /
 * MAX_NEW_JOB_ALERTS_PER_USER_PER_DAY), previously at 33.33% lines
 * (isolated probe via notification-eligibility.test.ts: 4/12 lines; the
 * bucket + kind-resolution paths were never loaded).
 *
 * Seam: the shared helpers observed at the mocked Prisma boundary, with
 * the module reloaded per scenario because MAX_* and the kind cache are
 * module-level state. Expected values are independent literals.
 *
 * Documented semantics pinned here: logDispatch has no try/catch (a
 * logging failure propagates) — intentionally different from
 * alertDispatch.service.ts / alertsShared.ts.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        alertDispatchLog: { create: vi.fn() },
        $queryRaw: vi.fn(),
    };
    const envMock: Record<string, unknown> = {};
    return { prismaMock, envMock };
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
    env: h.envMock,
}));

const { prismaMock, envMock } = h;

const NOW = new Date('2026-04-10T02:30:00.000Z');

async function loadShared(envOverrides: Record<string, unknown> = {}) {
    vi.resetModules();
    Object.assign(envMock, envOverrides);
    return import('../infrastructure/services/alerts/notificationShared');
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.clearAllMocks();
    delete envMock.MAX_NEW_JOB_ALERTS_PER_USER_PER_DAY;
    prismaMock.alertDispatchLog.create.mockResolvedValue({ id: 'log-1' });
    prismaMock.$queryRaw.mockResolvedValue([{ enumlabel: 'NEW_JOB' }, { enumlabel: 'HIGHLIGHT' }]);
});

afterEach(() => {
    vi.useRealTimers();
});

describe('MAX_NEW_JOB_ALERTS_PER_USER_PER_DAY', () => {
    it.each([
        [undefined, 8],
        ['3', 3],
        // Implemented semantics (env values are strings): '0' is truthy so
        // `Number(env || 8)` yields 0 — a cap of 0 daily-caps everyone in
        // eligibility. Whether 0-as-kill-switch is intended is ambiguous
        // from callers, so this pins current behavior rather than fixing it.
        ['0', 0],
    ])('env %s resolves to %s', async (raw, expected) => {
        const mod = await loadShared(
            raw === undefined ? {} : { MAX_NEW_JOB_ALERTS_PER_USER_PER_DAY: raw },
        );
        expect(mod.MAX_NEW_JOB_ALERTS_PER_USER_PER_DAY).toBe(expected);
    });

    it('env "abc" resolves to NaN (no numeric validation in the env schema)', async () => {
        const mod = await loadShared({ MAX_NEW_JOB_ALERTS_PER_USER_PER_DAY: 'abc' });
        expect(mod.MAX_NEW_JOB_ALERTS_PER_USER_PER_DAY).toBeNaN();
    });
});

describe('getDispatchDateBucket', () => {
    it('buckets by Asia/Kolkata calendar day at the IST midnight boundary', async () => {
        const { getDispatchDateBucket } = await loadShared();

        // 18:29 UTC = 23:59 IST same day; 18:30 UTC = 00:00 IST next day.
        expect(getDispatchDateBucket(new Date('2026-04-10T18:29:00.000Z'))).toBe('2026-04-10');
        expect(getDispatchDateBucket(new Date('2026-04-10T18:30:00.000Z'))).toBe('2026-04-11');
        expect(getDispatchDateBucket(new Date('2026-04-10T02:30:00.000Z'))).toBe('2026-04-10');
    });

    it('defaults to today (fake now) when no date is passed', async () => {
        const { getDispatchDateBucket } = await loadShared();

        expect(getDispatchDateBucket()).toBe('2026-04-10');
    });
});

describe('logDispatch', () => {
    it('writes nulls for absent optional fields and undefined metadata', async () => {
        const { logDispatch } = await loadShared();

        await logDispatch({ correlationId: 'corr-1', kind: 'NEW_JOB' as never, status: 'SENT' as never });

        expect(prismaMock.alertDispatchLog.create).toHaveBeenCalledWith({
            data: {
                correlationId: 'corr-1',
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

    it('passes every provided field through verbatim', async () => {
        const { logDispatch } = await loadShared();
        const attemptedAt = new Date('2026-04-10T02:29:00.000Z');

        await logDispatch({
            correlationId: 'corr-1',
            userId: 'user-1',
            opportunityId: 'opp-1',
            kind: 'NEW_JOB' as never,
            channel: 'APP' as never,
            status: 'SENT' as never,
            reason: 'SENT_OK' as never,
            dedupeKey: 'user-1:NEW_JOB:opp-1:2026-04-10:APP',
            errorMessage: 'none',
            metadata: { relevanceScore: 85 },
            attemptedAt,
            deliveredAt: NOW,
        });

        expect(prismaMock.alertDispatchLog.create).toHaveBeenCalledWith({
            data: {
                correlationId: 'corr-1',
                userId: 'user-1',
                opportunityId: 'opp-1',
                kind: 'NEW_JOB',
                channel: 'APP',
                status: 'SENT',
                reason: 'SENT_OK',
                dedupeKey: 'user-1:NEW_JOB:opp-1:2026-04-10:APP',
                errorMessage: 'none',
                metadata: { relevanceScore: 85 },
                attemptedAt,
                deliveredAt: NOW,
            },
        });
    });

    it('propagates a log write failure (never-caught by design)', async () => {
        const { logDispatch } = await loadShared();
        prismaMock.alertDispatchLog.create.mockRejectedValue(new Error('db down'));

        await expect(
            logDispatch({ correlationId: 'corr-1', kind: 'NEW_JOB' as never, status: 'SENT' as never }),
        ).rejects.toThrow('db down');
    });
});

describe('resolveNewJobKind', () => {
    it('resolves NEW_JOB when the DB enum contains it and caches the answer', async () => {
        const { resolveNewJobKind } = await loadShared();

        await expect(resolveNewJobKind()).resolves.toBe('NEW_JOB');
        await expect(resolveNewJobKind()).resolves.toBe('NEW_JOB');
        expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(1);
    });

    it('falls back to HIGHLIGHT when the DB enum lacks NEW_JOB, and caches that too', async () => {
        const { resolveNewJobKind } = await loadShared();
        prismaMock.$queryRaw.mockResolvedValue([{ enumlabel: 'HIGHLIGHT' }, { enumlabel: 'DAILY_DIGEST' }]);

        await expect(resolveNewJobKind()).resolves.toBe('HIGHLIGHT');
        await expect(resolveNewJobKind()).resolves.toBe('HIGHLIGHT');
        expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(1);
    });

    it('returns NEW_JOB for that call when the enum query fails', async () => {
        const { resolveNewJobKind } = await loadShared();
        prismaMock.$queryRaw.mockRejectedValue(new Error('db down'));

        await expect(resolveNewJobKind()).resolves.toBe('NEW_JOB');
    });

    it('Fix: a transient query failure must not poison the cache — the next call re-queries', async () => {
        const { resolveNewJobKind } = await loadShared();
        prismaMock.$queryRaw
            .mockRejectedValueOnce(new Error('transient db blip'))
            .mockResolvedValue([{ enumlabel: 'HIGHLIGHT' }]);

        await expect(resolveNewJobKind()).resolves.toBe('NEW_JOB');
        // Pre-fix this returned the cached fallback without re-querying.
        await expect(resolveNewJobKind()).resolves.toBe('HIGHLIGHT');
        expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(2);
    });
});