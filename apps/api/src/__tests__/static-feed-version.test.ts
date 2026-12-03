import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeedGeneratorService, StaticFeedService, StorageService } from '@fresherflow/feed';

process.env.REDIS_ENABLED = 'false';

// R2 and the DB are the only things replaced: the class under test is the real
// StaticFeedService (now shared with the worker), because the behaviour being
// pinned — which files it writes — lives in it. The methods are spied on the
// exported class objects, which is the same object the service calls internally.
const uploadToR2 = vi.fn(async () => undefined);

const uploadedKeys = () => uploadToR2.mock.calls.map((call) => call[0] as string);

describe('StaticFeedService version cache-buster', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        uploadToR2.mockClear();

        vi.spyOn(StorageService, 'getPublicRoot').mockReturnValue('/tmp/ff-feed-test');
        vi.spyOn(StorageService, 'ensureDirectoryExists').mockImplementation(() => undefined);
        vi.spyOn(StorageService, 'writeLocalFile').mockImplementation(() => undefined);
        vi.spyOn(StorageService, 'readLocalFile').mockReturnValue(null);
        vi.spyOn(StorageService, 'fetchFromR2').mockResolvedValue(null);
        vi.spyOn(StorageService, 'uploadToR2').mockImplementation(uploadToR2);
        vi.spyOn(FeedGeneratorService, 'loadCompanySlugMap').mockResolvedValue(undefined);
        vi.spyOn(FeedGeneratorService, 'mapFeedOpportunities').mockImplementation(
            ((rows: unknown[]) => rows) as never,
        );
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('bumps the feed version when it uploads a single job shard', async () => {
        await StaticFeedService.uploadSingleJob({ id: 'opp-1', title: 'Engineer', company: 'Acme' });

        expect(uploadedKeys()).toContain('jobs/opp-1.json');
        // The web app requests jobs/<id>.json?v=<version>, and the edge answers
        // that URL from cache. Writing the shard without moving the version left
        // a published job invisible no matter how many caches were busted, which
        // is the defect this test exists to prevent from returning.
        expect(uploadedKeys()).toContain('meta/feed-version.json');
    });

    it('leaves the version to a refresh that is already scheduled', async () => {
        vi.useFakeTimers();
        const refreshSpy = vi.spyOn(StaticFeedService, 'refresh').mockResolvedValue(undefined);

        StaticFeedService.scheduleRefresh();
        await StaticFeedService.uploadSingleJob({ id: 'opp-2', title: 'Engineer', company: 'Acme' });

        // One bump per burst: the pending refresh bumps seconds later, and two
        // bumps in a row only churn cache keys.
        expect(uploadedKeys()).toContain('jobs/opp-2.json');
        expect(uploadedKeys()).not.toContain('meta/feed-version.json');

        // And the scheduled rebuild runs against the discovery feeds.
        await vi.advanceTimersByTimeAsync(5_100);
        expect(refreshSpy).toHaveBeenCalledWith('bootstrap');
    });
});
