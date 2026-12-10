import { beforeEach, describe, expect, it, vi } from 'vitest';
import { logger } from '@fresherflow/utils';

// Unit tests for raw-payload retry (src/application/ingestion/retry.ts).
// Seam under test: retryRawItem(rawId) only. It loads the stored raw row,
// rebuilds a RawItem from rawPayload (toRawItem), re-normalizes, re-dedupes,
// and either creates a DRAFT Opportunity or re-marks the raw row. Only the
// Prisma boundary is mocked (retry uses the default export, dedupe the named
// one — both are the same object here); normalize, categoryMap, checkDuplicate
// and generateSlug run for real. Expected outcomes, flags and create payloads
// below are the literals that follow from the documented mapping in each
// fixture, worked out by hand.

const { prismaMock, txMock } = vi.hoisted(() => {
    const prismaMock = {
        rawOpportunity: {
            findUnique: vi.fn(),
            findFirst: vi.fn(),
            update: vi.fn(),
        },
        opportunity: {
            findFirst: vi.fn(),
            create: vi.fn(),
        },
        $transaction: vi.fn(),
    };
    // Fix: Bug 2 — the tx client is a distinct spy set so tests can prove the
    // draft create and the raw DRAFT_CREATED update run inside $transaction,
    // and that the catch-path ERROR marking runs on the outer client after it.
    const txMock = {
        opportunity: {
            create: vi.fn(),
        },
        rawOpportunity: {
            update: vi.fn(),
        },
    };
    return { prismaMock, txMock };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: prismaMock,
    prisma: prismaMock,
}));

import { retryRawItem } from '../application/ingestion/retry';

interface SourceFixture {
    id: string;
    name: string;
    endpoint: string | null;
    defaultCategory: string | null;
}

interface RawFixture {
    id: string;
    sourceId: string;
    status: string;
    mappedOpportunityId: string | null;
    title: string | null;
    company: string | null;
    sourceLink: string | null;
    applyLink: string | null;
    rawPayload: unknown;
    source: SourceFixture | null;
}

function makeSource(overrides: Partial<SourceFixture> = {}): SourceFixture {
    return {
        id: 'src-1',
        name: 'Acme Board',
        endpoint: 'https://acme.com/careers',
        defaultCategory: 'EMPLOYMENT',
        ...overrides,
    };
}

function validPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        sourceExternalId: 'ext-1',
        title: 'Backend Engineer',
        company: 'Acme Corp',
        sourceLink: 'https://acme.com/careers/backend',
        applyLink: 'https://acme.com/apply/1',
        description: 'Build backend systems.',
        locations: ['Bengaluru'],
        requiredSkills: ['Node.js'],
        allowedDegrees: ['B.Tech'],
        allowedCourses: [],
        allowedSpecializations: [],
        allowedPassoutYears: [2026],
        ...overrides,
    };
}

function makeRaw(overrides: Partial<RawFixture> = {}): RawFixture {
    return {
        id: 'raw-1',
        sourceId: 'src-1',
        status: 'REJECTED',
        mappedOpportunityId: null,
        title: 'Row Title Engineer',
        company: 'Row Company',
        sourceLink: 'https://row.example.com/jobs/9',
        applyLink: 'https://row.example.com/apply/9',
        rawPayload: validPayload(),
        source: makeSource(),
        ...overrides,
    };
}

type StubOptions = {
    raw?: RawFixture | null;
    priorRaw?: { id?: string; mappedOpportunityId: string | null; status: string } | null;
    byApplyLink?: { id: string } | null;
    byContent?: { id: string } | null;
    createError?: unknown;
    txUpdateError?: unknown;
};

