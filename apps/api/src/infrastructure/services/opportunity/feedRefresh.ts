import { logger } from '@fresherflow/utils';
import { enqueueFeedRefresh } from '@fresherflow/queue';

/**
 * Queue a feed rebuild for the worker.
 *
 * Hub and list pages are served from the R2 JSON feeds
 * (`feeds/bootstrap-feed.min.json`, `feeds/feed-index.json` and friends), and
 * only `StaticFeedService.refresh()` produces them. That rebuild reads the
 * whole live set and uploads the bootstrap feed, shards, sitemaps and hub
 * lists — CPU, memory and R2 work that must not compete with live requests.
 * It now runs on the `feed` queue (concurrency 1, Redis-locked) inside the
 * deployed worker.
 *
 * The API only enqueues: the publish/admin request never waits on a rebuild,
 * and a rebuild failure cannot fail the write that already landed. The worker
 * is the one place that announces the new snapshot to the web app, after the
 * upload, so there is no "tell the web before the file exists" race.
 *
 * Never rejects: the caller has already written and audited the change.
 */
export function scheduleDiscoveryFeedRefresh(target: string = 'bootstrap'): Promise<void> {
    return enqueueFeedRefresh('schedule', target).catch((error: unknown) => {
        logger.error('[feedRefresh] Failed to enqueue a discovery feed rebuild', {
            target,
            error: error instanceof Error ? error.message : String(error),
        });
    });
}

/**
 * Backwards-compatible name for callers that used to chain the web
 * announcement onto the rebuild. Announcement is now the worker's job, after
 * it has uploaded the new snapshot.
 */
export function refreshFeedsAndAnnounce(
    reason: string,
    target: string = 'bootstrap',
): Promise<void> {
    return enqueueFeedRefresh(reason, target).catch((error: unknown) => {
        logger.error('[feedRefresh] Failed to enqueue a feed rebuild', {
            reason,
            target,
            error: error instanceof Error ? error.message : String(error),
        });
    });
}
