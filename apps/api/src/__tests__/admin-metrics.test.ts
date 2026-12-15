import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Direct-service slice of adminMetrics.service.ts (getAdminMetricsV2),
 * previously at 0% lines (no existing suite loads this module; the route
 * suite for GET /metrics-v2 does not exist).
 *
 * Seam: the exported function observed at its module boundaries — Prisma
 * groupBy/count/findMany, the redis cache, and getObservabilityMetrics —
 * with fake timers pinning every window boundary. Expected values are
 * independent literals derived from the code.
 *
 * clearAdminMetricsCache was removed as provably dead in this same run
 * (zero callers/importers repo-wide; see report) and is not pinned here.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        opportunity: {
            groupBy: vi.fn(),
            count: vi.fn(),
            findMany: vi.fn(),
        },
        platformEvent: {
            groupBy: vi.fn(),
        },
        rawOpportunity: {
            count: vi.fn(),
        },
        user: {
            count: vi.fn(),
        },
    };
    const redisMock = {
        get: vi.fn(),
        set: vi.fn(),
        del: vi.fn(),
    };
    const observabilityMock = {
        getObservabilityMetrics: vi.fn(),
    };
    // Mutable per-test query outcomes, read by the arg-distinguishing mocks.
    const vals = {
        statusStats: [] as Array<Record<string, unknown>>,
        linkHealthStats: [] as Array<Record<string, unknown>>,
        funnelRows: [] as Array<Record<string, unknown>>,
        dauRows: [] as Array<Record<string, unknown>>,
        wauRows: [] as Array<Record<string, unknown>>,
        deleted: 0,
        new24h: 0,
        pending: 0,
        live: 0,
        expired: 0,
        newUsers30d: 0,
        recent: [] as Array<Record<string, unknown>>,
    };
    return { prismaMock, redisMock, observabilityMock, vals };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
    prisma: h.prismaMock,
}));

vi.mock('@fresherflow/database', async () => ({
    ...(await import('./helpers/dbEnums')),
    prisma: h.prismaMock,
    redis: h.redisMock,
}));

vi.mock('../middleware/observability', () => ({
    getObservabilityMetrics: h.observabilityMock.getObservabilityMetrics,
}));

import { getAdminMetricsV2 } from '../infrastructure/services/platform/adminMetrics.service';

const { prismaMock, redisMock, observabilityMock, vals } = h;

const NOW = new Date('2026-04-10T02:30:00.000Z');
const HOUR = 60 * 60 * 1000;

function primeHappy() {
    vals.statusStats = [
        { status: 'PUBLISHED', _count: 120 },
        { status: 'DRAFT', _count: 5 },
        { status: 'ARCHIVED', _count: 2 },
    ];
    vals.linkHealthStats = [
        { linkHealth: 'HEALTHY', _count: 90 },
        { linkHealth: 'BROKEN', _count: 10 },
    ];
    vals.funnelRows = [
        { type: 'CLICK_APPLY', _count: { _all: 11 } },
        { type: 'VIEW_JOB', _count: { _all: 22 } },
        { type: 'AUTH_STEP', _count: { _all: 33 } },
        { type: 'SOME_OTHER_EVENT', _count: { _all: 99 } },
    ];
    vals.dauRows = [{ userId: 'u1' }, { userId: 'u2' }];
    vals.wauRows = [{ userId: 'u1' }, { userId: 'u2' }, { userId: 'u3' }];
    vals.deleted = 7;
    vals.new24h = 3;
    vals.pending = 4;
    vals.live = 110;
    vals.expired = 10;
    vals.newUsers30d = 42;
    vals.recent = [
        {
            id: 'opp-1',
            title: 'Backend Intern',
            company: 'Acme',
            category: 'EMPLOYMENT',
            recruitmentMethod: 'REGULAR',
            postedAt: new Date('2026-04-09T00:00:00.000Z'),
        },
        {
            id: 'opp-2',
            title: 'Data Intern',
            company: 'Globex',
            category: 'EMPLOYMENT',
            recruitmentMethod: null,
            postedAt: new Date('2026-04-08T00:00:00.000Z'),
        },
    ];
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.clearAllMocks();
    primeHappy();

    redisMock.get.mockResolvedValue(null);
    redisMock.set.mockResolvedValue('OK');
    observabilityMock.getObservabilityMetrics.mockReturnValue({ totals: { requests: 4242 } });

    prismaMock.opportunity.groupBy.mockImplementation(async (arg: { by: string[] }) =>
        arg.by[0] === 'status' ? vals.statusStats : vals.linkHealthStats,
    );
    prismaMock.platformEvent.groupBy.mockImplementation(async (arg: { by: string[]; where: { createdAt: { gte: Date } } }) => {
        if (arg.by[0] === 'type') return vals.funnelRows;
        // DAU (24h) vs WAU (7d) distinguished by their window start.
        return arg.where.createdAt.gte.getTime() === NOW.getTime() - 24 * HOUR ? vals.dauRows : vals.wauRows;
    });
    prismaMock.opportunity.count.mockImplementation(async (arg: { where: Record<string, unknown> }) => {
        const where = arg.where as {
            postedAt?: unknown;
            deletedAt?: { not?: unknown } | null;
            expiresAt?: { gt?: Date; lte?: Date };
        };
        if (where.postedAt) return vals.new24h;
        if (where.deletedAt && typeof where.deletedAt === 'object') return vals.deleted;
        if (Array.isArray((where as { OR?: unknown }).OR)) return vals.live;
        if (where.expiresAt?.lte) return vals.expired;
        throw new Error(`unexpected opportunity.count where: ${JSON.stringify(where)}`);
    });
    prismaMock.rawOpportunity.count.mockResolvedValue(vals.pending);
    prismaMock.user.count.mockResolvedValue(vals.newUsers30d);
    prismaMock.opportunity.findMany.mockResolvedValue(vals.recent);
});