function stubPrisma(opts: StubOptions = {}) {
    prismaMock.rawOpportunity.findUnique.mockResolvedValue(opts.raw ?? makeRaw());
    // checkDuplicate step 2: prior raw row for (sourceId, sourceExternalId).
    // Fix: Bug 3 — the simulated DB honours an `id: { not: ... }` exclusion,
    // so a prior row that IS the row being retried is not returned to the
    // caller when (and only when) the query excludes it.
    prismaMock.rawOpportunity.findFirst.mockImplementation(
        async (args: { where?: { id?: { not?: string } } }) => {
            const prior = opts.priorRaw ?? null;
            if (!prior) return null;
            const excludedId = args?.where?.id?.not;
            if (excludedId && prior.id === excludedId) return null;
            return prior;
        },
    );
    // Steps 3 and 4 both read opportunity.findFirst: step 3 keys on applyLink,
    // step 4 on title/company, so dispatch on which where-shape arrived.
    prismaMock.opportunity.findFirst.mockImplementation(
        async (args: { where?: Record<string, unknown> }) =>
            args?.where && 'applyLink' in args.where
                ? (opts.byApplyLink ?? null)
                : (opts.byContent ?? null),
    );
    prismaMock.opportunity.create.mockImplementation(async (args: { data: { id: string } }) => {
        if ('createError' in opts) throw opts.createError;
        return { id: args.data.id };
    });
    // Fix: Bug 2 — $transaction hands the callback the tx client, following
    // the listing-write test pattern. createError/txUpdateError fail the
    // writes inside the transaction; the outer update (catch path) still works.
    prismaMock.$transaction.mockImplementation(
        async (cb: (tx: typeof txMock) => unknown) => cb(txMock),
    );
    txMock.opportunity.create.mockImplementation(async (args: { data: { id: string } }) => {
        if ('createError' in opts) throw opts.createError;
        return { id: args.data.id };
    });
    txMock.rawOpportunity.update.mockImplementation(
        async (args: { data?: { status?: string } }) => {
            if ('txUpdateError' in opts && args?.data?.status === 'DRAFT_CREATED') {
                throw opts.txUpdateError;
            }
            return {};
        },
    );
    prismaMock.rawOpportunity.update.mockResolvedValue({});
}

function createData(): Record<string, unknown> {
    // Fix: Bug 2 — the draft is created through the tx client.
    return txMock.opportunity.create.mock.calls[0][0].data;
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    stubPrisma();
});

describe('retryRawItem guard rails', () => {
    it('throws when the raw item does not exist and touches nothing else', async () => {
        stubPrisma({ raw: null });
        prismaMock.rawOpportunity.findUnique.mockResolvedValue(null);

        await expect(retryRawItem('raw-missing')).rejects.toThrow('Raw item not found');

        expect(prismaMock.rawOpportunity.findUnique).toHaveBeenCalledWith({
            where: { id: 'raw-missing' },
            include: {
                source: {
                    select: { id: true, name: true, endpoint: true, defaultCategory: true },
                },
            },
        });
        expect(prismaMock.rawOpportunity.update).not.toHaveBeenCalled();
        expect(txMock.opportunity.create).not.toHaveBeenCalled();
    });

    it('propagates a Prisma failure on the initial load instead of swallowing it', async () => {
        prismaMock.rawOpportunity.findUnique.mockRejectedValue(new Error('db down'));

        await expect(retryRawItem('raw-1')).rejects.toThrow('db down');

        expect(prismaMock.rawOpportunity.update).not.toHaveBeenCalled();
        expect(txMock.opportunity.create).not.toHaveBeenCalled();
    });

    for (const status of ['DRAFT_CREATED', 'DEDUPED']) {
        it('returns NOT_RETRYABLE for a ' + status + ' row and passes its mapped id through', async () => {
            stubPrisma({
                raw: makeRaw({ status, mappedOpportunityId: 'opp-mapped-1' }),
            });

            const result = await retryRawItem('raw-1');

            expect(result).toEqual({ outcome: 'NOT_RETRYABLE', mappedOpportunityId: 'opp-mapped-1' });
            expect(prismaMock.rawOpportunity.update).not.toHaveBeenCalled();
            expect(txMock.opportunity.create).not.toHaveBeenCalled();
            expect(prismaMock.rawOpportunity.findFirst).not.toHaveBeenCalled();
        });
    }
});

describe('retryRawItem DRAFT_CREATED path', () => {
    for (const status of ['REJECTED', 'ERROR', 'FETCHED']) {
        it('retries a ' + status + ' row into a DRAFT opportunity', async () => {
            stubPrisma({ raw: makeRaw({ status }) });

            const result = await retryRawItem('raw-1');

            expect(result.outcome).toBe('DRAFT_CREATED');
            // Fix: Bug 2 — create + raw update run inside one $transaction on the tx client.
            expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
            expect(txMock.opportunity.create).toHaveBeenCalledTimes(1);
            expect(prismaMock.opportunity.create).not.toHaveBeenCalled();
            const data = createData();
            expect(result.mappedOpportunityId).toBe(data.id);
            expect(data).toMatchObject({
                title: 'Backend Engineer',
                company: 'Acme Corp',
                description: 'Build backend systems.',
                sourceLink: 'https://acme.com/careers/backend',
                applyLink: 'https://acme.com/apply/1',
                locations: ['Bengaluru'],
                category: 'EMPLOYMENT',
                status: 'DRAFT',
                sourceKind: 'SCRAPED',
            });
            expect(data.id).toMatch(
                /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
            );
            expect(data.slug).toMatch(/^backend-engineer-at-acme-corp-[0-9a-f]{8}$/);
            expect(String(data.slug).endsWith(String(data.id).slice(0, 8))).toBe(true);
            expect(txMock.opportunity.create.mock.calls[0][0].select).toEqual({ id: true });
            // Fix: Bug 2 — the DRAFT_CREATED raw update is the tx client's write.
            expect(txMock.rawOpportunity.update).toHaveBeenCalledWith({
                where: { id: 'raw-1' },
                data: {
                    status: 'DRAFT_CREATED',
                    mappedOpportunityId: data.id,
                    reasonFlags: [],
                    errorMessage: null,
                },
            });
        });
    }
});

