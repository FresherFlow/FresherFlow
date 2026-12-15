import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { Opportunity, SharedResource } from '@fresherflow/types';
import { opportunitiesApi } from '@fresherflow/api-client';
import { 
  readSavedJobs, 
  saveSavedJobs, 
  readNativeFeedCache, 
  readDetailCache, 
  saveDetailCache,
  saveSavedResources,
  readSavedResources
} from '../offline';
import { buildSavedIdMap, normalizeSavedIds, toggleSavedJob, toggleSavedResource } from './derivations';

interface SavedContextType {
  savedJobs: (Opportunity & { needsSync?: boolean })[];
  savedResources: SharedResource[];
  toggleSave: (job: Opportunity) => void;
  toggleSaveResource: (res: SharedResource) => void;
  isSaved: (jobId: string) => boolean;
  isSavedResource: (id: string) => boolean;
  hasPendingSync: boolean;
  syncSavedJobs: () => Promise<void>;
  syncSavedResources: () => Promise<void>;
}

const SavedContext = createContext<SavedContextType | undefined>(undefined);

interface FirebaseDatabase {
  ref(path: string): {
    once(event: string): Promise<{ val(): unknown }>;
    set(value: unknown): Promise<void>;
  };
}

let databaseInstance: FirebaseDatabase | null | undefined = undefined;

function getDb(databaseUrl?: string): FirebaseDatabase | null {
  if (databaseInstance !== undefined) return databaseInstance;
  if (!databaseUrl) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getDatabase, ref: databaseRef } = require('@react-native-firebase/database');
    const db = getDatabase(undefined, databaseUrl);
    // Wrapper, not db.ref attachment: modular ref() delegates to db.ref().
    databaseInstance = { ref: (path: string) => databaseRef(db, path) } as FirebaseDatabase;
  } catch (error) {
    console.warn('[SavedProvider] Firebase Database unavailable:', error);
    databaseInstance = null;
  }
  return databaseInstance;
}

