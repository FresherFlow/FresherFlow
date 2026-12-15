/**
 * Pure derivations behind SavedProvider, lifted verbatim from
 * packages/frontend-core/src/saved/index.tsx. The provider owns state,
 * cache/Firebase reads and writes, and effect timing; it passes explicit
 * snapshots into this module and performs the resulting writes itself,
 * in the original order. The public export surface (SavedProvider,
 * useSaved) is unchanged; this module is package-internal.
 */
import type { Opportunity, SharedResource } from '@fresherflow/types';

export type SavedJobWithSync = Opportunity & { needsSync?: boolean };

/**
 * Firebase saved-ID payload -> ID list. Array payloads keep truthy
 * entries in order; record payloads keep keys with truthy values.
 * Anything else (null, undefined, primitives) yields no IDs. Entries
 * are not deduplicated (verbatim from both former call sites).
 */
export function normalizeSavedIds(
  savedIds: Record<string, boolean> | string[] | null | undefined,
): string[] {
  let ids: string[] = [];
  if (Array.isArray(savedIds)) {
    ids = savedIds.filter(Boolean);
  } else if (savedIds && typeof savedIds === 'object') {
    ids = Object.keys(savedIds).filter(key => savedIds[key]);
  }
  return ids;
}

/**
 * Toggle one job in the saved list: remove it when already saved, else
 * append it shaped with needsSync:false. `isAlreadySaved` is returned
 * so the caller can run its cache write only on the add branch, in the
 * original position (after computing `updated`, before persisting).
 */
export function toggleSavedJob(
  prev: readonly SavedJobWithSync[],
  job: Opportunity,
): { updated: SavedJobWithSync[]; isAlreadySaved: boolean } {
  const isAlreadySaved = prev.some((j) => j.id === job.id);

  let updated: SavedJobWithSync[];
  if (isAlreadySaved) {
    updated = prev.filter((j) => j.id !== job.id);
  } else {
    updated = [...prev, { ...job, needsSync: false }];
  }

  return { updated, isAlreadySaved };
}

/** Toggle one resource in the saved list (remove or append as-is). */
export function toggleSavedResource(
  prev: readonly SharedResource[],
  res: SharedResource,
): SharedResource[] {
  let updated: SharedResource[];
  const isAlreadySaved = prev.some((r) => r.id === res.id);

  if (isAlreadySaved) {
    updated = prev.filter((r) => r.id !== res.id);
  } else {
    updated = [...prev, res];
  }

  return updated;
}

/** Saved items -> Firebase ID map ({ [id]: true }). */
export function buildSavedIdMap<T extends { id: string }>(items: readonly T[]): Record<string, boolean> {
  const map: Record<string, boolean> = {};
  items.forEach(item => {
    map[item.id] = true;
  });
  return map;
}