describe('retryRawItem toRawItem fallbacks', () => {
    const nonObjectPayloads: Array<[string, unknown]> = [
        ['null', null],
        ['a string', 'stored-as-string'],
        ['a number', 42],
    ];

    for (const [label, payload] of nonObjectPayloads) {
        it('falls back to the raw row fields when rawPayload is ' + label, async () => {
            stubPrisma({ raw: makeRaw({ rawPayload: payload }) });

            const result = await retryRawItem('raw-1');

            expect(result.outcome).toBe('DRAFT_CREATED');
            const data = createData();
            expect(data).toMatchObject({
                title: 'Row Title Engineer',
                company: 'Row Company',
                sourceLink: 'https://row.example.com/jobs/9',
                applyLink: 'https://row.example.com/apply/9',
                description: '',
            });
            // No description anywhere: flagged, but not fatal.
            // Fix: Bug 2 — DRAFT_CREATED marking happens on the tx client.
            expect(txMock.rawOpportunity.update).toHaveBeenCalledWith({
                where: { id: 'raw-1' },
                data: expect.objectContaining({ reasonFlags: ['empty_description'] }),
            });
        });
    }

    it('prefers payload values over the raw row fallbacks', async () => {
        stubPrisma({ raw: makeRaw() });

        await retryRawItem('raw-1');

        expect(createData()).toMatchObject({
            title: 'Backend Engineer',
            company: 'Acme Corp',
            sourceLink: 'https://acme.com/careers/backend',
            applyLink: 'https://acme.com/apply/1',
        });
    });

    it('falls back to the row when payload fields are blank or non-string', async () => {
        stubPrisma({
            raw: makeRaw({
                rawPayload: validPayload({
                    title: '   ',
                    company: 123,
                    sourceLink: '',
                    applyLink: null,
                    description: 42,
                }),
            }),
        });

        const result = await retryRawItem('raw-1');

        expect(result.outcome).toBe('DRAFT_CREATED');
        expect(createData()).toMatchObject({
            title: 'Row Title Engineer',
            company: 'Row Company',
            sourceLink: 'https://row.example.com/jobs/9',
            applyLink: 'https://row.example.com/apply/9',
            description: '',
        });
    });

    it('uses payload.sourceExternalId for the prior-row dedupe lookup', async () => {
        stubPrisma();

        await retryRawItem('raw-1');

        // Fix: Bug 3 — retry excludes the row being retried from its own dedupe lookup.
        expect(prismaMock.rawOpportunity.findFirst).toHaveBeenCalledWith({
            where: { sourceId: 'src-1', sourceExternalId: 'ext-1', id: { not: 'raw-1' } },
            select: { mappedOpportunityId: true, status: true },
        });
    });

    it('falls back to payload.raw.id when sourceExternalId is missing', async () => {
        stubPrisma({
            raw: makeRaw({
                rawPayload: validPayload({
                    sourceExternalId: undefined,
                    raw: { id: 'greenhouse-77' },
                }),
            }),
        });

        await retryRawItem('raw-1');

        // Fix: Bug 3 — same self-exclusion for the raw.id fallback external id.
        expect(prismaMock.rawOpportunity.findFirst).toHaveBeenCalledWith({
            where: { sourceId: 'src-1', sourceExternalId: 'greenhouse-77', id: { not: 'raw-1' } },
            select: { mappedOpportunityId: true, status: true },
        });
    });

    it('skips the prior-row lookup when no external id can be rebuilt', async () => {
        stubPrisma({
            raw: makeRaw({
                rawPayload: validPayload({ sourceExternalId: '   ', raw: {} }),
            }),
        });

        const result = await retryRawItem('raw-1');

        expect(result.outcome).toBe('DRAFT_CREATED');
        expect(prismaMock.rawOpportunity.findFirst).not.toHaveBeenCalled();
    });

    it('keeps only string locations and survives mixed-type list fields', async () => {
        stubPrisma({
            raw: makeRaw({
                rawPayload: validPayload({
                    locations: ['Bengaluru', 42, 'Remote', null],
                    requiredSkills: 'Node.js',
                    allowedDegrees: [true, 'B.Tech'],
                    allowedPassoutYears: [2026, '2027', 'junk', null, Number.POSITIVE_INFINITY],
                }),
            }),
        });

        const result = await retryRawItem('raw-1');

        expect(result.outcome).toBe('DRAFT_CREATED');
        expect(createData().locations).toEqual(['Bengaluru', 'Remote']);
    });

    it('treats a non-array locations field as no locations', async () => {
        stubPrisma({
            raw: makeRaw({
                rawPayload: validPayload({ locations: 'Bengaluru', allowedPassoutYears: '2026' }),
            }),
        });

        const result = await retryRawItem('raw-1');

        expect(result.outcome).toBe('DRAFT_CREATED');
        expect(createData().locations).toEqual([]);
    });
});

