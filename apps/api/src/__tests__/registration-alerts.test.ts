import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Direct-service slice of registrationAlerts.service.ts
 * (runRegistrationAlertsCycle), previously at 0% lines (isolated probe via
 * alerts-cycle.test.ts, which never loads this module: 0/27 lines).
 *
 * Seam: the cycle observed at its module boundaries — Prisma opportunity /
 * user queries and dispatchAlert (mocked; its own slice is covered by
 * alert-dispatch.test.ts). Expected query shapes, dedupe keys, and counts
 * are independent literals.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        opportunity: { findMany: vi.fn() },
        user: { findMany: vi.fn() },
    };
    const dispatchMock = {
        dispatchAlert: vi.fn(),
        getDispatchDateBucket: vi.fn(),
        newCorrelationId: vi.fn(),
    };
    const loggerMock = {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
    };
    const lists = {
        opened: [] as Array<{ id: string }>,
        closing: [] as Array<{ id: string }>,
        campus: [] as Array<{ id: string }>,
        deadline: [] as Array<{ id: string }>,
    };
    return { prismaMock, dispatchMock, loggerMock, lists };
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

vi.mock('../infrastructure/services/alerts/alertDispatch.service', () => ({
    dispatchAlert: h.dispatchMock.dispatchAlert,
    getDispatchDateBucket: h.dispatchMock.getDispatchDateBucket,
    newCorrelationId: h.dispatchMock.newCorrelationId,
}));

import { runRegistrationAlertsCycle } from '../infrastructure/services/alerts/registrationAlerts.service';

const { prismaMock, dispatchMock, loggerMock, lists } = h;

