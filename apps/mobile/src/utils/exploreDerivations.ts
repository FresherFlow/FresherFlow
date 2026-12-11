import Fuse from 'fuse.js';
import {
    Opportunity,
    Profile,
    WorkMode,
} from '@fresherflow/types';
import { calculateOpportunityMatch } from '@fresherflow/utils';
import {
    FeedType,
    JobSignalSets,
    applyBehavioralBoosts,
    isGovernmentOpportunity,
    matchesFeedType,
    matchesPassoutYear,
} from '@/utils/taxonomy';
import { normalizeQuery } from '@/utils/text';
import type { JobSector } from '@/utils/storage/scopedKeys';

/**
 * Pure derivations behind the explore feed pipeline, lifted verbatim from
 * `useExplore`. The hook owns state, effects, refs, store reads and cache
 * reads; it passes explicit snapshots into this module. Behavioral scoring
 * stays shared in `taxonomy.ts` (`applyBehavioralBoosts` /
 * `buildJobSignalSets`); only the explore-only recency boost lives here.
 */

export type ExploreSort = 'recommended' | 'latest' | 'trending' | 'closing_soon';

export type ScoredExploreOpportunity = Opportunity & {
    relevanceScore: number;
    matchScore: number | undefined;
};

/** Sector + type/tag/work-mode/batch-year filtering over the cached feed. */
export function filterExploreItems(
    cachedItems: Opportunity[],
    sector: JobSector | null,
    filters: {
        types: FeedType[];
        workModes: WorkMode[];
        batchYears: number[];
        tag: string | null;
    },
): Opportunity[] {
    let items = cachedItems;

    // Ensure we filter out items that don't belong to the active sector
    items = items.filter(j => {
        if (sector === 'GOVERNMENT') return isGovernmentOpportunity(j);
        return !isGovernmentOpportunity(j);
    });

    // Apply Filters Locally
    if (filters.types && filters.types.length > 0) {
        items = items.filter(j => filters.types.some(t => matchesFeedType(j, t)));
    }

    if (filters.tag) {
        const tag = filters.tag;
        const batchMatch = tag.match(/(\d{4})\s*Batch/i);
        if (batchMatch) {
            const year = parseInt(batchMatch[1]);
            items = items.filter(j => matchesPassoutYear(j, year));
        } else {
            items = items.filter(j => j.tags?.includes(tag) || j.jobFunction === tag);
        }
    }

    if (filters.workModes && filters.workModes.length > 0) {
        items = items.filter(j => filters.workModes.includes(j.workMode as WorkMode));
    }

    if (filters.batchYears && filters.batchYears.length > 0) {
        items = items.filter(j => !j.allowedPassoutYears || j.allowedPassoutYears.length === 0 || j.allowedPassoutYears.some(y => filters.batchYears.includes(y)));
    }

    return items;
}

/**
 * Recency boost (explore-only, boost 6 on top of the shared behavioral
 * boosts in `taxonomy.ts`): very strong boost for fresh jobs, demotion
 * for old ones.
 */
export function applyExploreRecencyBoost(
    score: number,
    job: Pick<Opportunity, 'postedAt'>,
    now: number,
): number {
    // 6. Recency Boost (Very strong boost for fresh jobs)
    if (job.postedAt) {
        const daysOld = Math.floor((now - new Date(job.postedAt).getTime()) / (1000 * 60 * 60 * 24));
        if (daysOld <= 1) score += 100;
        else if (daysOld <= 3) score += 60;
        else if (daysOld <= 7) score += 30;
        else if (daysOld <= 14) score += 10;
        else score -= (daysOld * 2); // Demote old jobs
    }
    return score;
}

export interface ExploreScoringInputs {
    localProfile: Profile | null;
    currentSavedData: JobSignalSets;
    currentOpenedData: JobSignalSets;
    currentKeywords: readonly string[];
    openedIds: ReadonlySet<string>;
    now: number;
}

