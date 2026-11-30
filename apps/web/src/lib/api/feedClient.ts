import type { BootstrapFeedResponse, FeedVersion } from './feedServer';

/**
 * Browser-side session cache for the post-paint feed hydration.
 * One request per scope per session; later calls resolve from memory.
 *
 * The mutable state is held in a single exported object so that feedServer.ts
 * (which owns the server-side fetchers) can update it after a network read.
 * Direct `let` bindings cannot be reassigned from an importing module under ES
 * module live-binding rules.
 */
export const clientFeedState: {
    version: FeedVersion | null;
    bootstrap: BootstrapFeedResponse | null;
} = {
    version: null,
    bootstrap: null,
};

const clientFullFeedRequests = new Map<string, Promise<BootstrapFeedResponse | null>>();

interface FeedPageResponse extends BootstrapFeedResponse {
    page?: number;
    limit?: number;
    nextPage?: number | null;
}

const CLIENT_PAGE_SIZE = 50;
const MAX_CLIENT_PAGES = 100;

/**
 * Browser-side loader for the remainder of a feed. Route components serialize
 * one page into the HTML (so view-source stays light); after paint the client
 * fetches the rest through the same-origin /api/public/feed proxy — the CDN
 * asset itself is signature-protected and sends no CORS headers to browsers.
 * One request per scope per session; later calls resolve from memory.
 * Never throws: resolves null when unavailable, so the page keeps its
 * server-rendered first page instead of failing.
 */
export function fetchFullFeedOnClient(scope: 'ALL' | 'GOVERNMENT' = 'ALL'): Promise<BootstrapFeedResponse | null> {
    const pending = clientFullFeedRequests.get(scope);
    if (pending) return pending;

    const request = (async () => {
        try {
            const opportunities: BootstrapFeedResponse['opportunities'] = [];
            let count = 0;
            let generatedAt = '';
            let page = 1;

            // The public proxy is paginated (max 50 per response). Walk it so
            // the feed still hydrates fully without any single anonymous
            // response carrying the whole dataset.
            for (; page <= MAX_CLIENT_PAGES; page += 1) {
                const res = await fetch(`/api/public/feed?type=${scope}&limit=${CLIENT_PAGE_SIZE}&page=${page}`);
                if (!res.ok) {
                    clientFullFeedRequests.delete(scope);
                    return null;
                }

                const data = await res.json() as FeedPageResponse;
                if (!data || !Array.isArray(data.opportunities)) {
                    clientFullFeedRequests.delete(scope);
                    return null;
                }
                if (page === 1 && data.opportunities.length === 0) {
                    clientFullFeedRequests.delete(scope);
                    return null;
                }

                opportunities.push(...data.opportunities);
                count = data.count ?? opportunities.length;
                generatedAt = data.generatedAt ?? '';

                if (data.nextPage == null || data.nextPage <= page) break;
                if (opportunities.length >= count) break;
            }

            return { opportunities, count, generatedAt };
        } catch (err) {
            console.warn('Client feed hydration failed:', err instanceof Error ? err.message : err);
            clientFullFeedRequests.delete(scope);
            return null;
        }
    })();

    clientFullFeedRequests.set(scope, request);
    return request;
}
