import { SITE_URL } from '@/lib/utils/runtimeConfig';

/**
 * A production build prerenders every page from one machine, so a feed source
 * that is down fails identically a few hundred times — one `fetch failed` line
 * per page per worker — and the one fact that matters is buried in the noise:
 *
 *   FEED_SOURCE=db points at http://localhost:5000 and nothing is listening.
 *
 * During a build, log each distinct failure once instead of once per page.
 * Runtime is deliberately unchanged: there an outage has to keep logging every
 * occurrence, because the operator has no other signal.
 */
const SUPPRESS_REPEATED_FEED_FAILURES = process.env.NEXT_PHASE === 'phase-production-build';
const FEED_FAILURES_LOGGED = new Set<string>();

function logFeedFailure(label: string, err: unknown): void {
    if (SUPPRESS_REPEATED_FEED_FAILURES && FEED_FAILURES_LOGGED.has(label)) return;
    FEED_FAILURES_LOGGED.add(label);
    console.warn(label, err instanceof Error ? err.message : err);
}

function cancelResponseBody(res: Response | null | undefined): void {
    if (!res) return;
    try {
        if (res.body) {
            void res.body.cancel().catch(() => {});
        } else {
            void res.arrayBuffer().catch(() => {});
        }
    } catch {
        // ignore stream cleanup error
    }
}

/**
 * Returns the CDN fetch timeout in ms.
 * During production build, Next.js renders all generateStaticParams pages
 * concurrently from one machine — this saturates CDN connections and 3.5s
 * is too short. At runtime, 3.5s fast-fails bots hitting non-existent slugs.
 */
function getCDNTimeout(): number {
    return process.env.NEXT_PHASE === 'phase-production-build' ? 12000 : 3500;
}

/**
 * Generates correct fetch options for the static CDN.
 */
type CDNFetchOptions = RequestInit & {
    next?: {
        revalidate?: false | number;
        tags?: string[];
    };
};

function getCDNFetchOptions(options: CDNFetchOptions = {}): CDNFetchOptions {
    const headers = new Headers(options.headers || {});
    headers.set('Origin', SITE_URL);
    return {
        ...options,
        headers,
    };
}

/**
 * Feed cache policy for `next.revalidate`.
 *
 * Feed reads carry the DECISIONS.md D-5 five-minute TTL. Freshness used to be
 * event-driven only (rebuild, then /api/revalidate marks tags stale), but that
 * webhook does not deliver in production: verified Dec 2026, pages still served
 * cached HITs minutes after a rebuild and its announcement. The TTL is the
 * guarantee; tag busts remain as an opportunistic early refresh when they land.
 *
 * A numeric bound here is NOT a small cache tweak. Next takes the LOWEST
 * revalidate found on a route as the route's ISR period (see `patch-fetch`:
 * the store keeps the minimum, and the collected value becomes the page's
 * revalidate), so one `revalidate: 60` on this fetch puts every page that
 * reads it on a 60-second timer. Each tick is a full render, and these
 * renders are expensive (feed index, companies metadata, an opportunity
 * shard, Firebase). That is the machine that exhausted the Vercel plan.
 *
 * - CDN mode: `300`. The URL is version-addressed AND the read is tagged, so a
 *   delivered bust still refreshes early; the TTL bounds staleness when it is not.
 * - DB mode: also `300`, for the same reason. Every public route carries the
 *   matching `revalidate = 300`, so this fetch timer and the route ISR period agree.
 */
/**
 * The version manifest carries the same D-5 TTL.
 *
 * This read is the one thing that is NOT version-addressed, so it is the read
 * a stale site depends on. It stays tagged (`feed-version`) so a delivered
 * bust refreshes it immediately, and the 300s bound re-reads the live manifest
 * when no bust arrives. Untracked (the old `cache: 'force-cache'` without a
 * tag) is the failure mode that pinned the site to one snapshot for eight days.
 */
const FEED_VERSION_REVALIDATE_SECONDS: false | number = 300;

/**
 * How long a feed body may be served from the Next Data Cache in CDN mode.
 *
 * `300` (DECISIONS D-5): the body is version-addressed and tagged, so a
 * delivered bust refreshes early; the TTL bounds how long a missed webhook
 * can leave a page stale. Pages render at most once per visitor per window
 * after expiry (stale-while-revalidate), not once per hit.
 */
function feedRevalidate(): false | number {
    return 300;
}

export {
    cancelResponseBody,
    logFeedFailure,
    getCDNTimeout,
    getCDNFetchOptions,
    type CDNFetchOptions,
    FEED_VERSION_REVALIDATE_SECONDS,
    feedRevalidate,
};
