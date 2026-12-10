import { beforeEach, describe, expect, it, vi } from 'vitest';

// Unit tests for ingestion source health (src/application/ingestion/metrics.ts).
// Health is derived, never stored: getSourceMetrics joins the source rows with
// the recent-run counters and the most-recent-runs list, then computeHealth
// maps (enabled, lastRunAt, runFrequencyMinutes, latest status, consecutive
// failures) onto healthy / degraded / failing / never_run / disabled.
// Only the Prisma boundary is mocked; expected health values below are the
// literals from that documented mapping, worked out by hand per fixture.

const prismaMock = vi.hoisted(() => ({
    ingestionSource: { findMany: vi.fn() },
    ingestionRun: { findMany: vi.fn() },
    rawOpportunity: { count: vi.fn() },
}));

vi.mock('../infrastructure/database/prisma', () => ({
    default: prismaMock,
    prisma: prismaMock,
}));

import { getIngestionOverview, getSourceMetrics } from '../application/ingestion/metrics';

const MINUTE = 60_000;
const DAY_MS = 86_400_000;

function minutesAgo(minutes: number): Date {
    return new Date(Date.now() - minutes * MINUTE);
}

type SourceRow = {
    id: string;
    name: string;
    enabled: boolean;
    sourceType: string;
    runFrequencyMinutes: number;
    lastRunAt: Date | null;
    lastSuccessAt: Date | null;
};

function makeSource(overrides: Partial<SourceRow> = {}): SourceRow {
    return {
        id: 'src-1',
        name: 'Acme Greenhouse',
        enabled: true,
        sourceType: 'GREENHOUSE',
        runFrequencyMinutes: 60,
        lastRunAt: minutesAgo(10),
        lastSuccessAt: minutesAgo(10),
        ...overrides,
    };
}

type RecentRun = {
    sourceId: string;
    status: string;
    fetchedCount: number;
    draftCreatedCount: number;
    errorCount: number;
};

function makeRecentRun(overrides: Partial<RecentRun> = {}): RecentRun {
    return {
        sourceId: 'src-1',
        status: 'SUCCESS',
        fetchedCount: 10,
        draftCreatedCount: 2,
        errorCount: 0,
        ...overrides,
    };
}

function makeLatestRun(sourceId: string, status: string, startedAt: Date = minutesAgo(10)) {
    return { sourceId, status, startedAt };
}

type StubOptions = {
    sources?: SourceRow[];
    recentRuns?: RecentRun[];
    latestRuns?: ReturnType<typeof makeLatestRun>[];
    rejected?: number;
    deduped?: number;
};

function stubPrisma(opts: StubOptions = {}) {
    const { sources = [], recentRuns = [], latestRuns = [], rejected = 0, deduped = 0 } = opts;
    prismaMock.ingestionSource.findMany.mockResolvedValue(sources);
    // getSourceMetrics issues two ingestionRun.findMany calls: the first is
    // the recent window (has a where clause), the second the latest-runs list.
    prismaMock.ingestionRun.findMany.mockImplementation(async (args: { where?: unknown }) =>
        args?.where ? recentRuns : latestRuns,
    );
    prismaMock.rawOpportunity.count.mockImplementation(
        async (args: { where: { status: string } }) =>
            args.where.status === 'REJECTED' ? rejected : deduped,
    );
}

beforeEach(() => {
    vi.clearAllMocks();
    stubPrisma();
});

