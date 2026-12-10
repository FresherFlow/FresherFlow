import { describe, expect, it, vi } from 'vitest';
import { IngestionSourceType, OpportunityCategory } from '@fresherflow/database';

// Unit tests for the Lever ingestion connector
// (src/application/ingestion/connectors/lever.ts).
//
// Seam under test: leverConnector.fetchItems with an injected
// ctx.fetchImpl (the ConnectorContext seam the pipeline already uses).
// The real safeFetchJson guard runs around the fake fetch, so endpoint
// and HTTP-failure cases assert its actual messages. No network, no DB.

import { leverConnector } from '../application/ingestion/connectors/lever';
import { UnsafeEndpointError } from '../application/ingestion/safeFetch';
import type { ConnectorContext } from '../application/ingestion/types';

const ENDPOINT = 'https://api.lever.co/v0/postings/acme?mode=json';

function jsonResponse(payload: unknown, status = 200): Response {
    return new Response(JSON.stringify(payload), {
        status,
        headers: { 'content-type': 'application/json' },
    });
}

function makeContext(
    payload: unknown,
    overrides: Partial<ConnectorContext> = {},
): { ctx: ConnectorContext; fetchImpl: ReturnType<typeof vi.fn> } {
    const fetchImpl = vi.fn(async () => jsonResponse(payload));
    const ctx: ConnectorContext = {
        sourceId: 'src-lever-1',
        sourceType: IngestionSourceType.LEVER,
        endpoint: ENDPOINT,
        defaultCategory: OpportunityCategory.EMPLOYMENT,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        signal: new AbortController().signal,
        timeoutMs: 5_000,
        ...overrides,
    };
    return { ctx, fetchImpl };
}

function posting(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        id: 'lever-1',
        text: 'Backend Engineer',
        categories: {
            team: 'Engineering',
            location: 'Bengaluru',
            commitment: 'Full-time',
            department: 'Platform',
            seniority: 'Senior',
        },
        hostedUrl: 'https://jobs.lever.co/acme/lever-1',
        applyUrl: 'https://jobs.lever.co/acme/lever-1/apply',
        descriptionPlain: 'Build things.',
        createdAt: 1736899200000,
        ...overrides,
    };
}

