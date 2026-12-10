import { env, logger } from '@fresherflow/utils';

/**
 * Debounce state for the scheduled static-feed rebuild.
 *
 * Internal module behind the StaticFeedService facade; not exported from
 * the package index. The rebuild itself is injected by the facade as a
 * callback that calls StaticFeedService.refresh, so the facade's public
 * refresh method remains the seam callers and tests cross.
 */
let refreshTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Everyone waiting for the pending rebuild to land.
 *
 * The debounce means several callers share ONE rebuild, and the caller that
 * scheduled it last is the only one whose timer survives. Without this list
 * the earlier callers would wait forever, and "tell the web app the feed
 * moved" — which has to happen after the rebuild — would never be sent.
 */
let refreshWaiters: Array<() => void> = [];

export function hasScheduledStaticFeedRefresh(): boolean {
    return refreshTimer !== null;
}

/**
 * Schedules a debounced feed refresh.
 * Multiple calls within the debounce window collapse into one refresh.
 * Use this from all admin action routes (publish/delete/expire/reject/spam/bulk).
 * Direct refresh() is reserved for cron/manual triggers.
 *
 * The returned promise settles when the rebuild has finished — successfully
 * or not. It never rejects: a failed rebuild must not surface as an
 * unhandled rejection in a route that only wanted to schedule one.
 */
export function scheduleStaticFeedRefresh(
    target: string,
    runRefresh: (target: string) => Promise<void>,
): Promise<void> {
    return new Promise<void>((resolve) => {
        refreshWaiters.push(resolve);
        const debounceMs = parseInt(env.FEED_REFRESH_DEBOUNCE_MS || '5000', 10);
        if (refreshTimer) clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => {
            refreshTimer = null;
            const waiters = refreshWaiters;
            refreshWaiters = [];
            void runRefresh(target).then(
                () => {
                    waiters.forEach((notify) => notify());
                },
                (error: unknown) => {
                    logger.error('[StaticFeedService] Scheduled feed rebuild failed', {
                        target,
                        error: error instanceof Error ? error.message : String(error),
                    });
                    waiters.forEach((notify) => notify());
                },
            );
        }, debounceMs);
    });
}
