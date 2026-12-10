import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IngestionSourceType, OpportunityCategory } from '@fresherflow/database';
import { logger } from '@fresherflow/utils';

// Unit tests for ingestion scheduling (src/application/ingestion/scheduling.ts).
// Seam under test: runDueSources(options) only. The documented contract is
// per-source isolation — one broken source becomes a FAILED entry (summary:
// null, error: <message>) and the batch continues — plus verbatim forwarding
// of the due-list timestamp and run caps. Only the two collaborators are
// mocked: listDueSources (sources.ts) decides WHAT is due, runIngestion
// (runPipeline.ts) runs ONE source; this module owns the mapping between
// them, the isolation, and the result shape. Expected values below are
// literals worked out from that contract, not recomputed from the code.

const mocks = vi.hoisted(() => ({
    listDueSources: vi.fn(),
    runIngestion: vi.fn(),
}));

vi.mock('../application/ingestion/sources', () => ({
    listDueSources: mocks.listDueSources,
}));

vi.mock('../application/ingestion/runPipeline', () => ({
    runIngestion: mocks.runIngestion,
}));

import { runDueSources } from '../application/ingestion/scheduling';
import type { RunSummary } from '../application/ingestion/types';

/** One row of the Prisma select in listDueSources, extra fields included. */
interface DueSourceFixture {
    id: string;
    name: string;
    sourceType: IngestionSourceType;
    endpoint: string;
    defaultCategory: OpportunityCategory;
    runFrequencyMinutes: number;
    lastRunAt: Date | null;
}

function makeDueSource(overrides: Partial<DueSourceFixture> = {}): DueSourceFixture {
    return {
        id: 'src-1',
        name: 'Acme Board',
        sourceType: IngestionSourceType.GREENHOUSE,
        endpoint: 'https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true',
        defaultCategory: OpportunityCategory.EMPLOYMENT,
        runFrequencyMinutes: 60,
        lastRunAt: new Date('2026-12-09T05:00:00.000Z'),
        ...overrides,
    };
}

