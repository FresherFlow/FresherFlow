import type { Metadata } from 'next';
import { toOpportunityCardDTO, type FeedOpportunityRow, type Opportunity } from '@fresherflow/types';
import CategoryPage from '@/features/jobs/components/CategoryPage';
import type { CategoryFeedType } from '@/features/jobs/utils/walkinMapUtils';
import { isGovernmentOpportunity } from '@/features/jobs/utils/walkinMapUtils';
import { fetchFeedIndex, fetchGovernmentFeed } from '@/lib/api/feedServer';
import { FEED_PAGE_SIZE } from '@/lib/utils/feedPageSize';
import { startRouteTrace } from '@/lib/routeMetrics';

/**
 * Shared server-side plumbing for the public category pages
 * (jobs/full-time, jobs/part-time, jobs/internships, jobs/remote, drives,
 * drives/off-campus, drives/walk-in, govt).
 *
 * Each route file is only a declaration -- metadata, a feed matcher, and this
 * renderer/loader -- so the fetch -> filter -> slice -> map-to-card-DTO
 * sequence and the metadata shape live in exactly one place.
 *
 * Cache policy: these pages carry no ISR timer (revalidate = false in each
 * route file). Freshness arrives through the tagged feed reads below; see
 * lib/api/feedCache.ts. DECISIONS.md section 6 also forbids a numeric
 * revalidate on a public route.
 */

export interface CategoryInitialData {
    opportunities: FeedOpportunityRow[];
    total: number;
    cachedAt: number;
}

export interface CategoryMetadataInput {
    title: string;
    description: string;
    /** Open Graph / Twitter description; defaults to description. */
    socialDescription?: string;
    canonical: string;
    imageAlt: string;
}

/** The metadata shape every category page carried by hand. */
export function buildCategoryMetadata({ title, description, socialDescription, canonical, imageAlt }: CategoryMetadataInput): Metadata {
    const social = socialDescription ?? description;
    return {
        title,
        description,
        alternates: {
            canonical,
        },
        openGraph: {
            title,
            description: social,
            type: 'website',
            images: [
                {
                    url: '/main.png',
                    width: 1200,
                    height: 630,
                    alt: imageAlt,
                },
            ],
        },
        twitter: {
            card: 'summary_large_image',
            title,
            description: social,
            images: ['/main.png'],
        },
    };
}

function toInitialData(opportunities: Opportunity[], total: number, generatedAt: string | number): CategoryInitialData {
    return {
        opportunities: opportunities.slice(0, FEED_PAGE_SIZE).map(toOpportunityCardDTO),
        total,
        cachedAt: new Date(generatedAt).getTime(),
    };
}

/**
 * Filtered category pages: read the feed index, keep the rows the page's
 * matcher accepts, and hand CategoryPage the first FEED_PAGE_SIZE cards.
 * Zero matches yield null (the page renders its empty state), exactly as
 * the per-page implementations did.
 */
export async function loadFilteredCategoryData(matches: (opp: Opportunity) => boolean): Promise<CategoryInitialData | null> {
    const feed = await fetchFeedIndex();
    const opps = (feed?.opportunities || []).filter(matches);
    if (!opps.length) return null;
    return toInitialData(opps, opps.length, feed?.generatedAt || Date.now());
}

/**
 * Walk-in page data: deliberately unfiltered -- WalkInsClient (the event
 * board) does its own classification -- and total is the feed's own count.
 */
export async function loadWalkInCategoryData(): Promise<CategoryInitialData | null> {
    // Tracked + bounded read: the feed-index tag lets a publish bust this
    // page immediately, and the bound lets it pick the change up on its own
    // when the publish webhook never arrives.
    const bootstrapData = await fetchFeedIndex();
    if (!bootstrapData) return null;
    return toInitialData(bootstrapData.opportunities, bootstrapData.count, bootstrapData.generatedAt);
}

/**
 * Government page data: dedicated government feed first, feed-index filtered
 * to government rows as fallback. Unlike the filtered pages, a present-but-
 * empty feed still yields initialData (with total 0), as before.
 */
export async function loadGovernmentCategoryData(): Promise<CategoryInitialData | null> {
    // Prerendered route: the sample measures generation, not a cached hit.
    const trace = startRouteTrace('/govt');

    let govtData = await fetchGovernmentFeed();
    if (!govtData || !govtData.opportunities || govtData.opportunities.length === 0) {
        // Lightweight feed-index fallback (governmentJobDetails included in index fields)
        const feedIndexData = await fetchFeedIndex();
        if (feedIndexData && feedIndexData.opportunities) {
            const govtOpps = feedIndexData.opportunities.filter((o) => isGovernmentOpportunity(o));
            govtData = {
                opportunities: govtOpps,
                count: govtOpps.length,
                generatedAt: feedIndexData.generatedAt,
            };
        }
    }

    const initialData = govtData
        ? toInitialData(govtData.opportunities, govtData.opportunities.length, govtData.generatedAt || Date.now())
        : null;

    trace.end('200');

    return initialData;
}

/** Shared renderer for the filtered CategoryPage routes. */
export async function CategoryFeedPage({ type, matches }: { type: CategoryFeedType; matches: (opp: Opportunity) => boolean }) {
    const initialData = await loadFilteredCategoryData(matches);
    return <CategoryPage type={type} initialData={initialData} />;
}
