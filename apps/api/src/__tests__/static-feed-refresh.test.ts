import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@fresherflow/database';
import { FeedGeneratorService, StaticFeedService, StorageService } from '@fresherflow/feed';
// Same source module the aliased feed package imports, so the spy applies.
import * as webRevalidation from '../../../../packages/feed/src/webRevalidation.service';

// The sitemap step refuses to run against an empty or local origin. Set it so
// `refresh()` reaches the upload steps this test is about.
process.env.PUBLIC_FRONTEND_URL = 'https://fresherflow.in';

const uploadToR2 = vi.fn(async () => undefined);
const deleteFromR2 = vi.fn(async () => undefined);
const listR2Keys = vi.fn(async (prefix: string) => {
    if (prefix === 'jobs/') {
        return { keys: ['jobs/opp-1.json', 'jobs/stale.json'], truncated: false };
    }
    return { keys: [], truncated: false };
});

const governmentJob = {
    id: 'opp-1',
    slug: 'staff-nurse-opp-1',
    title: 'Staff Nurse',
    company: 'State Health Dept',
    companyWebsite: 'https://health.example.gov.in',
    sector: 'GOVERNMENT',
    status: 'PUBLISHED',
    deletedAt: null,
    expiredAt: null,
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    postedAt: new Date(),
    updatedAt: new Date(),
    locations: ['Hyderabad'],
    requiredSkills: [],
    allowedPassoutYears: [],
};

let opportunityRows: Record<string, unknown>[] = [governmentJob];

const uploadedKeys = () => uploadToR2.mock.calls.map((call) => call[0] as string);

