import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { Opportunity, WorkMode, Profile, ActionType } from '@fresherflow/types';
import {
    FeedType,
    buildJobSignalSets,
} from '@/utils/taxonomy';
import {
    applyExploreSearch,
    buildExploreFuseIndex,
    filterExploreItems,
    scoreExploreItems,
    sortExploreItems,
} from '@/utils/exploreDerivations';
import { readTrackerCacheSync, readFeedCacheSync } from '@/utils/cache/offlineCache';
import { useUIStore } from '@/store/useUIStore';
import { useSectorStore } from '@/store/useSectorStore';
import { useSaved } from '@fresherflow/frontend-core';
import { getRecentSearchKeywords, saveRecentSearchKeyword } from '@/utils/userBehavior';
import { getLocalProfile } from '@/utils/cache/localProfile';
import { useAuthStore } from '@/store/useAuthStore';
import { useFeedStore } from '@/store/useFeedStore';
import { useDebouncedSearchQuery } from '@/hooks/useDebouncedSearchQuery';


export interface ExploreFilters {
    types: FeedType[];
    workModes: WorkMode[];
    batchYears: number[];
    tag: string | null;
    sort: 'recommended' | 'latest' | 'trending' | 'closing_soon';
}

export function useExplore() {
    const { user } = useAuthStore();
    const { sector } = useSectorStore();
    const [searchQuery, setSearchQuery] = useState('');

    // Debounced 300ms below via useDebouncedSearchQuery (shared with useGovtExplore)

    const filters = useUIStore(s => s.exploreFilters);
    const setFilters = useUIStore(s => s.setExploreFilters);
    const resetExploreFilters = useUIStore(s => s.resetExploreFilters);

    const [cachedItems, setCachedItems] = useState<Opportunity[]>(() => {
        try {
            const cache = readFeedCacheSync(sector || undefined);
            return cache?.items || [];
        } catch {
            return [];
        }
    });
    const [isBootstrapping, setIsBootstrapping] = useState(() => {
        try {
            const cache = readFeedCacheSync(sector || undefined);
            return !(cache && cache.items.length > 0);
        } catch {
            return true;
        }
    });

    // Sync state synchronously when sector changes (prevents a stale frame/flash)
    const lastSectorRef = useRef(sector);
    if (lastSectorRef.current !== sector) {
        lastSectorRef.current = sector;
        const cache = readFeedCacheSync(sector || undefined);
        const items = cache?.items || [];
        setCachedItems(items);
        setIsBootstrapping(items.length === 0);
    }

    const [isSyncing, setIsSyncing] = useState(false);
    const [syncError, setSyncError] = useState<string | null>(null);

    // Personalized relevance states
    const { savedJobs } = useSaved();
    const [localProfile, setLocalProfile] = useState<Profile | null>(null);
    // Use global store for openedIds so tapping a job immediately dims it everywhere
    const openedIds = useFeedStore(s => s.openedIds);
    const [appliedIds, setAppliedIds] = useState<Set<string>>(new Set());
    const [recentKeywords, setRecentKeywords] = useState<string[]>([]);

    const loadAppliedIds = useCallback(() => {
        const set = new Set<string>();
        try {
            const trackerCache = readTrackerCacheSync();
            if (trackerCache?.items) {
                (trackerCache.items as Array<{ actionType: ActionType; opportunityId?: string; opportunity?: { id?: string } }>).forEach((item) => {
                    if (item?.actionType === ActionType.APPLIED) {
                        const id = item?.opportunityId || item?.opportunity?.id;
                        if (id) set.add(id);
                    }
                });
            }
        } catch (e) {
            if (__DEV__) { console.warn('[useExplore] Failed to parse tracker cache for applied IDs:', e) }
        }
        setAppliedIds(set);
    }, []);

    const loadRecentKeywords = useCallback(() => {
        const keywords = getRecentSearchKeywords();
        setRecentKeywords(keywords);
    }, []);

    // Sync local profile for match scoring
    useEffect(() => {
        const syncProfile = async () => {
            const p = await getLocalProfile(user?.id);  // scoped to current user
            setLocalProfile(p);
        };
        void syncProfile();
    }, [user?.id]);




    // Debounce search query to prevent rebuilding index on every keystroke
    const debouncedSearchQuery = useDebouncedSearchQuery(searchQuery);


    // Save debounced search keywords to behavior history
    useEffect(() => {
        if (debouncedSearchQuery.trim().length >= 3) {
            saveRecentSearchKeyword(debouncedSearchQuery.trim());
            loadRecentKeywords();
        }
    }, [debouncedSearchQuery, loadRecentKeywords]);

    // 1. Client-First Hydration (Instant Render from Cache)
    const hydrate = useCallback(async () => {
        const cache = readFeedCacheSync(sector || undefined);
        if (cache && cache.items.length > 0) {
            setCachedItems(cache.items);
            setIsBootstrapping(false);
        } else {
            setIsBootstrapping(true);
            try {
                // The CDN feed is only ever downloaded by the sync module.
                // `performSync` fetches it, scores it and writes it to MMKV —
                // this hook must not build its own feed URL.
                await useFeedStore.getState().performSync(true);
                const synced = readFeedCacheSync(sector || undefined);
                setCachedItems(synced?.items || []);
            } catch (e) {
                if (__DEV__) { console.warn('[useExplore] Cache hydration failed:', (e as Error).message) }
            } finally {
                setIsBootstrapping(false);
            }
        }
        // Load user behavior records on mount
        loadAppliedIds();
        loadRecentKeywords();
    }, [sector, loadAppliedIds, loadRecentKeywords]);

    useEffect(() => {
        void hydrate();
    }, [hydrate]);

    // 2. Dynamic Manual Pull-to-Refresh
    const onRefresh = useCallback(async () => {
        setIsSyncing(true);
        setSyncError(null);
        try {
            // Reload user behavior records on manual refresh
            loadAppliedIds();
            loadRecentKeywords();

            // Refresh goes through the feed store so the CDN feed is signed,
            // cached in MMKV and reflected in the shared store — exactly like
            // the app-start sync.
            await useFeedStore.getState().performSync(true, true);

            const synced = readFeedCacheSync(sector || undefined);
            if (synced?.items.length) {
                setCachedItems(synced.items);
            }

            const storeError = useFeedStore.getState().syncError;
            if (storeError) setSyncError(storeError);
        } catch (e) {
            const errMsg = (e as Error).message;
            if (__DEV__) { console.warn('[useExplore] CDN static sync failed:', errMsg) }
            setSyncError(errMsg);
        } finally {
            setIsSyncing(false);
        }
    }, [sector, loadAppliedIds, loadRecentKeywords]);

    const savedJobsData = useMemo(
        () => buildJobSignalSets(savedJobs),
        [savedJobs],
    );

    const openedJobsData = useMemo(
        () => buildJobSignalSets(cachedItems, job => openedIds.has(job.id)),
        [cachedItems, openedIds],
    );

    // Store dynamic user behavior states in refs to prevent layout shifting/re-ordering during active sessions
    const savedJobsDataRef = useRef(savedJobsData);
    const openedJobsDataRef = useRef(openedJobsData);
    const appliedIdsRef = useRef(appliedIds);
    const recentKeywordsRef = useRef(recentKeywords);

    useEffect(() => {
        savedJobsDataRef.current = savedJobsData;
    }, [savedJobsData]);

    useEffect(() => {
        openedJobsDataRef.current = openedJobsData;
    }, [openedJobsData]);

    useEffect(() => {
        appliedIdsRef.current = appliedIds;
    }, [appliedIds]);

    useEffect(() => {
        recentKeywordsRef.current = recentKeywords;
    }, [recentKeywords]);

    // 3. High-Speed Local Filter & Sort Pipeline (Parsed in <3ms)
    const rawResults = useMemo(() => {
        const filtered = filterExploreItems(cachedItems, sector, filters);

        const currentSavedData = savedJobsDataRef.current;
        const currentOpenedData = openedJobsDataRef.current;
        const currentKeywords = recentKeywordsRef.current;
        const currentAppliedIds = appliedIdsRef.current;
        const now = Date.now();

        const scored = scoreExploreItems(filtered, {
            localProfile,
            currentSavedData,
            currentOpenedData,
            currentKeywords,
            openedIds,
            now,
        });

        return sortExploreItems(scored, filters.sort, currentAppliedIds, now);
    }, [cachedItems, filters, localProfile, sector]);

    // 4. Fuse.js Fuzzy Search Index (Lazy-loaded to prevent blocking UI on filter changes)
    const fuseIndex = useMemo(
        () => buildExploreFuseIndex(rawResults, debouncedSearchQuery),
        [rawResults, debouncedSearchQuery],
    );

    // 5. In-Memory Search Engine & Suggestions
    const { results, suggestions } = useMemo(
        () => applyExploreSearch(fuseIndex, debouncedSearchQuery, rawResults),
        [fuseIndex, debouncedSearchQuery, rawResults],
    );

    const resetFilters = useCallback(() => {
        resetExploreFilters();
        setSearchQuery('');
    }, [resetExploreFilters]);

    return {
        results,
        loading: isBootstrapping,
        refreshing: isSyncing,
        onRefresh,
        filters,
        setFilters,
        resetFilters,
        searchQuery,
        setSearchQuery,
        suggestions,
        isBootstrapping,
        error: syncError,
        openedIds,
    };
}
