import { describe, expect, it, vi } from 'vitest';
import { IngestionSourceType, OpportunityCategory } from '@fresherflow/database';

// Unit tests for the Workday ingestion connector
// (src/application/ingestion/connectors/workday.ts).
//
// Seam under test: workdayConnector.fetchItems with an injected
// ctx.fetchImpl (the ConnectorContext seam the pipeline already uses).
// The real safeFetchJson guard runs around the fake fetch, so endpoint
// and HTTP-failure cases assert its actual messages. No network, no DB.
// The highest-risk behaviour pinned here is the identity mapping:
// externalPath is the stable (sourceId, sourceExternalId) key, so a
// regression there silently dedupes wrong or breaks every Workday link.

import { workdayConnector } from '../application/ingestion/connectors/workday';
import { UnsafeEndpointError } from '../application/ingestion/safeFetch';
import type { ConnectorContext } from '../application/ingestion/types';

const ENDPOINT = 'https://acme.wd1.myworkdayjobs.com/wday/cxs/acme/Careers/jobs';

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
        sourceId: 'src-workday-1',
        sourceType: IngestionSourceType.WORKDAY,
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
        title: 'Backend Engineer',
        externalPath: '/job/1-Backend-Engineer',
        locationsText: 'Bengaluru',
        postedOn: '2025-01-15',
        timeType: 'Full_Time',
        ...overrides,
    };
}

