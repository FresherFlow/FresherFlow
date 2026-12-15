import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

/**
 * Pure catalog-cache decisions extracted from cdn/jobs.ts (feed index) and
 * cdn/companies.ts (company directory), following the identity-cache
 * precedent (decideIdentityCacheAction in src/identity.ts) and the
 * catalogResponse.ts sibling precedent.
 *
 * As implemented before extraction (no fetch, no clock, no state here):
 *   key:      base.origin only — path/query never part of the key
 *   fresh:    entry.key === key && entry.expiresAt > now   (strict >)
 *   TTLs:     feed index 30_000 ms, companies 5 * 60_000 ms
 *   pending:  feed index only — pendingIndex?.key === key reuses the promise;
 *             the finally clears pending only when its promise is still current
 *   stale:    NO stale-on-error fallback — a failed fetch propagates and the
 *             expired entry is never served (callers assign only after a
 *             successful fetch/validate)
 *   eviction: none — each caller holds a single slot overwritten on success
 * fetchCatalogJson in cdn/client.ts itself is uncached and stays delegating.
 */

const {
  FEED_INDEX_TTL_MS,
  COMPANIES_TTL_MS,
  catalogCacheKey,
  catalogCacheExpiresAt,
  decideCatalogCacheAction,
  decideCatalogPendingAction,
  shouldClearCatalogPending,
} = await loadModule('cdn/catalogCache.ts', 'src');

const NOW = 1_000_000;
const entryExpiringAt = (expiresAt, key = 'https://cdn.example.com') => ({ key, expiresAt });

// --- TTL constants ------------------------------------------------------------

test('catalog TTL constants: feed index 30s, companies 5 minutes, as implemented', () => {
  assert.equal(FEED_INDEX_TTL_MS, 30_000);
  assert.equal(COMPANIES_TTL_MS, 300_000);
});

// --- Key derivation: resolved catalog origin only -----------------------------

test('catalogCacheKey: the origin only — scheme, host and port, never path or query', () => {
  assert.equal(catalogCacheKey(new URL('https://cdn.example.com/feeds/feed-index.json')), 'https://cdn.example.com');
  assert.equal(catalogCacheKey(new URL('https://cdn.example.com/companies.json?v=2')), 'https://cdn.example.com');
  assert.equal(catalogCacheKey(new URL('https://cdn.example.com:8443/jobs/x.json')), 'https://cdn.example.com:8443');
});

test('catalogCacheKey: varied paths on one origin share a key; a different origin does not', () => {
  const a = catalogCacheKey(new URL('https://cdn.example.com/feeds/feed-index.json'));
  const b = catalogCacheKey(new URL('https://cdn.example.com/companies/acme.json'));
  assert.equal(a, b);
  assert.notEqual(catalogCacheKey(new URL('http://cdn.example.com/feeds/feed-index.json')), a);
  assert.notEqual(catalogCacheKey(new URL('https://other.example.com/feeds/feed-index.json')), a);
  assert.notEqual(catalogCacheKey(new URL('https://cdn.example.com:8443/feeds/feed-index.json')), a);
});

// --- Freshness: entry.key === key && entry.expiresAt > now (strict) ---------

test('decideCatalogCacheAction: a fresh entry on the same key is a hit', () => {
  assert.equal(
    decideCatalogCacheAction({ entry: entryExpiringAt(NOW + 1), key: 'https://cdn.example.com', now: NOW }),
    'use-fresh',
  );
  assert.equal(
    decideCatalogCacheAction({ entry: entryExpiringAt(NOW + 30_000), key: 'https://cdn.example.com', now: NOW }),
    'use-fresh',
  );
});

test('decideCatalogCacheAction: at exactly expiresAt the entry is no longer fresh (strict >), so fetch', () => {
  assert.equal(
    decideCatalogCacheAction({ entry: entryExpiringAt(NOW), key: 'https://cdn.example.com', now: NOW }),
    'fetch',
  );
  assert.equal(
    decideCatalogCacheAction({ entry: entryExpiringAt(NOW - 1), key: 'https://cdn.example.com', now: NOW }),
    'fetch',
  );
  assert.equal(
    decideCatalogCacheAction({ entry: entryExpiringAt(0), key: 'https://cdn.example.com', now: 0 }),
    'fetch',
  );
});

test('decideCatalogCacheAction: a missing entry fetches; an expired entry is never a hit (no stale serving)', () => {
  for (const entry of [undefined, null]) {
    assert.equal(
      decideCatalogCacheAction({ entry, key: 'https://cdn.example.com', now: NOW }),
      'fetch',
    );
  }
  // Long-expired entry: still fetch — there is no stale-on-error decision in
  // the catalog caches, so an expired entry can never be served after a failure.
  assert.equal(
    decideCatalogCacheAction({ entry: entryExpiringAt(NOW - 300_000), key: 'https://cdn.example.com', now: NOW }),
    'fetch',
  );
});

test('decideCatalogCacheAction: a fresh entry under a different key misses (single-slot overwrite as implemented)', () => {
  assert.equal(
    decideCatalogCacheAction({
      entry: entryExpiringAt(NOW + 30_000, 'https://other.example.com'),
      key: 'https://cdn.example.com',
      now: NOW,
    }),
    'fetch',
  );
});

// --- Pending dedupe (feed index only, as implemented) --------------------------

test('decideCatalogPendingAction: a pending request for the same key is reused', () => {
  const promise = Promise.resolve({ opportunities: [] });
  assert.equal(
    decideCatalogPendingAction({ pending: { key: 'https://cdn.example.com', promise }, key: 'https://cdn.example.com' }),
    'use-pending',
  );
});

test('decideCatalogPendingAction: a pending request for a different key, or none, fetches', () => {
  const promise = Promise.resolve({ opportunities: [] });
  assert.equal(
    decideCatalogPendingAction({ pending: { key: 'https://other.example.com', promise }, key: 'https://cdn.example.com' }),
    'fetch',
  );
  for (const pending of [undefined, null]) {
    assert.equal(
      decideCatalogPendingAction({ pending, key: 'https://cdn.example.com' }),
      'fetch',
    );
  }
});

test('shouldClearCatalogPending: only the still-current pending promise is cleared', () => {
  const current = Promise.resolve(1);
  const replaced = Promise.resolve(2);
  assert.equal(shouldClearCatalogPending({ key: 'https://cdn.example.com', promise: current }, current), true);
  // A different-key (or newer) pending request has replaced the slot: the
  // earlier finisher must not clear it.
  assert.equal(shouldClearCatalogPending({ key: 'https://other.example.com', promise: replaced }, current), false);
  for (const pending of [undefined, null]) {
    assert.equal(shouldClearCatalogPending(pending, current), false);
  }
});

// --- Expiry derivation --------------------------------------------------------

test('catalogCacheExpiresAt: now + ttl, for both catalog TTLs', () => {
  assert.equal(catalogCacheExpiresAt(NOW, FEED_INDEX_TTL_MS), NOW + 30_000);
  assert.equal(catalogCacheExpiresAt(NOW, COMPANIES_TTL_MS), NOW + 300_000);
  assert.equal(catalogCacheExpiresAt(0, 30_000), 30_000);
});