describe('getSourceMetrics health derivation', () => {
    it('reports healthy when the latest run succeeded inside the stale window', async () => {
        stubPrisma({
            sources: [makeSource()],
            latestRuns: [makeLatestRun('src-1', 'SUCCESS')],
        });

        const [metric] = await getSourceMetrics({ since: minutesAgo(24 * 60) });

        expect(metric.health).toBe('healthy');
        expect(metric.consecutiveFailures).toBe(0);
    });

    it('reports degraded when the latest run is PARTIAL', async () => {
        stubPrisma({
            sources: [makeSource()],
            latestRuns: [makeLatestRun('src-1', 'PARTIAL')],
        });

        const [metric] = await getSourceMetrics();

        expect(metric.health).toBe('degraded');
        expect(metric.consecutiveFailures).toBe(0);
    });

    it('reports degraded (not failing) after one or two consecutive FAILED runs', async () => {
        stubPrisma({
            sources: [makeSource({ id: 'src-1' }), makeSource({ id: 'src-2', name: 'Two failures' })],
            latestRuns: [
                makeLatestRun('src-1', 'FAILED'),
                makeLatestRun('src-1', 'SUCCESS', minutesAgo(70)),
                makeLatestRun('src-2', 'FAILED'),
                makeLatestRun('src-2', 'FAILED', minutesAgo(70)),
            ],
        });

        const [one, two] = await getSourceMetrics();

        expect(one.health).toBe('degraded');
        expect(one.consecutiveFailures).toBe(1);
        expect(two.health).toBe('degraded');
        expect(two.consecutiveFailures).toBe(2);
    });

    it('reports failing at exactly three consecutive FAILED runs', async () => {
        stubPrisma({
            sources: [makeSource()],
            latestRuns: [
                makeLatestRun('src-1', 'FAILED'),
                makeLatestRun('src-1', 'FAILED', minutesAgo(70)),
                makeLatestRun('src-1', 'FAILED', minutesAgo(130)),
                makeLatestRun('src-1', 'SUCCESS', minutesAgo(190)),
            ],
        });

        const [metric] = await getSourceMetrics();

        expect(metric.health).toBe('failing');
        expect(metric.consecutiveFailures).toBe(3);
    });

    it('reports failing in preference to degraded when a failing source is also stale', async () => {
        stubPrisma({
            sources: [makeSource({ lastRunAt: minutesAgo(600) })],
            latestRuns: [
                makeLatestRun('src-1', 'FAILED', minutesAgo(600)),
                makeLatestRun('src-1', 'FAILED', minutesAgo(660)),
                makeLatestRun('src-1', 'FAILED', minutesAgo(720)),
            ],
        });

        const [metric] = await getSourceMetrics();

        expect(metric.health).toBe('failing');
    });

    it('reports degraded when the last run is older than three frequency cycles', async () => {
        stubPrisma({
            sources: [makeSource({ lastRunAt: minutesAgo(181) })],
            latestRuns: [makeLatestRun('src-1', 'SUCCESS', minutesAgo(181))],
        });

        const [metric] = await getSourceMetrics();

        expect(metric.health).toBe('degraded');
    });

    it('still reports healthy just inside the three-cycle stale window', async () => {
        stubPrisma({
            sources: [makeSource({ lastRunAt: minutesAgo(179) })],
            latestRuns: [makeLatestRun('src-1', 'SUCCESS', minutesAgo(179))],
        });

        const [metric] = await getSourceMetrics();

        expect(metric.health).toBe('healthy');
    });

    it('reports disabled for a disabled source even with a failing, stale history', async () => {
        stubPrisma({
            sources: [makeSource({ enabled: false, lastRunAt: minutesAgo(600) })],
            latestRuns: [
                makeLatestRun('src-1', 'FAILED', minutesAgo(600)),
                makeLatestRun('src-1', 'FAILED', minutesAgo(660)),
                makeLatestRun('src-1', 'FAILED', minutesAgo(720)),
                makeLatestRun('src-1', 'FAILED', minutesAgo(780)),
            ],
        });

        const [metric] = await getSourceMetrics();

        expect(metric.health).toBe('disabled');
        expect(metric.consecutiveFailures).toBe(4);
        expect(metric.enabled).toBe(false);
    });

    it('reports never_run when there are no latest runs, even if lastRunAt is set', async () => {
        stubPrisma({ sources: [makeSource()], latestRuns: [] });

        const [metric] = await getSourceMetrics();

        expect(metric.health).toBe('never_run');
        expect(metric.consecutiveFailures).toBe(0);
    });

    it('reports never_run when lastRunAt is null, even if a latest run exists', async () => {
        stubPrisma({
            sources: [makeSource({ lastRunAt: null, lastSuccessAt: null })],
            latestRuns: [makeLatestRun('src-1', 'SUCCESS')],
        });

        const [metric] = await getSourceMetrics();

        expect(metric.health).toBe('never_run');
    });

    it('treats a latest RUNNING run as healthy (only FAILED/PARTIAL degrade)', async () => {
        stubPrisma({
            sources: [makeSource()],
            latestRuns: [makeLatestRun('src-1', 'RUNNING')],
        });

        const [metric] = await getSourceMetrics();

        expect(metric.health).toBe('healthy');
    });
});