describe('workdayConnector.fetchItems', () => {
    it('maps a full posting onto a RawItem, trimming fields and building the source link from the board origin', async () => {
        const raw = posting({
            title: '  Senior Backend Engineer  ',
            externalPath: '  /job/123-Senior-Backend-Engineer  ',
            locationsText: 'Bengaluru | Remote; Hyderabad',
            postedOn: ' 2025-01-15 ',
            timeType: ' Full_Time ',
            jobDescriptionInfo:
                '<p>Build &amp; ship<br>Next&nbsp;line</p><ul><li>One</li><li>Two</li></ul>',
            bulletFields: ['ignored bullet'],
        });
        const { ctx, fetchImpl } = makeContext({ jobPostings: [raw], total: 1 });

        const items = await workdayConnector.fetchItems(ctx);

        expect(workdayConnector.sourceType).toBe('WORKDAY');
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        expect(fetchImpl).toHaveBeenCalledWith(
            ENDPOINT,
            expect.objectContaining({ redirect: 'manual' }),
        );
        expect(items).toEqual([
            {
                sourceExternalId: '/job/123-Senior-Backend-Engineer',
                title: 'Senior Backend Engineer',
                company: 'acme',
                sourceLink: 'https://acme.wd1.myworkdayjobs.com/job/123-Senior-Backend-Engineer',
                applyLink: null,
                description: 'Build & ship\nNext line\n\nOne\nTwo',
                locations: ['Bengaluru', 'Remote', 'Hyderabad'],
                employmentTypes: ['Full_Time'],
                requiredSkills: [],
                allowedDegrees: [],
                allowedCourses: [],
                allowedSpecializations: [],
                allowedPassoutYears: [],
                closesAt: null,
                publishedAt: '2025-01-15',
                raw,
                reasonFlags: [],
            },
        ]);
    });

    it('joins object jobDescriptionInfo sections with Summary/Requirements headings and strips HTML entities', async () => {
        const { ctx } = makeContext({
            jobPostings: [
                posting({
                    jobDescriptionInfo: {
                        jobDescription: '<p>Main role.</p>',
                        jobSummary: 'Summary text',
                        jobRequirements: '<p>Req &lt;one&gt; &quot;today&quot; &#39;now&#39;</p>',
                        somethingElse: 'ignored',
                    },
                }),
            ],
        });

        const [item] = await workdayConnector.fetchItems(ctx);

        expect(item.description).toBe(
            'Main role.\n\nSummary\nSummary text\n\nRequirements\nReq <one> "today" \'now\'',
        );
    });

    it('skips blank and non-string object description sections', async () => {
        const { ctx } = makeContext({
            jobPostings: [
                posting({
                    jobDescriptionInfo: {
                        jobDescription: '   ',
                        jobSummary: 42,
                        jobRequirements: '<b>Only req</b>',
                    },
                    bulletFields: ['bullet that must not win'],
                }),
            ],
        });

        const [item] = await workdayConnector.fetchItems(ctx);

        expect(item.description).toBe('Requirements\nOnly req');
    });

    it('falls back to bulletFields when no description info exists, stripping HTML and dropping blank/non-string bullets', async () => {
        const { ctx } = makeContext({
            jobPostings: [
                posting({
                    bulletFields: [' <p>Fast-paced</p> ', '', '   ', 42, null, 'Team &amp; culture'],
                }),
            ],
        });

        const [item] = await workdayConnector.fetchItems(ctx);

        expect(item.description).toBe('Fast-paced\nTeam & culture');
    });

    it('falls back to bulletFields when a string description strips to empty or an object description has no usable sections', async () => {
        const { ctx } = makeContext({
            jobPostings: [
                posting({ jobDescriptionInfo: '<p>  </p>', bulletFields: ['<li>Fallback</li>'] }),
                posting({
                    jobDescriptionInfo: { jobDescription: ' ', jobSummary: null },
                    bulletFields: ['Second fallback'],
                }),
                posting({ jobDescriptionInfo: 123, bulletFields: ['Third fallback'] }),
            ],
        });

        const items = await workdayConnector.fetchItems(ctx);

        expect(items.map((item) => item.description)).toEqual([
            'Fallback',
            'Second fallback',
            'Third fallback',
        ]);
    });

    it('prefers description info over bulletFields', async () => {
        const { ctx } = makeContext({
            jobPostings: [
                posting({ jobDescriptionInfo: 'Real description', bulletFields: ['Bullet'] }),
            ],
        });

        const [item] = await workdayConnector.fetchItems(ctx);

        expect(item.description).toBe('Real description');
    });

    it('yields a null description when no description source yields text', async () => {
        const { ctx } = makeContext({
            jobPostings: [
                posting(),
                posting({ bulletFields: 'not-an-array' }),
                posting({ bulletFields: [] }),
                posting({ jobDescriptionInfo: { jobDescription: '  ' } }),
            ],
        });

        const items = await workdayConnector.fetchItems(ctx);

        expect(items.map((item) => item.description)).toEqual([null, null, null, null]);
    });

    it('coalesces missing and wrongly-typed fields instead of throwing', async () => {
        const { ctx } = makeContext({
            jobPostings: [
                {},
                {
                    title: 42,
                    externalPath: 123,
                    locationsText: 99,
                    postedOn: 20250101,
                    timeType: true,
                },
                posting({ externalPath: '   ', title: null }),
            ],
        });

        const items = await workdayConnector.fetchItems(ctx);

        expect(items[0]).toEqual(
            expect.objectContaining({
                sourceExternalId: null,
                title: '',
                company: 'acme',
                sourceLink: null,
                applyLink: null,
                description: null,
                locations: [],
                employmentTypes: [],
                publishedAt: null,
            }),
        );
        expect(items[1]).toEqual(
            expect.objectContaining({
                sourceExternalId: null,
                title: '',
                sourceLink: null,
                locations: [],
                employmentTypes: [],
                publishedAt: null,
            }),
        );
        // Whitespace-only externalPath is no identity and no link.
        expect(items[2].sourceExternalId).toBeNull();
        expect(items[2].sourceLink).toBeNull();
        expect(items[2].title).toBe('');
    });

    it('splits locationsText on | and ;, trimming and dropping empty segments', async () => {
        const { ctx } = makeContext({
            jobPostings: [
                posting({ locationsText: ' Bengaluru | Remote ;Hyderabad|| ' }),
                posting({ locationsText: '   ' }),
            ],
        });

        const items = await workdayConnector.fetchItems(ctx);

        expect(items[0].locations).toEqual(['Bengaluru', 'Remote', 'Hyderabad']);
        expect(items[1].locations).toEqual([]);
    });

    it('preserves posting order', async () => {
        const { ctx } = makeContext({
            jobPostings: [
                posting({ title: 'First', externalPath: '/job/1' }),
                posting({ title: 'Second', externalPath: '/job/2' }),
            ],
        });

        const items = await workdayConnector.fetchItems(ctx);

        expect(items.map((item) => item.title)).toEqual(['First', 'Second']);
        expect(items.map((item) => item.sourceExternalId)).toEqual(['/job/1', '/job/2']);
    });

    it('derives the company from the tenant host segment, empty for a wday-first host', async () => {
        const cases: Array<[string, string]> = [
            ['https://acme.wd1.myworkdayjobs.com/wday/cxs/acme/Careers/jobs', 'acme'],
            ['https://wday.myworkdayjobs.com/wday/cxs/x/y/jobs', ''],
            ['https://EXAMPLE.com/jobs', 'example'],
        ];

        for (const [endpoint, company] of cases) {
            const { ctx } = makeContext({ jobPostings: [posting()] }, { endpoint });
            const [item] = await workdayConnector.fetchItems(ctx);
            expect(item.company).toBe(company);
        }
    });

    it.each([
        ['an object without jobPostings', {}],
        ['an empty jobPostings array', { jobPostings: [] }],
        ['a null payload', null],
        ['a bare array payload', [{ title: 'x' }]],
        ['a string payload', 'not an object'],
    ])('returns [] for %s', async (_label, payload) => {
        const { ctx } = makeContext(payload);

        await expect(workdayConnector.fetchItems(ctx)).resolves.toEqual([]);
    });

    it('propagates an HTTP failure as a readable error naming the host', async () => {
        const fetchImpl = vi.fn(async () => new Response('boom', { status: 500 }));
        const { ctx } = makeContext(null, {
            fetchImpl: fetchImpl as unknown as typeof fetch,
        });

        await expect(workdayConnector.fetchItems(ctx)).rejects.toThrow(
            'Ingestion endpoint returned HTTP 500 (acme.wd1.myworkdayjobs.com)',
        );
    });

    it('propagates a network failure as a readable error naming the host', async () => {
        const fetchImpl = vi.fn(async () => {
            throw new Error('socket hang up');
        });
        const { ctx } = makeContext(null, {
            fetchImpl: fetchImpl as unknown as typeof fetch,
        });

        await expect(workdayConnector.fetchItems(ctx)).rejects.toThrow(
            'Could not reach ingestion endpoint (acme.wd1.myworkdayjobs.com)',
        );
    });

    it('rejects an unsafe endpoint before any fetch', async () => {
        const { ctx, fetchImpl } = makeContext(
            { jobPostings: [posting()] },
            { endpoint: 'not-a-valid-url' },
        );

        await expect(workdayConnector.fetchItems(ctx)).rejects.toThrow(
            new UnsafeEndpointError('Ingestion endpoint is not a valid absolute URL'),
        );
        expect(fetchImpl).not.toHaveBeenCalled();
    });

    // Fix: BUG 1 — non-array jobPostings must coalesce to [] instead of
    // leaking a raw TypeError ("postings.map is not a function").
    it.each([
        ['a string jobPostings', { jobPostings: 'nope' }],
        ['an object jobPostings', { jobPostings: { title: 'not an array' } }],
        ['a number jobPostings', { jobPostings: 42 }],
    ])('returns [] for %s', async (_label, payload) => {
        const { ctx } = makeContext(payload);

        await expect(workdayConnector.fetchItems(ctx)).resolves.toEqual([]);
    });

    // Fix: BUG 2 — null / non-object posting elements are skipped; valid
    // elements map exactly as before, in order, instead of one bad item
    // killing the whole fetch with a TypeError.
    it('skips null and non-object posting elements, preserving order of valid postings', async () => {
        const first = posting({ title: 'First', externalPath: '/job/1' });
        const second = posting({ title: 'Second', externalPath: '/job/2' });
        const { ctx } = makeContext({
            jobPostings: [null, first, 'string', 42, second],
        });

        const items = await workdayConnector.fetchItems(ctx);

        expect(items.map((item) => item.title)).toEqual(['First', 'Second']);
        expect(items.map((item) => item.sourceExternalId)).toEqual(['/job/1', '/job/2']);
        expect(items.map((item) => item.raw)).toEqual([first, second]);
    });

    // Fix: BUG 3 — externalPath without a leading slash must still join to
    // the board origin with exactly one slash (no "hostjob/9" run-on).
    // sourceExternalId stays the trimmed externalPath exactly as before.
    it('joins an externalPath without a leading slash to the board origin with a single slash', async () => {
        const { ctx } = makeContext({
            jobPostings: [posting({ externalPath: 'job/9' })],
        });

        const [item] = await workdayConnector.fetchItems(ctx);

        expect(item.sourceExternalId).toBe('job/9');
        expect(item.sourceLink).toBe('https://acme.wd1.myworkdayjobs.com/job/9');
    });

    // Fix: BUG 3 — externalPath with a leading slash joins unchanged
    // (no double slash); already pinned by the full-posting test above.
    it('joins an externalPath with a leading slash without double-slashing', async () => {
        const { ctx } = makeContext({
            jobPostings: [posting({ externalPath: '/job/9' })],
        });

        const [item] = await workdayConnector.fetchItems(ctx);

        expect(item.sourceExternalId).toBe('/job/9');
        expect(item.sourceLink).toBe('https://acme.wd1.myworkdayjobs.com/job/9');
    });
});