describe('retryRawItem source fallbacks and category', () => {
    it('infers the company from the source name when the listing omits it', async () => {
        stubPrisma({
            raw: makeRaw({
                company: null,
                rawPayload: validPayload({ company: null }),
            }),
        });

        const result = await retryRawItem('raw-1');

        expect(result.outcome).toBe('DRAFT_CREATED');
        expect(createData().company).toBe('Acme Board');
        // Fix: Bug 2 — DRAFT_CREATED marking happens on the tx client.
        expect(txMock.rawOpportunity.update).toHaveBeenCalledWith({
            where: { id: 'raw-1' },
            data: expect.objectContaining({ reasonFlags: ['company_inferred'] }),
        });
    });

    it('infers COMPETITION from hackathon keywords despite an EMPLOYMENT source default', async () => {
        stubPrisma({
            raw: makeRaw({
                rawPayload: validPayload({
                    title: 'National Hackathon 2026',
                    description: 'A 48-hour coding challenge for students.',
                }),
            }),
        });

        await retryRawItem('raw-1');

        expect(createData().category).toBe('COMPETITION');
    });

    it('uses the source defaultCategory for a keyword-neutral listing', async () => {
        stubPrisma({
            raw: makeRaw({
                source: makeSource({ defaultCategory: 'SCHOLARSHIP' }),
            }),
        });

        await retryRawItem('raw-1');

        expect(createData().category).toBe('SCHOLARSHIP');
    });

    it('defaults to EMPLOYMENT when the source defaultCategory is null', async () => {
        stubPrisma({
            raw: makeRaw({ source: makeSource({ defaultCategory: null }) }),
        });

        await retryRawItem('raw-1');

        expect(createData().category).toBe('EMPLOYMENT');
    });

    it('falls back to the source endpoint when no listing link survives', async () => {
        stubPrisma({
            raw: makeRaw({
                sourceLink: null,
                applyLink: null,
                rawPayload: validPayload({ sourceLink: null, applyLink: null }),
            }),
        });

        const result = await retryRawItem('raw-1');

        expect(result.outcome).toBe('DRAFT_CREATED');
        expect(createData()).toMatchObject({
            sourceLink: 'https://acme.com/careers',
            applyLink: null,
        });
        // Fix: Bug 2 — DRAFT_CREATED marking happens on the tx client.
        expect(txMock.rawOpportunity.update).toHaveBeenCalledWith({
            where: { id: 'raw-1' },
            data: expect.objectContaining({ reasonFlags: [] }),
        });
    });

    it('flags missing_link but still creates the draft when no link exists anywhere', async () => {
        stubPrisma({
            raw: makeRaw({
                sourceLink: null,
                applyLink: null,
                source: makeSource({ endpoint: null }),
                rawPayload: validPayload({ sourceLink: null, applyLink: null }),
            }),
        });

        const result = await retryRawItem('raw-1');

        expect(result.outcome).toBe('DRAFT_CREATED');
        expect(createData()).toMatchObject({ sourceLink: null, applyLink: null });
        // Fix: Bug 2 — DRAFT_CREATED marking happens on the tx client.
        expect(txMock.rawOpportunity.update).toHaveBeenCalledWith({
            where: { id: 'raw-1' },
            data: expect.objectContaining({ reasonFlags: ['missing_link'] }),
        });
    });
});