describe('leverConnector.fetchItems', () => {
    it('maps a full posting onto a RawItem, trimming categories and converting createdAt', async () => {
        const raw = posting({
            text: 'Senior Backend Engineer',
            categories: {
                team: 'Engineering',
                location: '  Bengaluru  ',
                commitment: '  Full-time ',
                department: 'Platform',
                seniority: ' Senior ',
            },
            lists: [{ text: 'Requirements', content: '<p>ignored when plain present</p>' }],
        });
        const { ctx, fetchImpl } = makeContext([raw]);

        const items = await leverConnector.fetchItems(ctx);

        expect(leverConnector.sourceType).toBe('LEVER');
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        expect(fetchImpl).toHaveBeenCalledWith(
            ENDPOINT,
            expect.objectContaining({ redirect: 'manual' }),
        );
        expect(items).toEqual([
            {
                sourceExternalId: 'lever-1',
                title: 'Senior Backend Engineer',
                company: '',
                sourceLink: 'https://jobs.lever.co/acme/lever-1',
                applyLink: 'https://jobs.lever.co/acme/lever-1/apply',
                description: 'Build things.',
                locations: ['Bengaluru'],
                employmentTypes: ['Full-time'],
                experienceLevel: 'Senior',
                requiredSkills: [],
                allowedDegrees: [],
                allowedCourses: [],
                allowedSpecializations: [],
                allowedPassoutYears: [],
                closesAt: null,
                publishedAt: '2025-01-15T00:00:00.000Z',
                raw,
                reasonFlags: [],
            },
        ]);
    });

    it('falls back to flattened lists when descriptionPlain is missing or non-string, stripping HTML and skipping unusable blocks', async () => {
        const lists = [
            { text: ' What you will do ', content: '<ul><li>Build APIs</li><li>Ship</li></ul>' },
            { text: '', content: '<p>Plain block</p>' },
            { text: 'Skip me', content: '' },
            { text: 'Skip tags only', content: '<p> </p>' },
            'not-an-object',
            null,
            42,
            { text: 42, content: '<p>Second &amp; more</p>' },
        ];
        const { ctx } = makeContext([
            posting({ descriptionPlain: undefined, lists }),
            posting({ descriptionPlain: 42, lists }),
        ]);

        const items = await leverConnector.fetchItems(ctx);

        expect(items.map((item) => item.description)).toEqual([
            'What you will do\nBuild APIs\nShip\n\nPlain block\n\nSecond & more',
            'What you will do\nBuild APIs\nShip\n\nPlain block\n\nSecond & more',
        ]);
    });

    it('does not fall back to lists for an empty-string descriptionPlain, yielding a null description', async () => {
        const { ctx } = makeContext([
            posting({
                descriptionPlain: '',
                lists: [{ text: 'Req', content: '<p>Must not win</p>' }],
            }),
            posting({ descriptionPlain: undefined, lists: 'not-an-array' }),
            posting({ descriptionPlain: undefined, lists: [] }),
        ]);

        const items = await leverConnector.fetchItems(ctx);

        expect(items.map((item) => item.description)).toEqual([null, null, null]);
    });

    it('coalesces missing and wrongly-typed fields instead of throwing', async () => {
        const { ctx } = makeContext([
            {},
            {
                id: 123,
                text: 42,
                hostedUrl: 99,
                applyUrl: true,
                descriptionPlain: 42,
                lists: 'not-an-array',
                categories: 'not-an-object',
                createdAt: '2025-01-15',
            },
            posting({
                id: 'lever-padded',
                text: '  Padded Title  ',
                categories: { location: 42, commitment: '   ', seniority: null },
                createdAt: 0,
            }),
        ]);

        const items = await leverConnector.fetchItems(ctx);

        expect(items[0]).toEqual(
            expect.objectContaining({
                sourceExternalId: null,
                title: '',
                company: '',
                sourceLink: null,
                applyLink: null,
                description: null,
                locations: [],
                employmentTypes: [],
                experienceLevel: null,
                publishedAt: null,
            }),
        );
        // Numeric ids are not coerced (only string ids map); a string
        // createdAt is ignored (only numeric timestamps map).
        expect(items[1]).toEqual(
            expect.objectContaining({
                sourceExternalId: null,
                title: '',
                sourceLink: null,
                applyLink: null,
                description: null,
                locations: [],
                employmentTypes: [],
                experienceLevel: null,
                publishedAt: null,
            }),
        );
        // Title is passed through untrimmed (categories are trimmed);
        // createdAt 0 is a real timestamp, not a missing value.
        expect(items[2].sourceExternalId).toBe('lever-padded');
        expect(items[2].title).toBe('  Padded Title  ');
        expect(items[2].locations).toEqual([]);
        expect(items[2].employmentTypes).toEqual([]);
        expect(items[2].experienceLevel).toBeNull();
        expect(items[2].publishedAt).toBe('1970-01-01T00:00:00.000Z');
    });

    it('reads location/commitment/seniority only from non-empty string categories', async () => {
        const { ctx } = makeContext([
            posting({ categories: { location: ' Remote ', commitment: '', seniority: '  ' } }),
            posting({ categories: null }),
            posting({ categories: ['Bengaluru'] }),
        ]);

        const items = await leverConnector.fetchItems(ctx);

        expect(items[0].locations).toEqual(['Remote']);
        expect(items[0].employmentTypes).toEqual([]);
        expect(items[0].experienceLevel).toBeNull();
        expect(items[1].locations).toEqual([]);
        expect(items[1].employmentTypes).toEqual([]);
        expect(items[1].experienceLevel).toBeNull();
        expect(items[2].locations).toEqual([]);
        expect(items[2].employmentTypes).toEqual([]);
        expect(items[2].experienceLevel).toBeNull();
    });

    it('preserves posting order', async () => {
        const { ctx } = makeContext([
            posting({ id: 'a', text: 'First' }),
            posting({ id: 'b', text: 'Second' }),
        ]);

        const items = await leverConnector.fetchItems(ctx);

        expect(items.map((item) => item.title)).toEqual(['First', 'Second']);
        expect(items.map((item) => item.sourceExternalId)).toEqual(['a', 'b']);
    });

    it.each([
        ['an object payload', {}],
        ['an object with a postings key', { postings: [posting()] }],
        ['an empty array payload', []],
        ['a null payload', null],
        ['a string payload', 'not an object'],
        ['a number payload', 42],
        ['a boolean payload', true],
    ])('returns [] for %s', async (_label, payload) => {
        const { ctx } = makeContext(payload);

        await expect(leverConnector.fetchItems(ctx)).resolves.toEqual([]);
    });

    it('maps string/number/boolean elements to mostly-empty RawItems exactly as before (they box harmlessly)', async () => {
        const { ctx } = makeContext(['string', 42, true]);

        const items = await leverConnector.fetchItems(ctx);

        const emptyItem = (raw: unknown) => ({
            sourceExternalId: null,
            title: '',
            company: '',
            sourceLink: null,
            applyLink: null,
            description: null,
            locations: [],
            employmentTypes: [],
            experienceLevel: null,
            requiredSkills: [],
            allowedDegrees: [],
            allowedCourses: [],
            allowedSpecializations: [],
            allowedPassoutYears: [],
            closesAt: null,
            publishedAt: null,
            raw,
            reasonFlags: [],
        });
        expect(items).toEqual([emptyItem('string'), emptyItem(42), emptyItem(true)]);
    });

    it('propagates an HTTP failure as a readable error naming the host', async () => {
        const fetchImpl = vi.fn(async () => new Response('boom', { status: 500 }));
        const { ctx } = makeContext(null, {
            fetchImpl: fetchImpl as unknown as typeof fetch,
        });

        await expect(leverConnector.fetchItems(ctx)).rejects.toThrow(
            'Ingestion endpoint returned HTTP 500 (api.lever.co)',
        );
    });

    it('propagates a network failure as a readable error naming the host', async () => {
        const fetchImpl = vi.fn(async () => {
            throw new Error('socket hang up');
        });
        const { ctx } = makeContext(null, {
            fetchImpl: fetchImpl as unknown as typeof fetch,
        });

        await expect(leverConnector.fetchItems(ctx)).rejects.toThrow(
            'Could not reach ingestion endpoint (api.lever.co)',
        );
    });

    it('rejects an unsafe endpoint before any fetch', async () => {
        const { ctx, fetchImpl } = makeContext([posting()], { endpoint: 'not-a-valid-url' });

        await expect(leverConnector.fetchItems(ctx)).rejects.toThrow(
            new UnsafeEndpointError('Ingestion endpoint is not a valid absolute URL'),
        );
        expect(fetchImpl).not.toHaveBeenCalled();
    });

    // Fix: null posting elements are skipped instead of crashing the whole
    // fetch reading `descriptionPlain`. String/number elements are NOT
    // skipped: they box harmlessly today and map to mostly-empty RawItems
    // (pinned above), so the guard is null/undefined-only to preserve that.
    // (undefined cannot arrive via JSON.parse -- it serializes to null --
    // but the guard covers it for direct payloads alike.)
    it('skips null posting elements, preserving order and the string/number element mapping', async () => {
        const first = posting({ id: 'first', text: 'First' });
        const second = posting({ id: 'second', text: 'Second' });
        const { ctx } = makeContext([null, first, 'string', 42, second]);

        const items = await leverConnector.fetchItems(ctx);

        expect(items.map((item) => item.title)).toEqual(['First', '', '', 'Second']);
        expect(items.map((item) => item.sourceExternalId)).toEqual([
            'first',
            null,
            null,
            'second',
        ]);
        expect(items.map((item) => item.raw)).toEqual([first, 'string', 42, second]);
    });
});