afterEach(() => {
    vi.useRealTimers();
});

describe('getAdminMetricsV2 cache behaviour', () => {
    it('returns the cached payload without touching Prisma on a cache hit', async () => {
        const cached = { window: '7d', listings: { live: 999 } };
        redisMock.get.mockResolvedValue(JSON.stringify(cached));

        const result = await getAdminMetricsV2('7d');

        expect(result).toEqual(cached);
        expect(redisMock.get).toHaveBeenCalledWith('admin:metrics:v3:7d');
        expect(prismaMock.opportunity.groupBy).not.toHaveBeenCalled();
        expect(redisMock.set).not.toHaveBeenCalled();
    });

    it('recomputes when the cache read throws', async () => {
        redisMock.get.mockRejectedValue(new Error('redis down'));

        const result = await getAdminMetricsV2('30d');

        expect(result.window).toBe('30d');
        expect(result.listings.live).toBe(110);
        expect(redisMock.set).toHaveBeenCalledTimes(1);
    });

    it('recomputes when the cached payload is corrupt JSON', async () => {
        redisMock.get.mockResolvedValue('not-json{');

        const result = await getAdminMetricsV2('24h');

        expect(result.window).toBe('24h');
        expect(result.listings.published).toBe(120);
    });

    it('still returns the response when the cache write fails', async () => {
        redisMock.set.mockRejectedValue(new Error('redis read-only'));

        const result = await getAdminMetricsV2('30d');

        expect(result.listings.live).toBe(110);
        expect(redisMock.set).toHaveBeenCalledWith(
            'admin:metrics:v3:30d',
            expect.any(String),
            'EX',
            300,
        );
    });
});

describe('getAdminMetricsV2 aggregation', () => {
    it('derives every section from the twelve queries and caches the exact response', async () => {
        const result = await getAdminMetricsV2('30d');

        expect(result).toEqual({
            window: '30d',
            generatedAt: NOW.toISOString(),
            listings: {
                live: 110,
                published: 120,
                drafts: 5,
                expired: 10,
                deleted: 7,
                new24h: 3,
                pendingSubmissions: 4,
            },
            linkHealth: { healthy: 90, broken: 10, percentage: 90 },
            funnel: { applyClick: 11, detailView: 22, authSuccess: 33 },
            traffic: { dau: 2, wau: 3, newUsers30d: 42, requests: 4242 },
            recentListings: [
                {
                    id: 'opp-1',
                    title: 'Backend Intern',
                    company: 'Acme',
                    category: 'EMPLOYMENT',
                    recruitmentMethod: 'REGULAR',
                    postedAt: '2026-04-09T00:00:00.000Z',
                },
                {
                    id: 'opp-2',
                    title: 'Data Intern',
                    company: 'Globex',
                    category: 'EMPLOYMENT',
                    recruitmentMethod: null,
                    postedAt: '2026-04-08T00:00:00.000Z',
                },
            ],
        });

        // Query shapes: status/linkHealth/funnel groupBys, pending, live/expired, recent.
        expect(prismaMock.opportunity.groupBy).toHaveBeenCalledWith({
            by: ['status'],
            _count: true,
            where: { deletedAt: null },
        });
        expect(prismaMock.opportunity.groupBy).toHaveBeenCalledWith({
            by: ['linkHealth'],
            _count: true,
            where: { status: 'PUBLISHED', deletedAt: null },
        });
        expect(prismaMock.rawOpportunity.count).toHaveBeenCalledWith({
            where: { status: 'FETCHED', reasonFlags: { has: 'CROWDSOURCED' } },
        });
        expect(prismaMock.opportunity.count).toHaveBeenCalledWith({
            where: { status: 'PUBLISHED', deletedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: NOW } }] },
        });
        expect(prismaMock.opportunity.count).toHaveBeenCalledWith({
            where: { status: 'PUBLISHED', deletedAt: null, expiresAt: { lte: NOW } },
        });
        expect(prismaMock.opportunity.findMany).toHaveBeenCalledWith({
            where: { status: 'PUBLISHED', deletedAt: null },
            orderBy: { postedAt: 'desc' },
            take: 5,
            select: {
                id: true,
                title: true,
                company: true,
                category: true,
                recruitmentMethod: true,
                postedAt: true,
            },
        });

        const setArg = redisMock.set.mock.calls[0];
        expect(setArg[0]).toBe('admin:metrics:v3:30d');
        expect(JSON.parse(setArg[1] as string)).toEqual(result);
        expect(setArg[2]).toBe('EX');
        expect(setArg[3]).toBe(300);
    });

    it.each([
        ['24h', 24],
        ['7d', 24 * 7],
        ['14d', 24 * 14],
        ['30d', 24 * 30],
    ])('bounds the funnel window at %s and keys the cache by it', async (window, hours) => {
        await getAdminMetricsV2(window as never);

        const funnelArg = prismaMock.platformEvent.groupBy.mock.calls
            .map((c) => c[0])
            .find((a: { by: string[] }) => a.by[0] === 'type');
        expect(funnelArg.where).toEqual({ createdAt: { gte: new Date(NOW.getTime() - hours * HOUR) } });
        expect(redisMock.set.mock.calls[0][0]).toBe(`admin:metrics:v3:${window}`);
    });

    it('always bounds DAU at 24h, WAU at 7d, and newUsers at 30d regardless of the selected window', async () => {
        await getAdminMetricsV2('24h');

        const userGroupArgs = prismaMock.platformEvent.groupBy.mock.calls
            .map((c) => c[0])
            .filter((a: { by: string[] }) => a.by[0] === 'userId');
        expect(userGroupArgs[0].where).toEqual({
            userId: { not: null },
            createdAt: { gte: new Date(NOW.getTime() - 24 * HOUR) },
        });
        expect(userGroupArgs[1].where).toEqual({
            userId: { not: null },
            createdAt: { gte: new Date(NOW.getTime() - 7 * 24 * HOUR) },
        });
        expect(prismaMock.user.count).toHaveBeenCalledWith({
            where: { createdAt: { gte: new Date(NOW.getTime() - 30 * 24 * HOUR) } },
        });
    });
});