describe('getSourceMetrics counters', () => {
    it('sums drafts and errors over the recent window per source and ignores other sources', async () => {
        stubPrisma({
            sources: [makeSource({ id: 'src-1' }), makeSource({ id: 'src-2', name: 'Quiet' })],
            recentRuns: [
                makeRecentRun({ sourceId: 'src-1', draftCreatedCount: 3, errorCount: 1 }),
                makeRecentRun({ sourceId: 'src-1', draftCreatedCount: 4, errorCount: 2 }),
                makeRecentRun({ sourceId: 'ghost', draftCreatedCount: 100, errorCount: 100 }),
            ],
            latestRuns: [makeLatestRun('src-1', 'SUCCESS'), makeLatestRun('src-2', 'SUCCESS')],
        });

        const [first, second] = await getSourceMetrics();

        expect(first.runsLast24h).toBe(2);
        expect(first.draftsLast24h).toBe(7);
        expect(first.errorsLast24h).toBe(3);
        expect(second.runsLast24h).toBe(0);
        expect(second.draftsLast24h).toBe(0);
        expect(second.errorsLast24h).toBe(0);
    });

    it('stops the consecutive-failure count at the first non-FAILED run', async () => {
        stubPrisma({
            sources: [makeSource()],
            latestRuns: [
                makeLatestRun('src-1', 'FAILED'),
                makeLatestRun('src-1', 'FAILED', minutesAgo(70)),
                makeLatestRun('src-1', 'SUCCESS', minutesAgo(130)),
                makeLatestRun('src-1', 'FAILED', minutesAgo(190)),
            ],
        });

        const [metric] = await getSourceMetrics();

        expect(metric.consecutiveFailures).toBe(2);
        expect(metric.health).toBe('degraded');
    });

    it('passes source identity fields and timestamps through unchanged', async () => {
        const lastRunAt = minutesAgo(5);
        const lastSuccessAt = minutesAgo(5);
        stubPrisma({
            sources: [
                makeSource({ id: 'src-9', name: 'Lever Board', sourceType: 'LEVER', lastRunAt, lastSuccessAt }),
            ],
            latestRuns: [makeLatestRun('src-9', 'SUCCESS')],
        });

        const [metric] = await getSourceMetrics();

        expect(metric.sourceId).toBe('src-9');
        expect(metric.name).toBe('Lever Board');
        expect(metric.sourceType).toBe('LEVER');
        expect(metric.lastRunAt).toEqual(lastRunAt);
        expect(metric.lastSuccessAt).toEqual(lastSuccessAt);
    });

    it('returns an empty list when there are no sources', async () => {
        stubPrisma({ sources: [] });

        await expect(getSourceMetrics()).resolves.toEqual([]);
    });

    it('propagates a Prisma failure instead of swallowing it', async () => {
        prismaMock.ingestionSource.findMany.mockRejectedValue(new Error('db down'));

        await expect(getSourceMetrics()).rejects.toThrow('db down');
    });
});

