import { beforeEach, describe, expect, it, vi } from 'vitest';

// Unit tests for the public opportunity search query
// (src/application/opportunity/search.ts).
// Seam under test: searchOpportunitiesQuery / searchOpportunities only. The
// Prisma boundary ($queryRaw) is mocked; parseOpportunityFilters and the
// filter/order SQL builders run for real, so the SQL fragments asserted here
// are the ones production emits. Expected values below are literals derived
// from the documented contract (limit+1 probe row, offset from page, count
// over base conditions without the cursor, PG array-literal normalization),
// not recomputed by mirroring the implementation.

const { queryRawMock, loggerErrorMock } = vi.hoisted(() => ({
    queryRawMock: vi.fn(),
    loggerErrorMock: vi.fn(),
}));

vi.mock('@fresherflow/database', async () => {
    const enums = await import('./helpers/dbEnums');
    const { Prisma } = await import('@prisma/client');
    return {
        ...enums,
        Prisma,
        prisma: { $queryRaw: queryRawMock },
        default: {},
    };
});

vi.mock('@fresherflow/utils', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@fresherflow/utils')>();
    return { ...actual, logger: { ...actual.logger, error: loggerErrorMock } };
});

import {
    searchOpportunities,
    searchOpportunitiesQuery,
    type OpportunitySearchHit,
} from '../application/opportunity/search';
import {
    parseOpportunityFilters,
    type OpportunityFilters,
} from '../application/opportunity/filters';

const NOW = new Date('2026-01-15T00:00:00.000Z');

/** Rendered SQL handed to $queryRaw: full text plus every bound value. */
interface CapturedSql {
    text: string;
    values: unknown[];
}

function isSqlFragment(value: unknown): value is { text: string; values: unknown[] } {
    return (
        typeof value === 'object' &&
        value !== null &&
        typeof (value as { text?: unknown }).text === 'string' &&
        Array.isArray((value as { values?: unknown }).values)
    );
}

function expandValue(value: unknown, values: unknown[]): string {
    if (isSqlFragment(value)) return expandFragment(value, values);
    values.push(value);
    return '?';
}

function expandFragment(fragment: { text: string; values: unknown[] }, values: unknown[]): string {
    const segments = fragment.text.split('?');
    let rendered = segments[0];
    fragment.values.forEach((value, i) => {
        rendered += expandValue(value, values) + (segments[i + 1] ?? '');
    });
    return rendered;
}

/**
 * $queryRaw is a tagged template: the mock receives (strings, ...values),
 * where values may themselves be nested Sql fragments (WHERE clauses, ORDER
 * fragments, tsquery expressions). Flatten recursively into one text with ?
 * placeholders and the flat list of bound values, in order.
 */
function capturedCall(index: number): CapturedSql {
    const args = queryRawMock.mock.calls[index] as unknown[];
    const strings = args[0] as string[];
    const values: unknown[] = [];
    let text = strings[0];
    args.slice(1).forEach((value, i) => {
        text += expandValue(value, values) + (strings[i + 1] ?? '');
    });
    return { text, values };
}

function makeHit(overrides: Record<string, unknown> = {}): OpportunitySearchHit {
    return {
        id: 'opp-1',
        slug: 'backend-engineer',
        title: 'Backend Engineer',
        company: 'Acme',
        postedAt: new Date('2026-01-03T00:00:00.000Z'),
        allowedDegrees: ['DEGREE'],
        ...overrides,
    } as OpportunitySearchHit;
}

const hit2 = makeHit({ id: 'opp-2', slug: 'frontend-engineer', postedAt: new Date('2026-01-02T00:00:00.000Z') });
const hit3 = makeHit({ id: 'opp-3', slug: 'devops-engineer', postedAt: new Date('2026-01-01T00:00:00.000Z') });

beforeEach(() => {
    vi.clearAllMocks();
    queryRawMock.mockResolvedValue([]);
});

