import { describe, expect, it, vi } from 'vitest';
import { IngestionSourceType, OpportunityCategory } from '@fresherflow/database';

// Unit tests for the Greenhouse ingestion connector
// (src/application/ingestion/connectors/greenhouse.ts).
//
// Seam under test: greenhouseConnector.fetchItems with an injected
// ctx.fetchImpl (the ConnectorContext seam the pipeline already uses).
// The real safeFetchJson guard runs around the fake fetch, so endpoint
// and HTTP-failure cases assert its actual messages. No network, no DB.

import { greenhouseConnector } from '../application/ingestion/connectors/greenhouse';
import { UnsafeEndpointError } from '../application/ingestion/safeFetch';
import type { ConnectorContext } from '../application/ingestion/types';

const ENDPOINT = 'https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true';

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
        sourceId: 'src-greenhouse-1',
        sourceType: IngestionSourceType.GREENHOUSE,
        endpoint: ENDPOINT,
        defaultCategory: OpportunityCategory.EMPLOYMENT,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        signal: new AbortController().signal,
        timeoutMs: 5_000,
        ...overrides,
    };
    return { ctx, fetchImpl };
}

function job(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        id: 123,
        title: 'Backend Engineer',
        absolute_url: 'https://boards.greenhouse.io/acme/jobs/123',
        location: 'Bengaluru, Karnataka, India',
        updated_at: '2025-01-15T10:00:00Z',
        content: '<p>Build things</p>',
        metadata: { name: 'Acme Corp' },
        ...overrides,
    };
}