describe('getSourceMetrics queries', () => {
    it('passes a custom since window to the recent-runs query and caps latest runs at 500', async () => {
        const since = new Date('2026-01-01T00:00:00.000Z');
        stubPrisma({ sources: [] });

        await getSourceMetrics({ since });

        const [recentCall, latestCall] = prismaMock.ingestionRun.findMany.mock.calls;
        expect(recentCall[0].where.startedAt.gte).toEqual(since);
        expect(latestCall[0]).toMatchObject({ orderBy: { startedAt: 'desc' }, take: 500 });
        expect(prismaMock.ingestionSource.findMany).toHaveBeenCalledWith({
            orderBy: { name: 'asc' },
        });
    });

    it('defaults the recent window to the last 24 hours', async () => {
        stubPrisma({ sources: [] });
        const before = Date.now();

        await getSourceMetrics();

        const after = Date.now();
        const gte: Date = prismaMock.ingestionRun.findMany.mock.calls[0][0].where.startedAt.gte;
        expect(gte.getTime()).toBeGreaterThanOrEqual(before - DAY_MS);
        expect(gte.getTime()).toBeLessThanOrEqual(after - DAY_MS);
    });
});

describe('getIngestionOverview', () => {
    it('totals healthy/failing/enabled/drafts across mixed-health sources', async () => {
        stubPrisma({
            sources: [
                makeSource({ id: 'src-ok', name: 'OK' }),
                makeSource({ id: 'src-bad', name: 'Bad' }),
                makeSource({ id: 'src-off', name: 'Off', enabled: false }),
            ],
            recentRuns: [
                makeRecentRun({ sourceId: 'src-ok', draftCreatedCount: 5 }),
                makeRecentRun({ sourceId: 'src-bad', draftCreatedCount: 2 }),
                makeRecentRun({ sourceId: 'src-off', draftCreatedCount: 1 }),
            ],
            latestRuns: [
                makeLatestRun('src-ok', 'SUCCESS'),
                makeLatestRun('src-bad', 'FAILED'),
                makeLatestRun('src-bad', 'FAILED', minutesAgo(70)),
                makeLatestRun('src-bad', 'FAILED', minutesAgo(130)),
                makeLatestRun('src-off', 'SUCCESS'),
            ],
            rejected: 7,
            deduped: 3,
        });

        const overview = await getIngestionOverview();

        expect(overview.sources.map((s) => s.health)).toEqual(['healthy', 'failing', 'disabled']);
        expect(overview.totals).toEqual({
            sourceCount: 3,
            enabledCount: 2,
            healthyCount: 1,
            failingCount: 1,
            draftsLast24h: 8,
            rejectedLast24h: 7,
            dedupedLast24h: 3,
        });
    });

    it('counts rejected and deduped raw rows in the last 24 hours', async () => {
        stubPrisma({ rejected: 11, deduped: 4 });
        const before = Date.now();

        const overview = await getIngestionOverview();

        const after = Date.now();
        const statuses = prismaMock.rawOpportunity.count.mock.calls.map(
            (call: [{ where: { status: string } }]) => call[0].where.status,
        );
        expect(statuses).toEqual(['REJECTED', 'DEDUPED']);
        for (const call of prismaMock.rawOpportunity.count.mock.calls) {
            const gte: Date = call[0].where.createdAt.gte;
            expect(gte.getTime()).toBeGreaterThanOrEqual(before - DAY_MS);
            expect(gte.getTime()).toBeLessThanOrEqual(after - DAY_MS);
        }
        expect(overview.totals.rejectedLast24h).toBe(11);
        expect(overview.totals.dedupedLast24h).toBe(4);
    });

    it('reports zero totals with no sources, while still surfacing raw-row counts', async () => {
        stubPrisma({ sources: [], rejected: 4, deduped: 2 });

        const overview = await getIngestionOverview();

        expect(overview.sources).toEqual([]);
        expect(overview.totals).toEqual({
            sourceCount: 0,
            enabledCount: 0,
            healthyCount: 0,
            failingCount: 0,
            draftsLast24h: 0,
            rejectedLast24h: 4,
            dedupedLast24h: 2,
        });
    });
});
