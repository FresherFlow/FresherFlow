import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IngestionSourceType, OpportunityCategory } from '@fresherflow/database';

// Regression suite for runPipeline.processItem self-dedupe (Bug 3, pipeline side).
// Seam under test: runIngestion(source, { fetchImpl }) only. processItem stores
// the raw row first (storeRaw) and then dedupes; step 2 of checkDuplicate
// looks up (sourceId, sourceExternalId) rows, which includes the row just
// stored for this very item. The Prisma mock below simulates a database whose
// only row for that pair is the just-stored one, honouring an
// `id: { not: ... }` exclusion when the query carries one.

const prismaMock = vi.hoisted(() => ({
    ingestionRun: {
        create: vi.fn(),
        update: vi.fn(),
    },
    ingestionSource: {
        update: vi.fn(),
    },
    rawOpportunity: {
        create: vi.fn(),
        findFirst: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
    },
    opportunity: {
        findFirst: vi.fn(),
        create: vi.fn(),
    },
}));

vi.mock('../infrastructure/database/prisma', () => ({
    default: prismaMock,
    prisma: prismaMock,
}));

import { runIngestion } from '../application/ingestion/runPipeline';

const STORED_RAW_ID = 'raw-new-1';
const STORED_EXTERNAL_ID = 'ext-1';

function stubPrisma() {
    prismaMock.ingestionRun.create.mockResolvedValue({ id: 'run-1' });
    prismaMock.rawOpportunity.create.mockImplementation(
        async (args: { data: { sourceExternalId: string | null } }) => {
            return { id: STORED_RAW_ID, sourceExternalId: args.data.sourceExternalId };
        },
    );
    // Simulated DB: the only raw row for (src-1, ext-1) is the one just stored.
    prismaMock.rawOpportunity.findFirst.mockImplementation(
        async (args: { where?: { sourceExternalId?: string; id?: { not?: string } } }) => {
            if (args?.where?.id?.not === STORED_RAW_ID) return null;
            if (args?.where?.sourceExternalId === STORED_EXTERNAL_ID) {
                return { mappedOpportunityId: null, status: 'FETCHED' };
            }
            return null;
        },
    );
    prismaMock.opportunity.findFirst.mockResolvedValue(null);
    prismaMock.opportunity.create.mockImplementation(
        async (args: { data: { id: string } }) => ({ id: args.data.id, slug: 'backend-engineer-at-acme-corp' }),
    );
    prismaMock.rawOpportunity.update.mockResolvedValue({});
    prismaMock.rawOpportunity.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.ingestionRun.update.mockImplementation(async (args: { data: Record<string, unknown> }) => ({
        id: 'run-1',
        status: args.data.status,
        fetchedCount: args.data.fetchedCount,
        draftCreatedCount: args.data.draftCreatedCount,
        dedupedCount: args.data.dedupedCount,
        rejectedCount: args.data.rejectedCount,
        errorCount: args.data.errorCount,
        errorSummary: args.data.errorSummary,
    }));
    prismaMock.ingestionSource.update.mockResolvedValue({});
}

function jsonFeedFetchImpl(): typeof fetch {
    const payload = [
        {
            id: STORED_EXTERNAL_ID,
            title: 'Backend Engineer',
            company: 'Acme Corp',
            url: 'https://acme.com/careers/backend',
            description: 'Build backend systems.',
            location: 'Bengaluru',
        },
    ];
    return vi.fn(async () =>
        new Response(JSON.stringify(payload), {
            status: 200,
            headers: { 'content-type': 'application/json' },
        }),
    ) as unknown as typeof fetch;
}

beforeEach(() => {
    vi.clearAllMocks();
    stubPrisma();
});

describe('runIngestion processItem self-dedupe', () => {
    // Fix: Bug 3 — processItem stores the raw row before deduping, so without
    // excluding that row the item dedupes against itself and no draft is made.
    it('creates a draft instead of deduping against the just-stored raw row', async () => {
        const summary = await runIngestion(
            {
                id: 'src-1',
                name: 'Acme Board',
                sourceType: IngestionSourceType.JSON_FEED,
                endpoint: 'https://acme.com/feed.json',
                defaultCategory: OpportunityCategory.EMPLOYMENT,
            },
            { fetchImpl: jsonFeedFetchImpl() },
        );

        expect(summary.status).toBe('SUCCESS');
        expect(summary.draftCreatedCount).toBe(1);
        expect(summary.dedupedCount).toBe(0);
        expect(prismaMock.rawOpportunity.findFirst).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    sourceId: 'src-1',
                    sourceExternalId: STORED_EXTERNAL_ID,
                    id: { not: STORED_RAW_ID },
                }),
            }),
        );
        expect(prismaMock.opportunity.create).toHaveBeenCalledTimes(1);
        expect(prismaMock.rawOpportunity.update).toHaveBeenCalledWith({
            where: { id: STORED_RAW_ID },
            data: expect.objectContaining({ status: 'DRAFT_CREATED' }),
        });
    });
});