describe('StaticFeedService.refresh — automatic publication', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        uploadToR2.mockClear();
        deleteFromR2.mockClear();
        listR2Keys.mockClear();
        opportunityRows = [governmentJob];

        vi.spyOn(prisma.opportunity, 'findMany').mockImplementation(
            (async () => opportunityRows) as never,
        );
        vi.spyOn(StorageService, 'getPublicRoot').mockReturnValue('/tmp/ff-feed-refresh-test');
        vi.spyOn(StorageService, 'ensureDirectoryExists').mockImplementation(() => undefined);
        vi.spyOn(StorageService, 'writeLocalFile').mockImplementation(() => undefined);
        vi.spyOn(StorageService, 'readLocalFile').mockReturnValue(null);
        vi.spyOn(StorageService, 'fetchFromR2').mockResolvedValue(null);
        vi.spyOn(StorageService, 'uploadToR2').mockImplementation(uploadToR2);
        vi.spyOn(StorageService, 'deleteFromR2').mockImplementation(deleteFromR2);
        vi.spyOn(StorageService, 'listR2Keys').mockImplementation(listR2Keys);

        vi.spyOn(webRevalidation, 'notifyWebFeedChanged').mockResolvedValue(undefined);

        vi.spyOn(FeedGeneratorService, 'loadCompanySlugMap').mockResolvedValue(undefined);
        // Run the operation the service passes in, like the real retry wrapper.
        vi.spyOn(FeedGeneratorService, 'withDbRetry').mockImplementation(
            ((operation: () => Promise<unknown>) => operation()) as never,
        );
        vi.spyOn(FeedGeneratorService, 'getFeedSelectFields').mockReturnValue({});
        vi.spyOn(FeedGeneratorService, 'mapFeedOpportunities').mockImplementation(
            ((rows: Record<string, unknown>[]) => rows) as never,
        );
        vi.spyOn(FeedGeneratorService, 'projectFeedIndex').mockImplementation(
            ((rows: Record<string, unknown>[]) => rows) as never,
        );
        vi.spyOn(FeedGeneratorService, 'slugify').mockImplementation(
            (value: string) => String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        );
        vi.spyOn(FeedGeneratorService, 'getCompanySlug').mockImplementation(
            (name: string) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        );
        vi.spyOn(FeedGeneratorService, 'generateStats').mockResolvedValue({ total: 1 } as never);
        // Step 14 uploads this artifact. Without it the rebuild now throws (it
        // used to swallow the failure and bump the version anyway), so the mock
        // has to implement every artifact the tested target regenerates.
        vi.spyOn(FeedGeneratorService, 'generateCompaniesMetadata').mockResolvedValue([
            { name: 'State Health Dept', url: null, logo_url: null, slug: 'state-health-dept' },
        ] as never);
        vi.spyOn(FeedGeneratorService, 'generateTakenUsernames').mockResolvedValue([]);
        vi.spyOn(FeedGeneratorService, 'generateResourcesFeed').mockResolvedValue({ resources: [] } as never);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('rebuilds the government feed on the default bootstrap target', async () => {
        // `bootstrap` is what every add/edit/remove schedules. A government
        // listing used to be missing from that target, so /govt kept serving
        // the previous snapshot until an operator pressed "Regenerate all".
        await StaticFeedService.refresh('bootstrap');

        expect(uploadedKeys()).toContain('feeds/government-feed.json');
        expect(uploadedKeys()).toContain('feeds/bootstrap-feed.min.json');
    });

    it('bumps the feed version only after every artifact has been uploaded', async () => {
        await StaticFeedService.refresh('bootstrap');

        const keys = uploadedKeys();
        // The version is the cache key for every `?v=` URL, so publishing it
        // before the objects it names makes clients request a new URL that
        // still holds the previous content, cached for an hour at the edge.
        expect(keys[keys.length - 1]).toBe('meta/feed-version.json');
        expect(keys.filter((key) => key === 'meta/feed-version.json')).toHaveLength(1);
    });

    it('collects the per-job shard of a listing that is no longer live', async () => {
        await StaticFeedService.refresh('bootstrap');

        // `jobs/stale.json` was on the bucket but is not in the live set, so a
        // deleted or archived job must stop resolving from the CDN.
        expect(deleteFromR2).toHaveBeenCalledWith('jobs/stale.json');
        expect(deleteFromR2).not.toHaveBeenCalledWith('jobs/opp-1.json');
    });

    it('keeps swept and expired jobs out of the sitemap', async () => {
        const now = Date.now();
        const live = {
            ...governmentJob,
            id: 'live-1',
            slug: 'live-software-engineer',
            sector: 'PRIVATE',
            expiresAt: new Date(now + 7 * 24 * 60 * 60 * 1000),
        };
        // Inside the 45-day grace window for the expired feed, but the
        // sitemap lists live pages only, so it must drop this one too.
        const recentlyExpired = {
            ...governmentJob,
            id: 'grace-1',
            slug: 'grace-database-admin',
            sector: 'PRIVATE',
            expiresAt: new Date(now - 24 * 60 * 60 * 1000),
        };
        // Archived by the sweeper (`expiredAt`) with no `expiresAt` at all.
        // The live feed drops it and its job shard is collected, so the
        // sitemap must drop it too instead of advertising a URL that 500s.
        const swept = {
            ...governmentJob,
            id: 'swept-1',
            slug: 'swept-old-analyst',
            sector: 'PRIVATE',
            expiresAt: null,
            expiredAt: new Date(now - 2 * 24 * 60 * 60 * 1000),
        };
        // Expired well past the grace window.
        const longExpired = {
            ...governmentJob,
            id: 'old-1',
            slug: 'old-data-entry',
            sector: 'PRIVATE',
            expiresAt: new Date(now - 90 * 24 * 60 * 60 * 1000),
        };

        // Govt rows: one live, one inside the grace window. The govt
        // sitemap must list only the live one (P1-6) even though the
        // grace row's detail page still renders from the expired feed.
        const liveGovt = {
            ...governmentJob,
            id: 'live-govt-1',
            slug: 'live-govt-nurse',
            expiresAt: new Date(now + 7 * 24 * 60 * 60 * 1000),
        };
        const graceGovt = {
            ...governmentJob,
            id: 'grace-govt-1',
            slug: 'grace-govt-nurse',
            expiresAt: new Date(now - 24 * 60 * 60 * 1000),
        };

        opportunityRows = [live, recentlyExpired, swept, longExpired, liveGovt, graceGovt];

        await StaticFeedService.refresh('bootstrap');

        const sitemapCall = uploadToR2.mock.calls.find(
            (call) => call[0] === 'sitemaps/sitemap-jobs.xml',
        );
        expect(sitemapCall).toBeDefined();
        const xml = String(sitemapCall?.[1]);

        expect(xml).toContain('/jobs/live-software-engineer');
        expect(xml).not.toContain('/jobs/grace-database-admin');
        expect(xml).not.toContain('/jobs/swept-old-analyst');
        expect(xml).not.toContain('/jobs/old-data-entry');

        const govtSitemapCall = uploadToR2.mock.calls.find(
            (call) => call[0] === 'sitemaps/sitemap-govt.xml',
        );
        expect(govtSitemapCall).toBeDefined();
        const govtXml = String(govtSitemapCall?.[1]);
        expect(govtXml).toContain('/govt/live-govt-nurse');
        expect(govtXml).not.toContain('/govt/grace-govt-nurse');
    });
});
