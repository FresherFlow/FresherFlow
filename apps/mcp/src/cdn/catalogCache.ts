/**
 * Pure catalog-cache decisions for the public catalog reads in
 * cdn/jobs.ts (feed index) and cdn/companies.ts (company directory),
 * following the catalogResponse.ts sibling precedent and the
 * identity-cache decision precedent in src/identity.ts.
 *
 * This module owns the decisions only: the cache key (the resolved catalog
 * origin), the TTL values, freshness, and — for the feed index — pending
 * request dedupe and pending clearing. It owns no state, no fetch and no
 * clock: callers pass an explicit now / key / entry, and the single-slot
 * cache variables (and their lifetimes) stay in jobs.ts / companies.ts.
 *
 * As implemented at both call sites:
 *   fresh iff entry.key === key && entry.expiresAt > now   (strict, so an
 *   entry is stale at exactly expiresAt).
 * There is deliberately no stale-on-error action and no eviction decision:
 * a failed fetch propagates in the caller, single-slot entries are simply
 * overwritten on the next success, and an expired entry is never served.
 * fetchCatalogJson in cdn/client.ts is itself uncached.
 */

/** Feed-index cache lifetime (jobs.ts INDEX_TTL_MS as implemented). */
export const FEED_INDEX_TTL_MS = 30_000;

/** Company-directory cache lifetime (companies.ts COMPANIES_TTL_MS as implemented). */
export const COMPANIES_TTL_MS = 5 * 60_000;

/** The slice of a catalog cache entry the freshness decision depends on. */
export interface CatalogCacheEntryLike {
    key: string;
    expiresAt: number;
}

/** The slice of an in-flight catalog request the dedupe decisions depend on. */
export interface CatalogPendingLike<PromiseLikeValue = unknown> {
    key: string;
    promise: Promise<PromiseLikeValue>;
}

/**
 * Cache key derivation, exactly as implemented at both sites: the resolved
 * catalog origin only. Path, query and per-file options never enter the key,
 * so one slot serves one origin at a time.
 */
export function catalogCacheKey(base: URL): string {
    return base.origin;
}

/** When an entry stored at now with ttlMs stops being fresh: caller compares with strict >. */
export function catalogCacheExpiresAt(now: number, ttlMs: number): number {
    return now + ttlMs;
}

/** What a catalog cache lookup should do on this request. Pure decision only — no state, fetch or clock access. */
export type CatalogCacheAction = 'use-fresh' | 'fetch';

/** Inputs to the freshness decision; the caller supplies the current instant. */
export interface DecideCatalogCacheActionInput {
    entry?: CatalogCacheEntryLike | null;
    key: string;
    now: number;
}

/**
 * Decide the cache action, exactly as the inline checks behaved:
 * fresh only when an entry exists for the same key and expiresAt > now.
 * A missing, expired-at-or-before-now, or different-key entry fetches —
 * there is no stale fallback to decide here.
 */
export function decideCatalogCacheAction(input: DecideCatalogCacheActionInput): CatalogCacheAction {
    return input.entry && input.entry.key === input.key && input.entry.expiresAt > input.now
        ? 'use-fresh'
        : 'fetch';
}

/** What an in-flight catalog request slot should do for this key. Pure decision only. */
export type CatalogPendingAction = 'use-pending' | 'fetch';

/** Inputs to the pending-dedupe decision (feed index only, as implemented). */
export interface DecideCatalogPendingActionInput<PromiseLikeValue = unknown> {
    pending?: CatalogPendingLike<PromiseLikeValue> | null;
    key: string;
}

/** Reuse the in-flight promise only when it is fetching for the same key. */
export function decideCatalogPendingAction<PromiseLikeValue>(
    input: DecideCatalogPendingActionInput<PromiseLikeValue>,
): CatalogPendingAction {
    return input.pending?.key === input.key ? 'use-pending' : 'fetch';
}

/**
 * Whether the pending slot still holds this exact promise, and so may be
 * cleared when it settles. A newer or different-key request may have
 * replaced the slot meanwhile; clearing that one would drop its dedupe.
 */
export function shouldClearCatalogPending<PromiseLikeValue>(
    pending: CatalogPendingLike<PromiseLikeValue> | null | undefined,
    promise: Promise<PromiseLikeValue>,
): boolean {
    return pending?.promise === promise;
}