describe('searchOpportunitiesQuery - pagination and result shape', () => {
    it('reports hasMore=false and no total when exactly one page comes back', async () => {
        queryRawMock.mockResolvedValue([makeHit(), hit2]);

        const result = await searchOpportunitiesQuery(parseOpportunityFilters({ limit: '2' }, NOW));

        expect(result.hits.map((h) => h.id)).toEqual(['opp-1', 'opp-2']);
        expect(result.hasMore).toBe(false);
        expect(result.totalHits).toBeUndefined();
        expect(result.nextCursor).toBe('2026-01-02T00:00:00.000Z');
        expect(queryRawMock).toHaveBeenCalledTimes(1);
    });

    it('trims the extra probe row, reports hasMore, and cursors from the last kept hit', async () => {
        // LIMIT is always limit+1: the extra row only proves another page
        // exists and must never reach the caller or become the cursor.
        queryRawMock.mockResolvedValue([makeHit(), hit2, hit3]);

        const result = await searchOpportunitiesQuery(parseOpportunityFilters({ limit: '2' }, NOW));

        expect(result.hits.map((h) => h.id)).toEqual(['opp-1', 'opp-2']);
        expect(result.hasMore).toBe(true);
        expect(result.nextCursor).toBe('2026-01-02T00:00:00.000Z');
        expect(capturedCall(0).values).toContain(3); // LIMIT 2 + 1 probe
    });

    it('returns hasMore=false, no hits and no cursor for an empty page', async () => {
        queryRawMock.mockResolvedValue([]);

        const result = await searchOpportunitiesQuery(parseOpportunityFilters({}, NOW));

        expect(result.hits).toEqual([]);
        expect(result.hasMore).toBe(false);
        expect(result.nextCursor).toBeUndefined();
        expect(queryRawMock).toHaveBeenCalledTimes(1);
    });

    it('lets filters.limit/offset win over caller options (single pagination contract)', async () => {
        queryRawMock.mockResolvedValue([]);

        await searchOpportunitiesQuery(parseOpportunityFilters({ limit: '7', page: '4' }, NOW), {
            limit: 3,
            offset: 99,
        });

        // page 4 at limit 7 => offset 21; LIMIT binds limit+1 = 8.
        expect(capturedCall(0).values).toContain(8);
        expect(capturedCall(0).values).toContain(21);
        expect(capturedCall(0).values).not.toContain(99);
    });

    it('falls back to options limit/offset when the filter set carries none', async () => {
        queryRawMock.mockResolvedValue([]);
        const filters = {
            ...parseOpportunityFilters({}, NOW),
            limit: undefined,
            offset: undefined,
        } as unknown as OpportunityFilters;

        await searchOpportunitiesQuery(filters, { limit: 5, offset: 13 });

        expect(capturedCall(0).values).toContain(6); // LIMIT 5 + 1 probe
        expect(capturedCall(0).values).toContain(13);
    });
});

describe('searchOpportunitiesQuery - includeTotal', () => {
    it('counts over base conditions only: the cursor must not shrink the total', async () => {
        queryRawMock
            .mockResolvedValueOnce([makeHit()])
            .mockResolvedValueOnce([{ count: 42n }]);

        const result = await searchOpportunitiesQuery(parseOpportunityFilters({}, NOW), {
            cursor: '2026-01-10T00:00:00.000Z',
            includeTotal: true,
        });

        expect(result.totalHits).toBe(42);
        expect(queryRawMock).toHaveBeenCalledTimes(2);
        expect(capturedCall(0).text).toContain('"postedAt" <');
        expect(capturedCall(1).text).toContain('COUNT(*)');
        expect(capturedCall(1).text).not.toContain('"postedAt" <');
    });

    it('reports totalHits 0 when the count query returns no row', async () => {
        queryRawMock.mockResolvedValueOnce([makeHit()]).mockResolvedValueOnce([]);

        const result = await searchOpportunitiesQuery(parseOpportunityFilters({}, NOW), {
            includeTotal: true,
        });

        expect(result.totalHits).toBe(0);
    });

    it('does not run a count query when includeTotal is false', async () => {
        queryRawMock.mockResolvedValue([makeHit()]);

        const result = await searchOpportunitiesQuery(parseOpportunityFilters({}, NOW), {
            includeTotal: false,
        });

        expect(result.totalHits).toBeUndefined();
        expect(queryRawMock).toHaveBeenCalledTimes(1);
    });
});