export const SavedProvider: React.FC<{ 
  children: React.ReactNode,
  userId?: string,
  anonSessionId?: string | null,
  firebaseDatabaseUrl?: string,
  feedItems?: Opportunity[]
}> = ({ children, userId, firebaseDatabaseUrl, feedItems }) => {
  const [savedJobs, setSavedJobs] = useState<(Opportunity & { needsSync?: boolean })[]>([]);
  const [savedResources, setSavedResources] = useState<SharedResource[]>([]);
  const [hasPendingSync, setHasPendingSync] = useState(false);

  // Latest feedItems via ref: callers pass a value whose identity changes on
  // every feed sync (mobile passes string[] ids cast as Opportunity[]), and
  // that must not retrigger bootstrap. Entries are discriminated at read
  // time below - strings are never treated as job objects.
  const feedItemsRef = useRef(feedItems);
  useEffect(() => {
    feedItemsRef.current = feedItems;
  }, [feedItems]);

  // Delta-resolution caches. Per-id detail-cache/API work runs only for ids
  // not already resolved, and ids that failed to resolve are attempted once
  // per user (then skipped) instead of on every sync. Unresolved ids are
  // always skipped - real data only, never placeholders. Cleared when the
  // bootstrap user key changes, and kept in sync by toggleSave.
  const resolvedJobsRef = useRef(new Map<string, Opportunity>());
  const unresolvedJobIdsRef = useRef(new Set<string>());
  const bootstrapKeyRef = useRef<string | null>(null);

  const syncSavedJobs = useCallback(async () => {
    if (!userId || !firebaseDatabaseUrl) return;
    try {
      const db = getDb(firebaseDatabaseUrl);
      if (!db) return;

      const ref = db.ref(`/users/${userId}/savedJobs`);
      const snapshot = await ref.once('value');
      const savedIds = snapshot.val() as Record<string, boolean> | string[] | null;

      const ids = normalizeSavedIds(savedIds);

      // Real feed objects only, keyed by id (first occurrence wins, matching
      // the former Array.find precedence). String entries are ignored here.
      const byId = new Map<string, Opportunity>();
      const rawFeed = (feedItemsRef.current ?? []) as unknown[];
      for (const entry of rawFeed) {
        if (entry && typeof entry === 'object' && 'id' in entry) {
          const job = entry as Opportunity;
          if (job.id && !byId.has(job.id)) byId.set(job.id, job);
        }
      }
      if (byId.size === 0) {
        const feedCache = await readNativeFeedCache();
        if (feedCache?.items) {
          for (const job of feedCache.items) {
            if (job?.id && !byId.has(job.id)) byId.set(job.id, job);
          }
        }
      }

      const currentSaved = await readSavedJobs();
      const currentById = new Map<string, (Opportunity & { needsSync?: boolean })>();
      for (const job of currentSaved) {
        if (job?.id && !currentById.has(job.id)) currentById.set(job.id, job);
      }

      const updatedJobs: Opportunity[] = [];
      for (const id of ids) {
        const feedJob = byId.get(id);
        if (feedJob) {
          resolvedJobsRef.current.set(id, feedJob);
          updatedJobs.push(feedJob);
          continue;
        }
        const resolved = resolvedJobsRef.current.get(id);
        if (resolved) {
          updatedJobs.push(resolved);
          continue;
        }
        if (unresolvedJobIdsRef.current.has(id)) {
          continue;
        }
        const cachedDetail = await readDetailCache(id);
        if (cachedDetail) {
          resolvedJobsRef.current.set(id, cachedDetail);
          updatedJobs.push(cachedDetail);
          continue;
        }
        const existing = currentById.get(id);
        if (existing && existing.title && existing.title !== 'Saved Job') {
          resolvedJobsRef.current.set(id, existing);
          updatedJobs.push(existing);
          continue;
        }
        try {
          const detail = await opportunitiesApi.get(id);
          const fetched = ((detail as { data?: Opportunity } | null | undefined)?.data ?? detail) as Opportunity | undefined;
          if (fetched && typeof fetched === "object" && fetched.id) {
            resolvedJobsRef.current.set(fetched.id, fetched);
            updatedJobs.push(fetched);
            void saveDetailCache(fetched);
          } else {
            unresolvedJobIdsRef.current.add(id);
          }
        } catch {
          unresolvedJobIdsRef.current.add(id);
          // Skip unresolved id instead of inserting dummy placeholder data
        }
      }

      setSavedJobs(updatedJobs);
      void saveSavedJobs(updatedJobs);
      setHasPendingSync(false);
    } catch (err) {
      console.warn('[Saved] Firebase sync failed:', err);
    }
  }, [userId, firebaseDatabaseUrl]);

  const syncSavedResources = useCallback(async () => {
    if (!userId || !firebaseDatabaseUrl) return;
    try {
      const db = getDb(firebaseDatabaseUrl);
      if (!db) return;

      const ref = db.ref(`/users/${userId}/savedResources`);
      const snapshot = await ref.once('value');
      const savedIds = snapshot.val() as Record<string, boolean> | string[] | null;

      const ids = normalizeSavedIds(savedIds);

      const currentSaved = await readSavedResources() || [];
      const currentById = new Map<string, SharedResource>();
      for (const resource of currentSaved) {
        if (resource?.id && !currentById.has(resource.id)) currentById.set(resource.id, resource);
      }
      const updatedResources: SharedResource[] = [];
      for (const id of ids) {
        const existing = currentById.get(id);
        if (existing && existing.title && existing.title !== 'Saved Resource') {
          updatedResources.push(existing);
        } else {
          /* skip unresolved resource id instead of dummy placeholder */
        }
      }

      setSavedResources(updatedResources);
      void saveSavedResources(updatedResources);
    } catch (err) {
      console.warn('[Saved] Firebase resources sync failed:', err);
    }
  }, [userId, firebaseDatabaseUrl]);

  // Bootstrap once per (userId, databaseUrl). feedItems identity changes on
  // feed syncs used to re-run this whole effect (storage reads + Firebase
  // once('value') + per-id loop); syncSavedJobs now reads feedItems via ref.
  useEffect(() => {
    const key = `${userId ?? ''}|${firebaseDatabaseUrl ?? ''}`;
    if (bootstrapKeyRef.current === key) return;
    bootstrapKeyRef.current = key;
    resolvedJobsRef.current.clear();
    unresolvedJobIdsRef.current.clear();

    const bootstrap = async () => {
      const cached = await readSavedJobs();
      setSavedJobs(cached);
      
      const cachedResources = await readSavedResources();
      setSavedResources(cachedResources);
      
      void syncSavedJobs();
      void syncSavedResources();
    };
    void bootstrap();
  }, [userId, firebaseDatabaseUrl, syncSavedJobs, syncSavedResources]);

  const toggleSave = useCallback(async (job: Opportunity) => {
    setSavedJobs((prev) => {
      const { updated, isAlreadySaved } = toggleSavedJob(prev, job);

      if (!isAlreadySaved) {
        resolvedJobsRef.current.set(job.id, job);
        unresolvedJobIdsRef.current.delete(job.id);
        void saveDetailCache(job);
      } else {
        resolvedJobsRef.current.delete(job.id);
      }

      void saveSavedJobs(updated);

      if (userId && firebaseDatabaseUrl) {
        const db = getDb(firebaseDatabaseUrl);
        if (db) {
          const ref = db.ref(`/users/${userId}/savedJobs`);
          ref.set(buildSavedIdMap(updated)).catch((err: unknown) => {
            console.warn('[Saved] Firebase save failed:', err);
          });
        }
      }

      return updated;
    });
  }, [userId, firebaseDatabaseUrl]);

  const savedJobIds = useMemo(
    () => new Set(savedJobs.map((j) => j.id)),
    [savedJobs],
  );
  const isSaved = useCallback((jobId: string) => savedJobIds.has(jobId), [savedJobIds]);

  const toggleSaveResource = useCallback(async (res: SharedResource) => {
    setSavedResources((prev) => {
      const updated = toggleSavedResource(prev, res);

      void saveSavedResources(updated);
      
      // We keep Firebase simple and just save the map under savedResources
      if (userId && firebaseDatabaseUrl) {
        const db = getDb(firebaseDatabaseUrl);
        if (db) {
          const ref = db.ref(`/users/${userId}/savedResources`);
          ref.set(buildSavedIdMap(updated)).catch(() => {});
        }
      }

      return updated;
    });
  }, [userId, firebaseDatabaseUrl]);

  const savedResourceIds = useMemo(
    () => new Set(savedResources.map((r) => r.id)),
    [savedResources],
  );
  const isSavedResource = useCallback((id: string) => savedResourceIds.has(id), [savedResourceIds]);

  const value = useMemo<SavedContextType>(() => ({
    savedJobs,
    savedResources,
    toggleSave,
    toggleSaveResource,
    isSaved,
    isSavedResource,
    hasPendingSync,
    syncSavedJobs,
    syncSavedResources,
  }), [
    savedJobs,
    savedResources,
    toggleSave,
    toggleSaveResource,
    isSaved,
    isSavedResource,
    hasPendingSync,
    syncSavedJobs,
    syncSavedResources,
  ]);

  return (
    <SavedContext.Provider value={value}>
      {children}
    </SavedContext.Provider>
  );
};


export const useSaved = () => {
  const context = useContext(SavedContext);
  if (!context) {
    throw new Error('useSaved must be used within a SavedProvider');
  }
  return context;
};