function makeSummary(overrides: Partial<RunSummary> = {}): RunSummary {
    return {
        runId: 'run-1',
        status: 'SUCCESS',
        fetchedCount: 12,
        draftCreatedCount: 3,
        dedupedCount: 2,
        rejectedCount: 1,
        errorCount: 0,
        errorSummary: null,
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    mocks.listDueSources.mockResolvedValue([]);
    mocks.runIngestion.mockResolvedValue(makeSummary());
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('runDueSources due-list lookup', () => {
    it('returns an empty result and runs nothing when no source is due', async () => {
        mocks.listDueSources.mockResolvedValue([]);

        await expect(runDueSources()).resolves.toEqual([]);

        expect(mocks.runIngestion).not.toHaveBeenCalled();
    });

    it('passes an explicit now to listDueSources verbatim', async () => {
        const now = new Date('2026-12-09T06:30:00.000Z');

        await runDueSources({ now });

        expect(mocks.listDueSources).toHaveBeenCalledTimes(1);
        expect(mocks.listDueSources).toHaveBeenCalledWith(now);
    });

    it('defaults now to the current time when omitted', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-09T06:00:00.000Z'));
        try {
            await runDueSources();

            expect(mocks.listDueSources).toHaveBeenCalledWith(new Date('2026-12-09T06:00:00.000Z'));
        } finally {
            vi.useRealTimers();
        }
    });

    it('propagates a listDueSources failure and runs nothing', async () => {
        mocks.listDueSources.mockRejectedValue(new Error('database unreachable'));

        await expect(runDueSources()).rejects.toThrow('database unreachable');

        expect(mocks.runIngestion).not.toHaveBeenCalled();
        expect(logger.error).not.toHaveBeenCalled();
    });
});

describe('runDueSources per-source run', () => {
    it('maps each due source to a RunSource, dropping scheduling-only fields', async () => {
        mocks.listDueSources.mockResolvedValue([
            makeDueSource({
                id: 'src-9',
                name: 'Globex Lever',
                sourceType: IngestionSourceType.LEVER,
                endpoint: 'https://api.lever.co/v0/postings/globex?mode=json',
                defaultCategory: OpportunityCategory.INTERNSHIP,
                runFrequencyMinutes: 15,
                lastRunAt: new Date('2026-12-09T05:45:00.000Z'),
            }),
        ]);

        await runDueSources({ maxItems: 250, timeoutMs: 9_000 });

        expect(mocks.runIngestion).toHaveBeenCalledTimes(1);
        expect(mocks.runIngestion).toHaveBeenCalledWith(
            {
                id: 'src-9',
                name: 'Globex Lever',
                sourceType: IngestionSourceType.LEVER,
                endpoint: 'https://api.lever.co/v0/postings/globex?mode=json',
                defaultCategory: OpportunityCategory.INTERNSHIP,
            },
            { maxItems: 250, timeoutMs: 9_000 },
        );
    });

    it('forwards undefined caps when the options omit them', async () => {
        mocks.listDueSources.mockResolvedValue([makeDueSource()]);

        await runDueSources({ now: new Date('2026-12-09T06:00:00.000Z') });

        // Strict equality pins the exact second argument runPipeline receives:
        // both caps present but undefined, so its own defaults (2000 / 20000) apply.
        expect(mocks.runIngestion.mock.calls[0][1]).toStrictEqual({
            maxItems: undefined,
            timeoutMs: undefined,
        });
    });

    it('reports a successful run with its summary and a null error', async () => {
        const summary = makeSummary({ runId: 'run-77', status: 'PARTIAL', fetchedCount: 40 });
        mocks.listDueSources.mockResolvedValue([makeDueSource({ id: 'src-2', name: 'Initech Jobs' })]);
        mocks.runIngestion.mockResolvedValue(summary);

        const results = await runDueSources();

        expect(results).toEqual([
            { sourceId: 'src-2', sourceName: 'Initech Jobs', summary, error: null },
        ]);
        expect(logger.error).not.toHaveBeenCalled();
    });

    it('keeps one result per due source, in due-list order', async () => {
        mocks.listDueSources.mockResolvedValue([
            makeDueSource({ id: 'src-a', name: 'Alpha' }),
            makeDueSource({ id: 'src-b', name: 'Beta' }),
            makeDueSource({ id: 'src-c', name: 'Gamma' }),
        ]);
        mocks.runIngestion
            .mockResolvedValueOnce(makeSummary({ runId: 'run-a' }))
            .mockResolvedValueOnce(makeSummary({ runId: 'run-b' }))
            .mockResolvedValueOnce(makeSummary({ runId: 'run-c' }));

        const results = await runDueSources();

        expect(results.map((r) => r.sourceId)).toEqual(['src-a', 'src-b', 'src-c']);
        expect(results.map((r) => r.summary?.runId)).toEqual(['run-a', 'run-b', 'run-c']);
    });

    it('runs sources sequentially, not concurrently', async () => {
        mocks.listDueSources.mockResolvedValue([
            makeDueSource({ id: 'src-1', name: 'First' }),
            makeDueSource({ id: 'src-2', name: 'Second' }),
        ]);
        let resolveFirst: (summary: RunSummary) => void = () => undefined;
        mocks.runIngestion
            .mockImplementationOnce(
                () =>
                    new Promise<RunSummary>((resolve) => {
                        resolveFirst = resolve;
                    }),
            )
            .mockResolvedValueOnce(makeSummary({ runId: 'run-2' }));

        const pending = runDueSources();
        await vi.waitFor(() => expect(mocks.runIngestion).toHaveBeenCalledTimes(1));
        // Even after microtasks drain, source 2 must not have started.
        await Promise.resolve();
        expect(mocks.runIngestion).toHaveBeenCalledTimes(1);

        resolveFirst(makeSummary({ runId: 'run-1' }));
        const results = await pending;

        expect(mocks.runIngestion).toHaveBeenCalledTimes(2);
        expect(results.map((r) => r.summary?.runId)).toEqual(['run-1', 'run-2']);
    });
});

describe('runDueSources per-source failure isolation', () => {
    it('turns a throwing source into a failed entry and continues the batch', async () => {
        mocks.listDueSources.mockResolvedValue([
            makeDueSource({ id: 'src-ok-1', name: 'Healthy One' }),
            makeDueSource({ id: 'src-bad', name: 'Broken Board' }),
            makeDueSource({ id: 'src-ok-2', name: 'Healthy Two' }),
        ]);
        mocks.runIngestion
            .mockResolvedValueOnce(makeSummary({ runId: 'run-ok-1' }))
            .mockRejectedValueOnce(new Error('connector exploded: HTTP 503'))
            .mockResolvedValueOnce(makeSummary({ runId: 'run-ok-2' }));

        const results = await runDueSources();

        expect(mocks.runIngestion).toHaveBeenCalledTimes(3);
        expect(results).toEqual([
            {
                sourceId: 'src-ok-1',
                sourceName: 'Healthy One',
                summary: makeSummary({ runId: 'run-ok-1' }),
                error: null,
            },
            {
                sourceId: 'src-bad',
                sourceName: 'Broken Board',
                summary: null,
                error: 'connector exploded: HTTP 503',
            },
            {
                sourceId: 'src-ok-2',
                sourceName: 'Healthy Two',
                summary: makeSummary({ runId: 'run-ok-2' }),
                error: null,
            },
        ]);
    });

    it('logs each failed source once, by id only', async () => {
        mocks.listDueSources.mockResolvedValue([
            makeDueSource({ id: 'src-fail-1', name: 'Fail One' }),
            makeDueSource({ id: 'src-ok', name: 'Fine' }),
            makeDueSource({ id: 'src-fail-2', name: 'Fail Two' }),
        ]);
        mocks.runIngestion
            .mockRejectedValueOnce(new Error('first boom'))
            .mockResolvedValueOnce(makeSummary())
            .mockRejectedValueOnce(new Error('second boom'));

        await runDueSources();

        expect(logger.error).toHaveBeenCalledTimes(2);
        expect(logger.error).toHaveBeenNthCalledWith(1, 'Scheduled ingestion source failed', {
            sourceId: 'src-fail-1',
        });
        expect(logger.error).toHaveBeenNthCalledWith(2, 'Scheduled ingestion source failed', {
            sourceId: 'src-fail-2',
        });
    });

    it('stringifies non-Error throws instead of reading a missing message', async () => {
        mocks.listDueSources.mockResolvedValue([
            makeDueSource({ id: 'src-str', name: 'String Thrower' }),
            makeDueSource({ id: 'src-num', name: 'Number Thrower' }),
        ]);
        mocks.runIngestion
            .mockRejectedValueOnce('plain string failure')
            .mockRejectedValueOnce(42);

        const results = await runDueSources();

        expect(results[0]).toEqual({
            sourceId: 'src-str',
            sourceName: 'String Thrower',
            summary: null,
            error: 'plain string failure',
        });
        expect(results[1].error).toBe('42');
    });

    it('preserves an empty Error message as an empty error, not null', async () => {
        mocks.listDueSources.mockResolvedValue([makeDueSource()]);
        mocks.runIngestion.mockRejectedValueOnce(new Error(''));

        const results = await runDueSources();

        expect(results).toEqual([
            { sourceId: 'src-1', sourceName: 'Acme Board', summary: null, error: '' },
        ]);
    });

    it('truncates failure messages at 500 characters, preserving exactly 500', async () => {
        mocks.listDueSources.mockResolvedValue([
            makeDueSource({ id: 'src-exact', name: 'Exact' }),
            makeDueSource({ id: 'src-over', name: 'Over' }),
        ]);
        mocks.runIngestion
            .mockRejectedValueOnce(new Error('a'.repeat(500)))
            .mockRejectedValueOnce(new Error('b'.repeat(600)));

        const results = await runDueSources();

        expect(results[0].error).toBe('a'.repeat(500));
        expect(results[0].error).toHaveLength(500);
        expect(results[1].error).toBe('b'.repeat(500));
        expect(results[1].error).toHaveLength(500);
    });
});
