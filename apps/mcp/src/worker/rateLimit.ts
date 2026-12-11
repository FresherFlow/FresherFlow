/**
 * Per-isolate rate-limit guard (module: rateLimit).
 * State lifetime is unchanged: rateLimitMap and the cleanup cursor are
 * module-scope singletons, exactly as they were in worker.ts, so one map
 * survives across requests for the life of a Worker isolate and is never
 * recreated per request. Callers use checkRateLimit(ip) only; the decide*
 * functions below are pure decisions (no Map, no clock) so the guard's
 * semantics are unit-testable, following the identity-cache precedent in
 * src/identity.ts.
 */

// Best-effort per-isolate guard. Authoritative quotas live in the API, where
// they can be enforced across Worker isolates and key writes by user identity.
export const RATE_LIMIT_WINDOW_MS = 60_000;
export const RATE_LIMIT_MAX = 600;
export const RATE_LIMIT_MAX_KEYS = 2_000;

/** The slice of a rate-limit entry the decisions depend on. */
export interface RateLimitEntryLike {
  count: number;
  resetAt: number;
}

/** What the guard should do with a request. Pure decision only — no Map or clock access. */
export type RateLimitAction = 'start-new-window' | 'allow' | 'deny';

/** Whether the periodic expired-entry sweep runs on this request. Pure decision only. */
export type RateLimitCleanupAction = 'cleanup' | 'none';

/** Whether to evict before storing a new window. Pure decision only. */
export type RateLimitEvictionAction = 'evict-oldest' | 'none';

export interface DecideRateLimitActionInput {
  entry?: RateLimitEntryLike | null;
  now: number;
}

export interface DecideRateLimitCleanupInput {
  now: number;
  nextCleanupAt: number;
}

export interface DecideRateLimitEvictionInput {
  mapSize: number;
}

export interface RateLimitEvictionKeysInput<K> {
  mapSize: number;
  keys: Iterable<K>;
}

export interface IsRateLimitEntryExpiredInput {
  entry: RateLimitEntryLike;
  now: number;
}

/**
 * Whether an entry's fixed window has ended: resetAt <= now, exactly as
 * both the cleanup sweep and the new-window check implemented inline.
 */
export function isRateLimitEntryExpired(input: IsRateLimitEntryExpiredInput): boolean {
  return input.entry.resetAt <= input.now;
}

/**
 * Decide the next guard action, exactly as implemented inline: a missing
 * or expired (resetAt <= now) entry starts a new window; a live entry at
 * the limit (count >= RATE_LIMIT_MAX) denies without incrementing; any
 * other live entry allows (the caller increments). The window is fixed —
 * anchored at its first request and never extended by later ones.
 */
export function decideRateLimitAction(input: DecideRateLimitActionInput): RateLimitAction {
  if (!input.entry || isRateLimitEntryExpired({ entry: input.entry, now: input.now })) {
    return 'start-new-window';
  }
  return input.entry.count >= RATE_LIMIT_MAX ? 'deny' : 'allow';
}

/** Run the sweep iff now >= nextCleanupAt (the cursor starts at 0, so the first request sweeps). */
export function decideRateLimitCleanup(input: DecideRateLimitCleanupInput): RateLimitCleanupAction {
  return input.now >= input.nextCleanupAt ? 'cleanup' : 'none';
}

/** Evict before storing a new window iff the map is at capacity (mapSize >= RATE_LIMIT_MAX_KEYS). */
export function decideRateLimitEviction(input: DecideRateLimitEvictionInput): RateLimitEvictionAction {
  return input.mapSize >= RATE_LIMIT_MAX_KEYS ? 'evict-oldest' : 'none';
}

/**
 * The keys to evict before storing a new window: exactly those the original
 * "while (size >= RATE_LIMIT_MAX_KEYS) delete oldest" loop deleted — the
 * first (mapSize - RATE_LIMIT_MAX_KEYS + 1) keys in iteration order (one at
 * exactly capacity, two at capacity + 1), stopping early if the iterable is
 * exhausted. Below capacity the iterable is not consumed, matching the guard
 * only reading the oldest key at capacity.
 */
export function rateLimitEvictionKeys<K>(input: RateLimitEvictionKeysInput<K>): K[] {
  if (decideRateLimitEviction({ mapSize: input.mapSize }) === 'none') return [];
  const evictCount = input.mapSize - RATE_LIMIT_MAX_KEYS + 1;
  const keys: K[] = [];
  for (const key of input.keys) {
    if (keys.length >= evictCount) break;
    keys.push(key);
  }
  return keys;
}

const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
let nextRateLimitCleanupAt = 0;

export function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  if (decideRateLimitCleanup({ now, nextCleanupAt: nextRateLimitCleanupAt }) === 'cleanup') {
    for (const [key, entry] of rateLimitMap) {
      if (isRateLimitEntryExpired({ entry, now })) rateLimitMap.delete(key);
    }
    nextRateLimitCleanupAt = now + RATE_LIMIT_WINDOW_MS;
  }

  const entry = rateLimitMap.get(ip);
  const action = decideRateLimitAction({ entry, now });
  if (action === 'start-new-window') {
    // Bound memory use if a high-cardinality source rotates addresses. This is
    // only a local guard; API rate limits remain the protection at scale.
    // Eviction is decided and applied before the set, exactly as the original
    // while loop: an expired entry still counts toward the size here, and
    // set() on a surviving expired key keeps its insertion slot.
    for (const key of rateLimitEvictionKeys({ mapSize: rateLimitMap.size, keys: rateLimitMap.keys() })) {
      rateLimitMap.delete(key);
    }
    rateLimitMap.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  // 'allow' implies a live entry; a denial never increments the count.
  if (action === 'deny' || !entry) return false;
  entry.count++;
  return true;
}