const NOW = new Date('2026-04-10T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const BASE_WHERE = { status: 'PUBLISHED', deletedAt: null, expiredAt: null };
const SELECT_CARD = { id: true, title: true, company: true };

beforeEach(() => {
    vi.clearAllMocks();
    lists.opened = [];
    lists.closing = [];
    lists.campus = [];
    lists.deadline = [];
    dispatchMock.newCorrelationId.mockReturnValue('corr-reg-1');
    dispatchMock.getDispatchDateBucket.mockReturnValue('2026-04-10');
    dispatchMock.dispatchAlert.mockResolvedValue({
        correlationId: 'corr-reg-1',
        delivered: ['APP'],
        skipped: [],
        failed: [],
    });
    prismaMock.user.findMany.mockResolvedValue([{ id: 'user-1' }, { id: 'user-2' }]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    prismaMock.opportunity.findMany.mockImplementation(async (arg: any) => {
        if (arg.where.applicationStartDate) return lists.opened;
        if (arg.where.recruitmentMethod) return lists.campus;
        if (arg.where.OR) return lists.closing;
        return lists.deadline;
    });
});

afterEach(() => {
    vi.useRealTimers();
});

describe('runRegistrationAlertsCycle queries and early exit', () => {
    it('runs all four bounded queries and returns zeros without loading users when every list is empty', async () => {
        const result = await runRegistrationAlertsCycle(NOW);

        expect(result).toEqual({
            registrationOpen: 0,
            registrationClosing: 0,
            campusDrive: 0,
            closingSoonDeadline: 0,
        });
        const calls = prismaMock.opportunity.findMany.mock.calls.map((c) => c[0]);
        expect(calls).toHaveLength(4);
        expect(calls[0]).toEqual({
            where: { ...BASE_WHERE, applicationStartDate: { gte: new Date(NOW.getTime() - DAY), lte: NOW } },
            select: SELECT_CARD,
            orderBy: { applicationStartDate: 'desc' },
            take: 30,
        });
        expect(calls[1]).toEqual({
            where: {
                ...BASE_WHERE,
                OR: [
                    { registrationDeadline: { gt: NOW, lte: new Date(NOW.getTime() + 72 * 3600_000) } },
                    { applicationDeadline: { gt: NOW, lte: new Date(NOW.getTime() + 72 * 3600_000) } },
                ],
            },
            select: SELECT_CARD,
            orderBy: { registrationDeadline: 'asc' },
            take: 30,
        });
        expect(calls[2]).toEqual({
            where: {
                ...BASE_WHERE,
                recruitmentMethod: { in: ['ON_CAMPUS', 'POOL_CAMPUS'] },
                institutions: { some: {} },
            },
            select: SELECT_CARD,
            orderBy: { postedAt: 'desc' },
            take: 30,
        });
        expect(calls[3]).toEqual({
            where: { ...BASE_WHERE, applicationDeadline: { gt: NOW, lte: new Date(NOW.getTime() + 48 * 3600_000) } },
            select: SELECT_CARD,
            orderBy: { applicationDeadline: 'asc' },
            take: 30,
        });
        expect(prismaMock.user.findMany).not.toHaveBeenCalled();
        expect(dispatchMock.dispatchAlert).not.toHaveBeenCalled();
        expect(loggerMock.info).not.toHaveBeenCalled();
    });

    it('loads alertable users (enabled preference or none) capped at 200', async () => {
        lists.opened = [{ id: 'opp-open' }];

        await runRegistrationAlertsCycle(NOW);

        expect(prismaMock.user.findMany).toHaveBeenCalledWith({
            where: {
                role: { in: ['USER', 'ADMIN'] },
                OR: [{ alertPreference: null }, { alertPreference: { is: { enabled: true } } }],
            },
            select: { id: true },
            take: 200,
        });
    });

    it('defaults now to the current time', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(NOW);

        await runRegistrationAlertsCycle();

        expect(dispatchMock.getDispatchDateBucket).toHaveBeenCalledWith(NOW);
    });
});

describe('runRegistrationAlertsCycle fan-out', () => {
    it('dispatches APP alerts per user per opportunity per kind and counts only delivered', async () => {
        lists.opened = [{ id: 'opp-open' }];
        lists.closing = [{ id: 'opp-closing' }];
        lists.campus = [{ id: 'opp-campus' }];
        lists.deadline = [{ id: 'opp-deadline' }];

        const result = await runRegistrationAlertsCycle(NOW);

        expect(result).toEqual({
            registrationOpen: 2,
            registrationClosing: 2,
            campusDrive: 2,
            closingSoonDeadline: 2,
        });
        expect(dispatchMock.dispatchAlert).toHaveBeenCalledTimes(8);
        expect(dispatchMock.dispatchAlert).toHaveBeenCalledWith({
            userId: 'user-1',
            opportunityId: 'opp-open',
            kind: 'REGISTRATION_OPEN',
            dedupeKeyBase: 'user-1:REGISTRATION_OPEN:opp-open:2026-04-10',
            channels: ['APP'],
            metadata: { source: 'registration-cycle' },
            correlationId: 'corr-reg-1',
        });
        expect(dispatchMock.dispatchAlert).toHaveBeenCalledWith(
            expect.objectContaining({
                userId: 'user-2',
                opportunityId: 'opp-deadline',
                kind: 'CLOSING_SOON',
                dedupeKeyBase: 'user-2:CLOSING_SOON:opp-deadline:2026-04-10',
            }),
        );
        expect(loggerMock.info).toHaveBeenCalledWith('[registration-alerts] Cycle completed', {
            registrationOpen: 2,
            registrationClosing: 2,
            campusDrive: 2,
            closingSoonDeadline: 2,
        });
    });

    it('does not count deduped (undelivered) dispatches but still runs later kinds', async () => {
        lists.opened = [{ id: 'opp-open' }];
        lists.closing = [{ id: 'opp-closing' }];
        dispatchMock.dispatchAlert.mockImplementation(async (arg: { kind: string }) =>
            arg.kind === 'REGISTRATION_OPEN'
                ? { correlationId: 'corr-reg-1', delivered: [], skipped: [{ channel: 'APP', reason: 'DEDUPE_HIT' }], failed: [] }
                : { correlationId: 'corr-reg-1', delivered: ['APP'], skipped: [], failed: [] },
        );

        const result = await runRegistrationAlertsCycle(NOW);

        expect(result).toEqual({
            registrationOpen: 0,
            registrationClosing: 2,
            campusDrive: 0,
            closingSoonDeadline: 0,
        });
    });

    it('logs and continues past a dispatch failure for one user', async () => {
        lists.opened = [{ id: 'opp-open' }];
        dispatchMock.dispatchAlert.mockImplementation(async (arg: { userId: string }) => {
            if (arg.userId === 'user-1') throw new Error('dispatch down');
            return { correlationId: 'corr-reg-1', delivered: ['APP'], skipped: [], failed: [] };
        });

        const result = await runRegistrationAlertsCycle(NOW);

        expect(result.registrationOpen).toBe(1);
        expect(loggerMock.warn).toHaveBeenCalledWith('[registration-alerts] Dispatch failed', {
            kind: 'REGISTRATION_OPEN',
            opportunityId: 'opp-open',
            error: 'dispatch down',
        });
    });

    it('stringifies a non-Error dispatch failure into the warn log', async () => {
        lists.opened = [{ id: 'opp-open' }];
        dispatchMock.dispatchAlert.mockRejectedValue('dispatch-boom');

        const result = await runRegistrationAlertsCycle(NOW);

        expect(result.registrationOpen).toBe(0);
        expect(loggerMock.warn).toHaveBeenCalledWith('[registration-alerts] Dispatch failed', {
            kind: 'REGISTRATION_OPEN',
            opportunityId: 'opp-open',
            error: 'dispatch-boom',
        });
        expect(dispatchMock.dispatchAlert).toHaveBeenCalledTimes(2);
    });
});