/** Profile match + shared behavioral boosts + recency, shaping each result. */
export function scoreExploreItems(
    items: Opportunity[],
    inputs: ExploreScoringInputs,
): ScoredExploreOpportunity[] {
    const { localProfile, currentSavedData, currentOpenedData, currentKeywords, openedIds, now } = inputs;

    // Map and compute relevance scores for all items in result
    return items.map(job => {
        let baseScore = 0;
        if (localProfile) {
            const match = calculateOpportunityMatch(localProfile, job);
            baseScore = match.score > 0 ? match.score : 0;
        }

        // Shared behavioral boosts 1-5 (saved/search/opened/trending/referral);
        // the recency boost below is explore-only.
        let score = applyBehavioralBoosts(baseScore, job, {
            saved: currentSavedData,
            opened: currentOpenedData,
            recentKeywords: currentKeywords,
        });

        score = applyExploreRecencyBoost(score, job, now);

        return {
            ...job,
            clicksCount: openedIds.has(job.id) ? Math.max(job.clicksCount || 0, 1) : (job.clicksCount || 0),
            relevanceScore: Math.round(score),
            matchScore: baseScore > 0 ? baseScore : undefined
        };
    });
}

/** Sort buckets: trending / closing soon / latest / recommended (with applied+expired demotion). */
export function sortExploreItems(
    scored: ScoredExploreOpportunity[],
    sort: ExploreSort,
    currentAppliedIds: ReadonlySet<string>,
    now: number,
): ScoredExploreOpportunity[] {
    let items: ScoredExploreOpportunity[];

    // Apply Sorting Locally
    if (sort === 'trending') {
        items = [...scored].sort((a, b) => (b.trendingScore || 0) - (a.trendingScore || 0));
    } else if (sort === 'closing_soon') {
        items = scored.filter(j => j.expiresAt).sort((a, b) => new Date(a.expiresAt!).getTime() - new Date(b.expiresAt!).getTime());
    } else if (sort === 'latest') {
        items = [...scored].sort((a, b) => new Date(b.postedAt || 0).getTime() - new Date(a.postedAt || 0).getTime());
    } else {
        // 'recommended' is the default personalized relevance sorting with applied/expired demotion
        const active: typeof scored = [];
        const applied: typeof scored = [];
        const expired: typeof scored = [];

        for (const j of scored) {
            if (j.expiresAt && new Date(j.expiresAt).getTime() <= now) {
                expired.push(j);
            } else if (currentAppliedIds.has(j.id)) {
                applied.push(j);
            } else {
                active.push(j);
            }
        }

        active.sort((a, b) => b.relevanceScore - a.relevanceScore);
        applied.sort((a, b) => b.relevanceScore - a.relevanceScore);
        expired.sort((a, b) => new Date(b.expiresAt || 0).getTime() - new Date(a.expiresAt || 0).getTime());

        items = [...active, ...applied, ...expired];
    }

    return items;
}

/** Fuse.js fuzzy search index, built lazily only when a query is present. */
export function buildExploreFuseIndex<T extends Opportunity>(
    rawResults: T[],
    debouncedSearchQuery: string,
): Fuse<T> | null {
    if (rawResults.length === 0 || !debouncedSearchQuery) return null;
    return new Fuse(rawResults, {
        keys: ['title', 'company', 'jobFunction', 'locations'],
        threshold: 0.3,
        distance: 100,
    });
}

/** In-memory search over the Fuse index, with broader suggestions on zero hits. */
export function applyExploreSearch<T extends Opportunity>(
    fuseIndex: Fuse<T> | null,
    debouncedSearchQuery: string,
    rawResults: T[],
): { results: T[]; suggestions: Opportunity[] } {
    const query = normalizeQuery(debouncedSearchQuery);
    if (!query || !fuseIndex) {
        return { results: rawResults, suggestions: [] };
    }

    const searchResults = fuseIndex.search(query).map(r => r.item);

    // Broader suggestions if exact search yields 0 results
    let fuzzySuggestions: Opportunity[] = [];
    if (searchResults.length === 0 && rawResults.length > 0) {
        const broaderFuse = new Fuse(rawResults, {
            keys: ['title', 'company', 'jobFunction'],
            threshold: 0.6,
        });
        fuzzySuggestions = broaderFuse.search(query).slice(0, 3).map(r => r.item);
    }

    return { results: searchResults, suggestions: fuzzySuggestions };
}