describe('searchOpportunitiesQuery - cursor', () => {
    it('binds the cursor as a Date in a keyset condition', async () => {
        queryRawMock.mockResolvedValue([]);

        await searchOpportunitiesQuery(parseOpportunityFilters({}, NOW), {
            cursor: '2026-01-10T00:00:00.000Z',
        });

        const { text, values } = capturedCall(0);
        expect(text).toContain('"postedAt" <');
        expect(
            values.some((v) => v instanceof Date && v.toISOString() === '2026-01-10T00:00:00.000Z'),
        ).toBe(true);
    });
});

describe('searchOpportunitiesQuery - query handling', () => {
    it('filter-only search (empty q) emits no tsquery condition and a zero rank', async () => {
        queryRawMock.mockResolvedValue([makeHit()]);

        const result = await searchOpportunitiesQuery(parseOpportunityFilters({}, NOW));

        const { text } = capturedCall(0);
        expect(text).not.toContain('search_vector @@');
        expect(text).not.toContain('ts_rank_cd(search_vector');
        expect(text).toContain('0.0::float');
        expect(result.query).toBe('');
    });

    it('text search binds lowercased exact/prefix/phrase params and a prefix tsquery term', async () => {
        queryRawMock.mockResolvedValue([makeHit()]);
        const filters: OpportunityFilters = {
            ...parseOpportunityFilters({ q: 'react' }, NOW),
            query: '  React Developer  ',
        };

        const result = await searchOpportunitiesQuery(filters);

        const { text, values } = capturedCall(0);
        expect(text).toContain('search_vector @@');
        expect(text).toContain('websearch_to_tsquery');
        expect(text).toContain('|| to_tsquery');
        expect(values).toContain('react developer');
        expect(values).toContain('react developer%');
        expect(values).toContain('%react developer%');
        // Prefix term keeps the trimmed original case, words joined with &.
        expect(values).toContain('React:* & Developer:*');
        // The echoed query is the filter value verbatim, whitespace included.
        expect(result.query).toBe('  React Developer  ');
    });

    it('a special-characters-only query disables the prefix term but still searches', async () => {
        queryRawMock.mockResolvedValue([makeHit()]);
        const filters: OpportunityFilters = {
            ...parseOpportunityFilters({ q: 'react' }, NOW),
            query: '*** &&&',
        };

        await searchOpportunitiesQuery(filters);

        const { text, values } = capturedCall(0);
        expect(text).toContain('search_vector @@');
        expect(text).toContain('websearch_to_tsquery');
        expect(text).not.toContain('|| to_tsquery');
        expect(values.filter((v) => typeof v === 'string' && v.includes(':*'))).toEqual([]);
    });
});

describe('searchOpportunitiesQuery - ordering and admin options', () => {
    it('sort=newest orders by postedAt with the id tiebreaker', async () => {
        queryRawMock.mockResolvedValue([]);

        await searchOpportunitiesQuery(parseOpportunityFilters({ sort: 'newest' }, NOW));

        const { text } = capturedCall(0);
        expect(text).toContain('"postedAt" DESC');
        expect(text).toContain('"id" DESC');
    });

    it('always excludes soft-deleted rows by default', async () => {
        queryRawMock.mockResolvedValue([]);

        await searchOpportunitiesQuery(parseOpportunityFilters({}, NOW));

        expect(capturedCall(0).text).toContain('"deletedAt" IS NULL');
        expect(capturedCall(0).text).toContain('"status"::text = ANY(');
    });

    it('includeDeleted drops the deletedAt predicate for the admin list', async () => {
        queryRawMock.mockResolvedValue([]);

        await searchOpportunitiesQuery(parseOpportunityFilters({}, NOW), { includeDeleted: true });

        expect(capturedCall(0).text).not.toContain('"deletedAt" IS NULL');
    });
});