describe('greenhouseConnector.fetchItems', () => {
    it('maps a full job onto a RawItem, stripping HTML content and reading company/salary from metadata', async () => {
        const raw = job({
            content: '<p>Build &amp; ship<br>Next&nbsp;line</p><p>Second &lt;para&gt;</p>',
            location: 'Bengaluru, Karnataka, India | Remote',
            metadata: { name: 'Acme Corp', salaryBand: 1200000 },
        });
        const { ctx, fetchImpl } = makeContext({ jobs: [raw], meta: { total: 1 } });

        const items = await greenhouseConnector.fetchItems(ctx);

        expect(greenhouseConnector.sourceType).toBe('GREENHOUSE');
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        expect(fetchImpl).toHaveBeenCalledWith(
            ENDPOINT,
            expect.objectContaining({ redirect: 'manual' }),
        );
        expect(items).toEqual([
            {
                sourceExternalId: '123',
                title: 'Backend Engineer',
                company: 'Acme Corp',
                sourceLink: 'https://boards.greenhouse.io/acme/jobs/123',
                applyLink: null,
                description: 'Build & ship\nNext line\n\nSecond <para>',
                locations: ['Bengaluru, Karnataka, India', 'Remote'],
                requiredSkills: [],
                allowedDegrees: [],
                allowedCourses: [],
                allowedSpecializations: [],
                allowedPassoutYears: [],
                closesAt: null,
                publishedAt: '2025-01-15T10:00:00Z',
                salaryMin: 1200000,
                salaryMax: null,
                raw,
                reasonFlags: [],
            },
        ]);
    });

    it('coalesces missing and wrongly-typed fields instead of throwing', async () => {
        const { ctx } = makeContext({
            jobs: [
                {},
                {
                    id: '456',
                    title: 42,
                    absolute_url: 99,
                    location: { name: 'Bengaluru' },
                    updated_at: 20250101,
                    content: 42,
                    metadata: 'not-an-object',
                },
                job({
                    id: '789',
                    title: '  Padded Title  ',
                    location: 42,
                    metadata: { name: 42 },
                }),
            ],
        });

        const items = await greenhouseConnector.fetchItems(ctx);

        expect(items[0]).toEqual(
            expect.objectContaining({
                sourceExternalId: null,
                title: '',
                company: '',
                sourceLink: null,
                applyLink: null,
                description: null,
                locations: [],
                publishedAt: null,
                salaryMin: null,
                salaryMax: null,
            }),
        );
        // String ids are not coerced (only numeric ids map); a non-string
        // location (Greenhouse's object shape included) yields no locations.
        expect(items[1]).toEqual(
            expect.objectContaining({
                sourceExternalId: null,
                title: '',
                company: '',
                sourceLink: null,
                description: null,
                locations: [],
                publishedAt: null,
                salaryMin: null,
            }),
        );
        // Title/company are passed through untrimmed, exactly as before.
        expect(items[2].sourceExternalId).toBeNull();
        expect(items[2].title).toBe('  Padded Title  ');
        expect(items[2].company).toBe('');
        expect(items[2].locations).toEqual([]);
    });

    it('sets salaryMin only when the first numeric-looking metadata value is a number', async () => {
        const { ctx } = makeContext({
            jobs: [
                job({ metadata: { name: 'Acme', band: '900000' } }),
                job({ metadata: { name: 'Acme', band: 900000, other: 1 } }),
                job({ metadata: { name: 'Acme' } }),
                job({ metadata: { salaryBand: 'not-a-number', floor: 500000 } }),
            ],
        });

        const items = await greenhouseConnector.fetchItems(ctx);

        // A numeric-string match stops the search but does not become a salary.
        expect(items.map((item) => item.salaryMin)).toEqual([null, 900000, null, 500000]);
        expect(items.map((item) => item.salaryMax)).toEqual([null, null, null, null]);
    });

    it('yields null for missing/non-string content and an empty string when content strips to empty', async () => {
        const { ctx } = makeContext({
            jobs: [
                job({ content: '' }),
                job({ content: 42 }),
                job({ content: '<p>  </p>' }),
                job({ content: undefined }),
            ],
        });

        const items = await greenhouseConnector.fetchItems(ctx);

        expect(items.map((item) => item.description)).toEqual([null, null, '', null]);
    });

    it('splits a string location on |, trimming and dropping empty segments', async () => {
        const { ctx } = makeContext({
            jobs: [
                job({ location: ' Bengaluru | Remote || ' }),
                job({ location: '   ' }),
                job({ location: '' }),
            ],
        });

        const items = await greenhouseConnector.fetchItems(ctx);

        expect(items[0].locations).toEqual(['Bengaluru', 'Remote']);
        expect(items[1].locations).toEqual([]);
        expect(items[2].locations).toEqual([]);
    });

    it('preserves job order', async () => {
        const { ctx } = makeContext({
            jobs: [
                job({ id: 1, title: 'First' }),
                job({ id: 2, title: 'Second' }),
            ],
        });

        const items = await greenhouseConnector.fetchItems(ctx);

        expect(items.map((item) => item.title)).toEqual(['First', 'Second']);
        expect(items.map((item) => item.sourceExternalId)).toEqual(['1', '2']);
    });

    it.each([
        ['an object without jobs', {}],
        ['an empty jobs array', { jobs: [] }],
        ['a null payload', null],
        ['a bare array payload', [{ title: 'x' }]],
        ['a string payload', 'not an object'],
        ['a number payload', 42],
    ])('returns [] for %s', async (_label, payload) => {
        const { ctx } = makeContext(payload);

        await expect(greenhouseConnector.fetchItems(ctx)).resolves.toEqual([]);
    });

    it('propagates an HTTP failure as a readable error naming the host', async () => {
        const fetchImpl = vi.fn(async () => new Response('boom', { status: 500 }));
        const { ctx } = makeContext(null, {
            fetchImpl: fetchImpl as unknown as typeof fetch,
        });

        await expect(greenhouseConnector.fetchItems(ctx)).rejects.toThrow(
            'Ingestion endpoint returned HTTP 500 (boards-api.greenhouse.io)',
        );
    });

    it('propagates a network failure as a readable error naming the host', async () => {
        const fetchImpl = vi.fn(async () => {
            throw new Error('socket hang up');
        });
        const { ctx } = makeContext(null, {
            fetchImpl: fetchImpl as unknown as typeof fetch,
        });

        await expect(greenhouseConnector.fetchItems(ctx)).rejects.toThrow(
            'Could not reach ingestion endpoint (boards-api.greenhouse.io)',
        );
    });

    it('rejects an unsafe endpoint before any fetch', async () => {
        const { ctx, fetchImpl } = makeContext(
            { jobs: [job()] },
            { endpoint: 'not-a-valid-url' },
        );

        await expect(greenhouseConnector.fetchItems(ctx)).rejects.toThrow(
            new UnsafeEndpointError('Ingestion endpoint is not a valid absolute URL'),
        );
        expect(fetchImpl).not.toHaveBeenCalled();
    });

    // Fix: non-array jobs must coalesce to [] instead of leaking a raw
    // TypeError ("jobs.map is not a function").
    it.each([
        ['a string jobs', { jobs: 'nope' }],
        ['an object jobs', { jobs: { title: 'not an array' } }],
        ['a number jobs', { jobs: 42 }],
        ['a boolean jobs', { jobs: true }],
    ])('returns [] for %s', async (_label, payload) => {
        const { ctx } = makeContext(payload);

        await expect(greenhouseConnector.fetchItems(ctx)).resolves.toEqual([]);
    });

    // Fix: null / non-object job elements are skipped; valid elements map
    // exactly as before, in order, instead of one bad item killing the
    // whole fetch with a TypeError reading `content`.
    it('skips null and non-object job elements, preserving order of valid jobs', async () => {
        const first = job({ id: 1, title: 'First' });
        const second = job({ id: 2, title: 'Second' });
        const { ctx } = makeContext({
            jobs: [null, first, 'string', 42, true, second],
        });

        const items = await greenhouseConnector.fetchItems(ctx);

        expect(items.map((item) => item.title)).toEqual(['First', 'Second']);
        expect(items.map((item) => item.sourceExternalId)).toEqual(['1', '2']);
        expect(items.map((item) => item.raw)).toEqual([first, second]);
    });
});