describe('retryRawItem REJECTED re-marking', () => {
    it('re-marks REJECTED with missing_title when no title can be rebuilt', async () => {
        stubPrisma({
            raw: makeRaw({
                title: null,
                rawPayload: validPayload({ title: '   ' }),
            }),
        });

        const result = await retryRawItem('raw-1');

        expect(result).toEqual({ outcome: 'REJECTED', mappedOpportunityId: null });
        expect(prismaMock.rawOpportunity.update).toHaveBeenCalledWith({
            where: { id: 'raw-1' },
            data: { status: 'REJECTED', reasonFlags: ['missing_title'], errorMessage: null },
        });
        expect(txMock.opportunity.create).not.toHaveBeenCalled();
    });

    const unusableSources: Array<[string, SourceFixture | null]> = [
        ['a missing source', null],
        ['an empty source name', makeSource({ name: '' })],
        ['a whitespace source name', makeSource({ name: '   ' })],
    ];

    for (const [label, source] of unusableSources) {
        it('re-marks REJECTED with missing_company with ' + label + ' and no company anywhere', async () => {
            stubPrisma({
                raw: makeRaw({
                    company: null,
                    source,
                    rawPayload: validPayload({ company: null }),
                }),
            });

            const result = await retryRawItem('raw-1');

            expect(result).toEqual({ outcome: 'REJECTED', mappedOpportunityId: null });
            expect(prismaMock.rawOpportunity.update).toHaveBeenCalledWith({
                where: { id: 'raw-1' },
                data: { status: 'REJECTED', reasonFlags: ['missing_company'], errorMessage: null },
            });
            expect(txMock.opportunity.create).not.toHaveBeenCalled();
        });
    }
});

describe('retryRawItem DEDUPED path', () => {
    it('marks DEDUPED on a prior raw row with the same external id', async () => {
        stubPrisma({
            priorRaw: { id: 'raw-other-1', mappedOpportunityId: 'opp-existing-1', status: 'DRAFT_CREATED' },
        });

        const result = await retryRawItem('raw-1');

        expect(result).toEqual({ outcome: 'DEDUPED', mappedOpportunityId: 'opp-existing-1' });
        expect(prismaMock.rawOpportunity.update).toHaveBeenCalledWith({
            where: { id: 'raw-1' },
            data: {
                status: 'DEDUPED',
                mappedOpportunityId: 'opp-existing-1',
                reasonFlags: ['duplicate:source_external_id'],
                errorMessage: null,
            },
        });
        expect(txMock.opportunity.create).not.toHaveBeenCalled();
    });

    // Fix: Bug 3 — the only prior row with this (sourceId, sourceExternalId)
    // is the row being retried itself. It must be excluded, not treated as a
    // duplicate of itself, so the retry creates a draft.
    it('does not dedupe against itself when the stored row matches its own external id', async () => {
        stubPrisma({
            priorRaw: { id: 'raw-1', mappedOpportunityId: null, status: 'REJECTED' },
        });

        const result = await retryRawItem('raw-1');

        expect(result.outcome).toBe('DRAFT_CREATED');
        expect(prismaMock.rawOpportunity.findFirst).toHaveBeenCalledWith({
            where: { sourceId: 'src-1', sourceExternalId: 'ext-1', id: { not: 'raw-1' } },
            select: { mappedOpportunityId: true, status: true },
        });
        expect(txMock.opportunity.create).toHaveBeenCalledTimes(1);
    });

    it('marks DEDUPED on an existing opportunity with the same apply link', async () => {
        stubPrisma({ byApplyLink: { id: 'opp-by-apply' } });

        const result = await retryRawItem('raw-1');

        expect(result).toEqual({ outcome: 'DEDUPED', mappedOpportunityId: 'opp-by-apply' });
        expect(prismaMock.rawOpportunity.update).toHaveBeenCalledWith({
            where: { id: 'raw-1' },
            data: {
                status: 'DEDUPED',
                mappedOpportunityId: 'opp-by-apply',
                reasonFlags: ['duplicate:apply_link'],
                errorMessage: null,
            },
        });
        expect(txMock.opportunity.create).not.toHaveBeenCalled();
    });

    it('marks DEDUPED on a title/company/location content match', async () => {
        stubPrisma({
            byContent: { id: 'opp-by-content' },
            raw: makeRaw({
                rawPayload: validPayload({ sourceExternalId: null, applyLink: null }),
            }),
        });

        const result = await retryRawItem('raw-1');

        expect(result).toEqual({ outcome: 'DEDUPED', mappedOpportunityId: 'opp-by-content' });
        expect(prismaMock.rawOpportunity.update).toHaveBeenCalledWith({
            where: { id: 'raw-1' },
            data: {
                status: 'DEDUPED',
                mappedOpportunityId: 'opp-by-content',
                reasonFlags: ['duplicate:title_company_location'],
                errorMessage: null,
            },
        });
        expect(txMock.opportunity.create).not.toHaveBeenCalled();
    });
});