describe('getAdminMetricsV2 empty and partial data', () => {
    it('zeroes every section on an empty database (percentage 0, not NaN)', async () => {
        vals.statusStats = [];
        vals.linkHealthStats = [];
        vals.funnelRows = [];
        vals.dauRows = [];
        vals.wauRows = [];
        vals.deleted = 0;
        vals.new24h = 0;
        vals.pending = 0;
        vals.live = 0;
        vals.expired = 0;
        vals.newUsers30d = 0;
        vals.recent = [];
        // mockResolvedValue captured the primed arrays by reference where used;
        // re-prime promise-based mocks explicitly:
        prismaMock.rawOpportunity.count.mockResolvedValue(0);
        prismaMock.user.count.mockResolvedValue(0);
        prismaMock.opportunity.findMany.mockResolvedValue([]);

        const result = await getAdminMetricsV2('30d');

        expect(result).toEqual({
            window: '30d',
            generatedAt: NOW.toISOString(),
            listings: { live: 0, published: 0, drafts: 0, expired: 0, deleted: 0, new24h: 0, pendingSubmissions: 0 },
            linkHealth: { healthy: 0, broken: 0, percentage: 0 },
            funnel: { applyClick: 0, detailView: 0, authSuccess: 0 },
            traffic: { dau: 0, wau: 0, newUsers30d: 0, requests: 4242 },
            recentListings: [],
        });
    });

    it('defaults missing PUBLISHED/DRAFT statuses to 0', async () => {
        vals.statusStats = [{ status: 'ARCHIVED', _count: 9 }];

        const result = await getAdminMetricsV2('30d');

        expect(result.listings.published).toBe(0);
        expect(result.listings.drafts).toBe(0);
    });

    it('rounds the link-health percentage (1 healthy of 3 checked = 33)', async () => {
        vals.linkHealthStats = [
            { linkHealth: 'HEALTHY', _count: 1 },
            { linkHealth: 'BROKEN', _count: 2 },
        ];

        const result = await getAdminMetricsV2('30d');

        expect(result.linkHealth).toEqual({ healthy: 1, broken: 2, percentage: 33 });
    });

    it('reports 100 when every checked listing is healthy', async () => {
        vals.linkHealthStats = [{ linkHealth: 'HEALTHY', _count: 4 }];

        const result = await getAdminMetricsV2('30d');

        expect(result.linkHealth).toEqual({ healthy: 4, broken: 0, percentage: 100 });
    });
});

describe('getAdminMetricsV2 error propagation', () => {
    it('propagates a Prisma failure instead of serving partial metrics', async () => {
        prismaMock.opportunity.groupBy.mockRejectedValue(new Error('db down'));

        await expect(getAdminMetricsV2('30d')).rejects.toThrow('db down');
        expect(redisMock.set).not.toHaveBeenCalled();
    });
});