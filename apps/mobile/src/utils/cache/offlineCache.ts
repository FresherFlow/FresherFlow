import { Opportunity } from '@fresherflow/types';
import { getCompanyDomain } from '@fresherflow/utils';
import { getJSON, getString, setJSON, setString, remove, storage } from '../storage';
import { useSectorStore } from '@/store/useSectorStore';
import { getSectorKey, JobSector } from '../storage/scopedKeys';

const getActiveSector = (): JobSector => useSectorStore.getState().sector || 'PRIVATE';

const getFEED_INDEX_KEY = (sector?: JobSector) => getSectorKey('fresherflow_feed_index', sector || getActiveSector());
const getJOB_PREFIX = (sector?: JobSector) => getSectorKey('fresherflow_job_', sector || getActiveSector());
const getSHARES_CACHE_KEY = () => getSectorKey('fresherflow_shares_cache', getActiveSector());
const getCOMPANIES_CACHE_KEY = () => getSectorKey('fresherflow_companies_cache', getActiveSector());
const getALERTS_CACHE_KEY = () => getSectorKey('fresherflow_alerts_cache', getActiveSector());
const getDETAIL_CACHE_PREFIX = () => getSectorKey('fresherflow_detail_cache_', getActiveSector());
const getCOMPANY_JOBS_CACHE_PREFIX = () => getSectorKey('fresherflow_company_jobs_cache_', getActiveSector());
const getCompanyJobsCacheKey = (companyName: string) =>
    `${getCOMPANY_JOBS_CACHE_PREFIX()}${companyName.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
const getLAST_SYNC_KEY = () => getSectorKey('fresherflow_last_sync_timestamp', getActiveSector());
const getFEED_BUILT_AT_KEY = () => getSectorKey('fresherflow_feed_built_at', getActiveSector());
const getTRACKER_CACHE_KEY = () => getSectorKey('fresherflow_tracker_cache', getActiveSector());
const getCONTRIBUTIONS_CACHE_KEY = () => getSectorKey('fresherflow_contributions_cache', getActiveSector());
const getINVITES_CACHE_KEY = () => getSectorKey('fresherflow_invites_cache', getActiveSector());
const getREPORTED_JOBS_KEY = () => getSectorKey('fresherflow_reported_jobs', getActiveSector());
const getSIMILAR_CACHE_PREFIX = () => getSectorKey('fresherflow_similar_cache_', getActiveSector());

/**
 * Shared JSON cache access for the sector-scoped save/read wrappers below.
 *
 * 'getJSON' / 'setJSON' (see '../storage') own serialization: 'setJSON' stores
 * 'JSON.stringify(value)' and 'getJSON' returns 'JSON.parse(...)' or 'null' on a
 * miss/corrupt entry, so reads here keep the exact same 'null' fallback.
 * Callers evaluate their sector-scoped key getter at call time, preserving
 * live sector scoping.
 */
const saveJson = (key: string, value: unknown): void => {
    setJSON(key, value);
};

const readJson = <T>(key: string): T | null => getJSON<T>(key);

/**
 * Writes '{ ...payload, timestamp: Date.now() }' - timestamp last, matching the
 * object literals these wrappers previously built inline (including key order
 * and overwriting any 'timestamp' already present in 'payload').
 * Callers whose cache uses a different timestamp field (detail '_cachedAt')
 * stay local and do not use this helper.
 */
const saveTimestampedJson = (key: string, payload: Record<string, unknown>): void => {
    saveJson(key, { ...payload, timestamp: Date.now() });
};

/**
 * A cached feed older than this is reported as stale in the UI.
 *
 * The cache itself has no maximum age on purpose: the app has to stay
 * useful without a network. Staleness is surfaced, never hidden.
 */
export const FEED_CACHE_STALE_AFTER_MS = 6 * 60 * 60 * 1000;

/** Key holding the time the device last completed a feed sync. */
export const getLastSyncKey = (sector?: JobSector) =>
    getSectorKey('fresherflow_last_sync_timestamp', sector || getActiveSector());

/** Key holding the build time of the feed snapshot currently cached. */
export const getFeedBuiltAtKey = (sector?: JobSector) =>
    getSectorKey('fresherflow_feed_built_at', sector || getActiveSector());

/**
 * Records the moment the device finished syncing the feed.
 *
 * This is the device clock at sync time — NOT the build time of the CDN
 * snapshot. The two answer different questions and are stored separately.
 */
export const saveLastSyncTimestamp = async (timestamp: string, sector?: JobSector) => {
    setString(getLastSyncKey(sector), timestamp);
};

export const getLastSyncTimestamp = async (): Promise<string | null> => {
    return getString(getLAST_SYNC_KEY());
};

/** Synchronous read of the last sync time, for store hydration. */
export const getLastSyncTimestampSync = (sector?: JobSector): number | null => {
    const raw = getString(getLastSyncKey(sector));
    if (!raw) return null;
    const parsed = parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

/**
 * Records the build time of the CDN snapshot that was just downloaded.
 *
 * This is the feed's own `timestamp` field — the moment the snapshot was
 * produced upstream, which can be hours before the device synced it.
 */
export const saveFeedBuiltAt = async (builtAt: number, sector?: JobSector) => {
    setString(getFeedBuiltAtKey(sector), builtAt.toString());
};

/** Synchronous read of the cached feed's build time, for store hydration. */
export const getFeedBuiltAtSync = (sector?: JobSector): number | null => {
    const raw = getString(getFeedBuiltAtKey(sector));
    if (!raw) return null;
    const parsed = parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

/**
 * Saves a single opportunity atomically to its own key.
 * This prevents "Large Object" serialization lag.
 */
export const saveOpportunityAtomic = async (job: Opportunity) => {
    setJSON(`${getJOB_PREFIX()}${job.id}`, job);
};

/**
 * Reads a single opportunity by ID.
 */
export const getOpportunityAtomic = async (id: string): Promise<Opportunity | null> => {
    return getJSON<Opportunity>(`${getJOB_PREFIX()}${id}`);
};

export interface FeedIndex {
    ids: string[];
    timestamp: number;
}

/**
 * Saves the feed as a list of IDs + individual atomic job saves using BATCH operations.
 */
export const saveFeedCache = async (items: Opportunity[], sector?: JobSector) => {
    if (items.length === 0) return;
    
    const targetSector = sector || getActiveSector();
    // 1. Perform Storage Garbage Collection
    void pruneGhostJobs(items.map(i => i.id), targetSector);

    // 2. Save items (Synchronous in MMKV, but we wrap for compatibility)
    items.forEach(job => {
        setJSON(`${getJOB_PREFIX(targetSector)}${job.id}`, job);
    });

    // 3. Save the index (order)
    const index: FeedIndex = {
        ids: items.map(i => i.id),
        timestamp: Date.now(),
    };
    setJSON(getFEED_INDEX_KEY(targetSector), index);
};

/**
 * Reads the feed by reconstructing it from the index and atomic keys using BATCH read.
 */
export const readFeedCache = async (sector?: JobSector): Promise<{ items: Opportunity[], timestamp: number } | null> => {
    const targetSector = sector || getActiveSector();
    const index = getJSON<FeedIndex>(getFEED_INDEX_KEY(targetSector));
    if (!index || !index.ids || index.ids.length === 0) return null;

    const items: Opportunity[] = index.ids
        .map(id => getJSON<Opportunity>(`${getJOB_PREFIX(targetSector)}${id}`))
        .filter((j): j is Opportunity => j !== null);

    return {
        items,
        timestamp: index.timestamp
    };
};

export const readFeedCacheSync = (sector?: JobSector): { items: Opportunity[], timestamp: number } | null => {
    const targetSector = sector || getActiveSector();
    const index = getJSON<FeedIndex>(getFEED_INDEX_KEY(targetSector));
    if (!index || !index.ids || index.ids.length === 0) return null;

    const items: Opportunity[] = index.ids
        .map(id => getJSON<Opportunity>(`${getJOB_PREFIX(targetSector)}${id}`))
        .filter((j): j is Opportunity => j !== null);

    return {
        items,
        timestamp: index.timestamp
    };
};

/**
 * Timestamp of the cached feed index — the moment the device wrote the feed
 * to MMKV. Reads a single key, so it is cheap enough for render paths.
 */
export const getFeedCacheTimestamp = (sector?: JobSector): number | null => {
    const index = getJSON<FeedIndex>(getFEED_INDEX_KEY(sector || getActiveSector()));
    return index?.timestamp ?? null;
};

/**
 * Age of the cached feed in ms, or `null` when nothing is cached.
 *
 * The feed cache has no maximum age: the app must stay useful without a
 * network. Callers surface this age so an old feed is never presented as if
 * it were live.
 */
export const getFeedCacheAge = (sector?: JobSector): number | null => {
    const timestamp = getFeedCacheTimestamp(sector);
    if (!timestamp) return null;
    return Math.max(0, Date.now() - timestamp);
};

/** True when the cached feed is older than {@link FEED_CACHE_STALE_AFTER_MS}. */
export const isFeedCacheStale = (sector?: JobSector): boolean => {
    const age = getFeedCacheAge(sector);
    return age !== null && age > FEED_CACHE_STALE_AFTER_MS;
};

export const saveSharesCache = async (shares: unknown[], resources: unknown[], stats: unknown) =>
    saveTimestampedJson(getSHARES_CACHE_KEY(), { items: shares, resources, stats });

export const readSharesCache = async (): Promise<{ items: unknown[], resources?: unknown[], stats: unknown, timestamp: number } | null> =>
    readJson<{ items: unknown[], resources?: unknown[], stats: unknown, timestamp: number }>(getSHARES_CACHE_KEY());

export const saveCompaniesCache = async (companies: unknown[]) =>
    saveTimestampedJson(getCOMPANIES_CACHE_KEY(), { items: companies });

export const readCompaniesCache = async (): Promise<{ items: unknown[], timestamp: number } | null> =>
    readJson<{ items: unknown[], timestamp: number }>(getCOMPANIES_CACHE_KEY());

export const saveAlertsCache = async (alerts: unknown[], unreadCount: number) =>
    saveTimestampedJson(getALERTS_CACHE_KEY(), { items: alerts, unreadCount });

export const readAlertsCache = async (): Promise<{ items: unknown[], unreadCount: number, timestamp: number } | null> =>
    readJson<{ items: unknown[], unreadCount: number, timestamp: number }>(getALERTS_CACHE_KEY());

export const saveCompanyJobsCache = async (companyName: string, jobs: Opportunity[]) =>
    saveTimestampedJson(getCompanyJobsCacheKey(companyName), { items: jobs });

export const readCompanyJobsCache = async (companyName: string): Promise<{ items: Opportunity[], timestamp: number } | null> =>
    readJson<{ items: Opportunity[], timestamp: number }>(getCompanyJobsCacheKey(companyName));

export const saveDetailCache = async (opportunity: Opportunity) => {
    const cache = {
        ...opportunity,
        _cachedAt: Date.now()
    };
    setJSON(`${getDETAIL_CACHE_PREFIX()}${opportunity.id}`, cache);
};

export const readDetailCache = async (id: string, maxAgeMs = 24 * 60 * 60 * 1000): Promise<Opportunity & { _cachedAt?: number } | null> => {
    const cached = await getJSON<Opportunity & { _cachedAt?: number }>(`${getDETAIL_CACHE_PREFIX()}${id}`);
    if (!cached) return null;
    if (cached._cachedAt && Date.now() - cached._cachedAt > maxAgeMs) {
        // Stale — evict and return null so caller fetches fresh data
        remove(`${getDETAIL_CACHE_PREFIX()}${id}`);
        return null;
    }
    return cached;
};

export interface SimilarCache {
    opportunities: Opportunity[];
    timestamp: number;
}

export const saveSimilarCache = async (opportunityId: string, opportunities: Opportunity[]) =>
    saveTimestampedJson(`${getSIMILAR_CACHE_PREFIX()}${opportunityId}`, { opportunities });

export const readSimilarCache = async (opportunityId: string, maxAgeMs = 24 * 60 * 60 * 1000): Promise<SimilarCache | null> => {
    const cached = await getJSON<SimilarCache>(`${getSIMILAR_CACHE_PREFIX()}${opportunityId}`);
    if (!cached) return null;
    if (cached.timestamp && Date.now() - cached.timestamp > maxAgeMs) {
        remove(`${getSIMILAR_CACHE_PREFIX()}${opportunityId}`);
        return null;
    }
    return cached;
};

/**
 * Searches across all primary job caches (Feed, Explore, etc.) to find jobs matching a company.
 * Matches by canonical domain first (so "Wipro Ltd" and "Wipro" both show the same jobs),
 * then falls back to name equality for companies without link data.
 */
export const findJobsByCompanyLocally = async (
    companyName: string,
    companyDomain?: string | null,
): Promise<Opportunity[]> => {
    try {
        const feedCache = await readFeedCache();
        const exploreData = getString('fresherflow_explore_cache');

        const allJobs: Opportunity[] = feedCache?.items || [];
        const seenIds = new Set<string>(allJobs.map(j => j.id));

        if (exploreData) {
            try {
                const parsed = JSON.parse(exploreData);
                const items = Array.isArray(parsed) ? parsed : (parsed.items || []);
                items.forEach((job: Opportunity) => {
                    if (job && job.id && !seenIds.has(job.id)) {
                        allJobs.push(job);
                        seenIds.add(job.id);
                    }
                });
            } catch (e) {
                if (__DEV__) { console.warn('Failed to parse explore cache chunk', e) }
            }
        }

        const target = companyName.toLowerCase().trim();
        return allJobs.filter(job => {
            const nameMatch = job.company.toLowerCase().trim() === target;
            if (nameMatch) return true;
            
            if (companyDomain) {
                const jobDomain = getCompanyDomain({
                    companyWebsite: job.companyWebsite,
                    applyLink: job.applyLink,
                    sourceLink: job.sourceLink,
                });
                if (jobDomain === companyDomain) return true;
            }
            return false;
        });
    } catch (error) {
        if (__DEV__) { console.warn('Local company job search failed', error) }
        return [];
    }
};

/**
 * Prunes jobs from disk that are no longer present in the primary index.
 * This prevents the "Ghost Jobs" issue where thousands of individual keys stay on disk.
 */
export const pruneGhostJobs = async (currentIds: string[], sector?: JobSector) => {
    const targetSector = sector || getActiveSector();
    const oldIndex = getJSON<FeedIndex>(getFEED_INDEX_KEY(targetSector));
    if (!oldIndex) return;

    const newIdsSet = new Set(currentIds);
    const ghostIds = oldIndex.ids.filter(id => !newIdsSet.has(id));
    
    if (ghostIds.length > 0) {
        ghostIds.forEach(id => {
            remove(`${getJOB_PREFIX(targetSector)}${id}`);
            remove(`${getDETAIL_CACHE_PREFIX()}${id}`);
        });
        if (__DEV__) { console.log(`[OfflineCache] GC: Pruned ${ghostIds.length} ghost jobs from disk for ${targetSector}`) }
    }
};
/**
 * Wipes all FresherFlow related cache from disk.
 * Use this for debugging cold-start or forcing a fresh sync.
 */
export const clearAllCache = async () => {
    storage.clearAll();
    if (__DEV__) { console.log(`[OfflineCache] Successfully cleared all MMKV storage`) }
};
export const saveTrackerCache = async (actions: unknown[]) =>
    saveTimestampedJson(getTRACKER_CACHE_KEY(), { items: actions });

export const readTrackerCache = async (): Promise<{ items: unknown[], timestamp: number } | null> =>
    readJson<{ items: unknown[], timestamp: number }>(getTRACKER_CACHE_KEY());

export const readTrackerCacheSync = (): { items: unknown[], timestamp: number } | null =>
    readJson<{ items: unknown[], timestamp: number }>(getTRACKER_CACHE_KEY());

export const saveContributionsCache = async (contributions: unknown[], user: unknown) =>
    saveTimestampedJson(getCONTRIBUTIONS_CACHE_KEY(), { items: contributions, user });

export const readContributionsCache = async (): Promise<{ items: unknown[], user: unknown, timestamp: number } | null> =>
    readJson<{ items: unknown[], user: unknown, timestamp: number }>(getCONTRIBUTIONS_CACHE_KEY());

export const saveInvitesCache = async (invites: unknown[], stats: unknown, metadata: Record<string, unknown>) =>
    saveTimestampedJson(getINVITES_CACHE_KEY(), { items: invites, stats, ...metadata });

export const readInvitesCache = async (): Promise<{ items: unknown[], stats: unknown, timestamp: number } | null> =>
    readJson<{ items: unknown[], stats: unknown, timestamp: number }>(getINVITES_CACHE_KEY());

export const saveReportedJobLocally = (opportunityId: string) => {
    const reported = getJSON<string[]>(getREPORTED_JOBS_KEY()) || [];
    if (!reported.includes(opportunityId)) {
        reported.push(opportunityId);
        setJSON(getREPORTED_JOBS_KEY(), reported);
    }
};

export const isJobReportedLocally = (opportunityId: string): boolean => {
    const reported = getJSON<string[]>(getREPORTED_JOBS_KEY()) || [];
    return reported.includes(opportunityId);
};