describe('retryRawItem create failures', () => {
    it('marks ERROR with the Error message and returns REJECTED when create throws', async () => {
        stubPrisma({ createError: new Error('duplicate key value violates unique constraint') });

        const result = await retryRawItem('raw-1');

        expect(result).toEqual({ outcome: 'REJECTED', mappedOpportunityId: null });
        expect(logger.error).toHaveBeenCalledTimes(1);
        // Fix: Bug 4 — the error message reaches the server log, not just { rawId }.
        expect(logger.error).toHaveBeenCalledWith('Raw retry create failed', {
            rawId: 'raw-1',
            error: 'duplicate key value violates unique constraint',
        });
        expect(prismaMock.rawOpportunity.update).toHaveBeenCalledTimes(1);
        expect(prismaMock.rawOpportunity.update).toHaveBeenCalledWith({
            where: { id: 'raw-1' },
            data: {
                status: 'ERROR',
                errorMessage: 'duplicate key value violates unique constraint',
            },
        });
    });

    it('stringifies a non-Error rejection into errorMessage', async () => {
        stubPrisma({ createError: 'plain string failure' });

        const result = await retryRawItem('raw-1');

        expect(result).toEqual({ outcome: 'REJECTED', mappedOpportunityId: null });
        // Fix: Bug 4 — the stringified error is logged too.
        expect(logger.error).toHaveBeenCalledWith('Raw retry create failed', {
            rawId: 'raw-1',
            error: 'plain string failure',
        });
        expect(prismaMock.rawOpportunity.update).toHaveBeenCalledWith({
            where: { id: 'raw-1' },
            data: { status: 'ERROR', errorMessage: 'plain string failure' },
        });
    });

    it('truncates a long create error message to 500 characters', async () => {
        stubPrisma({ createError: new Error('x'.repeat(600)) });

        const result = await retryRawItem('raw-1');

        expect(result).toEqual({ outcome: 'REJECTED', mappedOpportunityId: null });
        const updateArg = prismaMock.rawOpportunity.update.mock.calls[0][0];
        expect(updateArg.data.errorMessage).toBe('x'.repeat(500));
        expect(String(updateArg.data.errorMessage).length).toBe(500);
    });

    // Fix: Bug 2 — if the raw DRAFT_CREATED update fails after the draft was
    // created inside the transaction, the transaction rolls back (Prisma
    // guarantee) so no orphan DRAFT remains; the catch then marks the raw row
    // ERROR with a separate write outside the failed transaction, exactly as
    // for a create failure. The mock proves both writes happened on the tx
    // client inside one $transaction call, and the ERROR marking on the outer
    // client after it.
    it('leaves no orphan draft when the tx raw update fails and marks ERROR outside the tx', async () => {
        stubPrisma({ txUpdateError: new Error('raw update exploded') });

        const result = await retryRawItem('raw-1');

        expect(result).toEqual({ outcome: 'REJECTED', mappedOpportunityId: null });
        expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
        expect(txMock.opportunity.create).toHaveBeenCalledTimes(1);
        expect(prismaMock.opportunity.create).not.toHaveBeenCalled();
        expect(txMock.rawOpportunity.update).toHaveBeenCalledWith({
            where: { id: 'raw-1' },
            data: expect.objectContaining({ status: 'DRAFT_CREATED' }),
        });
        // ERROR marking is a separate outer write after the tx failure.
        expect(prismaMock.rawOpportunity.update).toHaveBeenCalledTimes(1);
        expect(prismaMock.rawOpportunity.update).toHaveBeenCalledWith({
            where: { id: 'raw-1' },
            data: { status: 'ERROR', errorMessage: 'raw update exploded' },
        });
        // Fix: Bug 4 — the failure reaches the server log with its message.
        expect(logger.error).toHaveBeenCalledWith('Raw retry create failed', {
            rawId: 'raw-1',
            error: 'raw update exploded',
        });
    });
});
