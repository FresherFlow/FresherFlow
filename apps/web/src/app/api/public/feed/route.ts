import { NextRequest, NextResponse } from 'next/server';
import { Sector } from '@fresherflow/types';
import { fetchFeedIndex, fetchGovernmentFeed, fetchBootstrapFeed, type BootstrapFeedResponse } from '@/lib/api/feedServer';
import { withRateLimit } from '@/lib/api/rateLimit';
import { startRouteTrace } from '@/lib/routeMetrics';

// The route itself is always rendered per request (force-dynamic) and its own
// response is edge-cacheable below. The INNER read is the part that used to be
// wrong: it fetched the feed untracked, so the Data Cache kept one snapshot
// forever and this proxy served the same stale payload no matter how fresh the
// CDN was. It is now a normal tracked + bounded read, so the body follows the
// feed version and the shared cache below can only make it staler by its own
// declared TTL.
export const revalidate = false;
export const dynamic = 'force-dynamic';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 50;

/** Strict positive integer, or null when the caller supplied something invalid. */
function parsePageParam(raw: string | null, fallback: number, max?: number): number | null {
    if (raw === null || raw.trim() === '') return fallback;
    if (!/^\d+$/.test(raw)) return null;
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < 1 || (max !== undefined && value > max)) return null;
    return value;
}

/**
 * GET /api/public/feed?type=ALL|GOVERNMENT&limit=1..50&page=1..N
 *
 * Same-origin feed delivery for the browser. Route components serialize only
 * the first page of jobs into the HTML (keeps view-source light), so the
 * client loads the rest here, after paint. The CDN asset is signature-protected
 * and sends no CORS headers to browsers, which is why this proxy exists:
 * the signature stays server-side and the response is edge-cacheable.
 *
 * GOVERNMENT selects the sector=GOVERNMENT feed (new taxonomy dimension);
 * everything else serves the main employment feed.
 */
async function servePublicFeed(request: NextRequest) {
    const trace = startRouteTrace('/api/public/feed');
    const { searchParams } = new URL(request.url);
    const requested = (searchParams.get('type') || 'ALL').toUpperCase();
    const isGovernment = requested === Sector.GOVERNMENT;
    const limit = parsePageParam(searchParams.get('limit'), DEFAULT_LIMIT, MAX_LIMIT);
    const page = parsePageParam(searchParams.get('page'), 1);

    if (limit === null || page === null) {
        trace.end('400');
        return NextResponse.json(
            { error: 'Invalid limit or page. limit must be 1-' + MAX_LIMIT + ', page must be >= 1.' },
            { status: 400 },
        );
    }

    try {
        let feed: BootstrapFeedResponse | null = null;

        if (isGovernment) {
            feed = await fetchGovernmentFeed();
        } else {
            // Use lightweight feed-index (faster, has all card-rendering fields)
            // Fall back to bootstrap only if index is unavailable
            feed = await fetchFeedIndex();
            if (!feed) {
                feed = await fetchBootstrapFeed();
            }
        }

        if (!feed) {
            trace.end('503');
            return NextResponse.json({ error: 'Feed unavailable' }, { status: 503 });
        }

        trace.end('200');

        // Slice before serialising: an anonymous request can never receive the
        // whole feed in one response, whatever it asks for.
        const total = feed.count ?? feed.opportunities.length;
        const start = (page - 1) * limit;
        const opportunities = feed.opportunities.slice(start, start + limit);
        const hasMore = start + opportunities.length < feed.opportunities.length;

        return NextResponse.json(
            {
                opportunities,
                count: total,
                page,
                limit,
                hasMore,
                nextPage: hasMore ? page + 1 : null,
                generatedAt: feed.generatedAt,
            },
            {
                headers: {
                    // Shared caches keep a fresh copy for 5 minutes and may serve
                    // one stale copy for at most another 5 minutes while they
                    // revalidate in the background. The previous 10-minute fresh
                    // window plus a 1-hour stale window let a published job stay
                    // invisible in the browser for over an hour.
                    'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=300',
                },
            }
        );
    } catch (error) {
        trace.end('503');
        console.error('[api/public/feed] Feed serving failed:', error);
        return NextResponse.json({ error: 'Feed unavailable' }, { status: 503 });
    }
}

export const GET = withRateLimit(servePublicFeed, { windowMs: 60_000, max: 60, keyPrefix: 'feed' });