describe('searchOpportunitiesQuery - allowedDegrees normalization', () => {
    // node-pg returns custom enum arrays as Postgres literals ("{DEGREE}")
    // rather than JS arrays; hits must still honor the Opportunity[] shape.
    const cases: Array<[string, unknown, string[]]> = [
        ['a JS array passes through', ['DEGREE', 'POSTGRADUATE'], ['DEGREE', 'POSTGRADUATE']],
        ['non-strings are dropped from a JS array', ['DEGREE', 7, null], ['DEGREE']],
        ['a PG array literal is split', '{DEGREE,POSTGRADUATE}', ['DEGREE', 'POSTGRADUATE']],
        ['quoted PG elements are unquoted', '{"DEGREE"}', ['DEGREE']],
        ['an empty PG literal is an empty list', '{}', []],
        ['an empty string is an empty list', '', []],
        ['a bare word without braces is one element', 'DEGREE', ['DEGREE']],
        ['null is an empty list', null, []],
        ['undefined is an empty list', undefined, []],
    ];

    for (const [label, allowedDegrees, expected] of cases) {
        it('normalizes ' + label, async () => {
            queryRawMock.mockResolvedValue([makeHit({ allowedDegrees })]);

            const result = await searchOpportunitiesQuery(parseOpportunityFilters({}, NOW));

            expect(result.hits[0].allowedDegrees).toEqual(expected);
        });
    }
});

describe('searchOpportunitiesQuery - failure handling', () => {
    it('surfaces a database failure as a generic Search failed without leaking the cause', async () => {
        queryRawMock.mockRejectedValue(new Error('connection refused postgres://secret-host/db'));

        await expect(searchOpportunitiesQuery(parseOpportunityFilters({}, NOW)))
            .rejects.toThrow('Search failed');
        expect(loggerErrorMock).toHaveBeenCalledTimes(1);
        expect(loggerErrorMock.mock.calls[0][0]).toContain('Search query failed:');
    });

    it('surfaces a count-query failure as Search failed too', async () => {
        queryRawMock
            .mockResolvedValueOnce([makeHit()])
            .mockRejectedValueOnce(new Error('count blew up'));

        await expect(
            searchOpportunitiesQuery(parseOpportunityFilters({}, NOW), { includeTotal: true }),
        ).rejects.toThrow('Search failed');
    });

    // Fix: null/undefined filters previously dereferenced `filters` before
    // the try block, so they threw a raw TypeError instead of the generic
    // 'Search failed' surfaced for DB failures. They must now reject with
    // exactly that generic error (cause logged, not leaked) and never
    // reach $queryRaw.
    it('surfaces undefined filters as generic Search failed without calling $queryRaw', async () => {
        await expect(
            searchOpportunitiesQuery(undefined as unknown as OpportunityFilters),
        ).rejects.toThrow('Search failed');
        expect(queryRawMock).not.toHaveBeenCalled();
        expect(loggerErrorMock).toHaveBeenCalledTimes(1);
        expect(loggerErrorMock.mock.calls[0][0]).toContain('Search query failed:');
    });

    // Fix: see undefined-filters regression above.
    it('surfaces null filters as generic Search failed without calling $queryRaw', async () => {
        await expect(
            searchOpportunitiesQuery(null as unknown as OpportunityFilters),
        ).rejects.toThrow('Search failed');
        expect(queryRawMock).not.toHaveBeenCalled();
        expect(loggerErrorMock).toHaveBeenCalledTimes(1);
        expect(loggerErrorMock.mock.calls[0][0]).toContain('Search query failed:');
    });
});

describe('searchOpportunities', () => {
    it('delegates to the query implementation', async () => {
        queryRawMock.mockResolvedValue([makeHit(), hit2, hit3]);

        const result = await searchOpportunities(parseOpportunityFilters({ limit: '2' }, NOW));

        expect(result.hits.map((h) => h.id)).toEqual(['opp-1', 'opp-2']);
        expect(result.hasMore).toBe(true);
        expect(queryRawMock).toHaveBeenCalledTimes(1);
    });
});