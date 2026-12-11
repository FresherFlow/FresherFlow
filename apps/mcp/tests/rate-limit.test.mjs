import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

const {
  RATE_LIMIT_WINDOW_MS,
  RATE_LIMIT_MAX,
  RATE_LIMIT_MAX_KEYS,
  decideRateLimitAction,
  decideRateLimitCleanup,
  decideRateLimitEviction,
  rateLimitEvictionKeys,
  isRateLimitEntryExpired,
  checkRateLimit,
} = await loadModule('worker/rateLimit.ts', 'src');

// Characterization oracle: the inline guard in src/worker/rateLimit.ts before
// this extraction:
//   cleanup:  if (now >= nextCleanupAt) { delete every entry with
//             resetAt <= now; nextCleanupAt = now + 60_000 }
//   window:   fixed, anchored at the first request of the window:
//             resetAt = now + 60_000, count starts at 1, never slides
//   expired:  !entry || resetAt <= now  ->  start a new window (count 1)
//   evict:    only on the new-window path, while size >= 2_000 delete the
//             oldest (first in Map iteration order) key, then set
//   deny:     entry.count >= 600  ->  false, without incrementing
//   allow:    entry.count++  ->  true
// checkRateLimit returns a plain boolean: no remaining/retryAfter fields
// (worker.ts maps false to a hardcoded 429 with Retry-After: 60).
// Expected values below use independent literals (60_000 / 600 / 2_000),
// not the exported constants recomputed through the implementation.

const NOW = 1_000_000;
const entry = (count, resetAt) => ({ count, resetAt });

// --- Constants: as implemented ----------------------------------------------

test('rate-limit constants: 60s window, 600 requests per window, 2000 keys as implemented', () => {
  assert.equal(RATE_LIMIT_WINDOW_MS, 60_000);
  assert.equal(RATE_LIMIT_MAX, 600);
  assert.equal(RATE_LIMIT_MAX_KEYS, 2_000);
});

// --- decideRateLimitAction: first request / under limit ----------------------

test('decideRateLimitAction: empty state (no entry) starts a new window', () => {
  assert.equal(decideRateLimitAction({ now: NOW }), 'start-new-window');
  assert.equal(decideRateLimitAction({ entry: undefined, now: NOW }), 'start-new-window');
  assert.equal(decideRateLimitAction({ entry: null, now: NOW }), 'start-new-window');
});

test('decideRateLimitAction: an entry inside its window under the limit allows (and the caller increments)', () => {
  // First request of a window set count to 1; the next ones increment to 600.
  assert.equal(decideRateLimitAction({ entry: entry(1, NOW + 60_000), now: NOW }), 'allow');
  assert.equal(decideRateLimitAction({ entry: entry(599, NOW + 60_000), now: NOW }), 'allow');
  assert.equal(decideRateLimitAction({ entry: entry(599, NOW + 1), now: NOW }), 'allow');
});

// --- decideRateLimitAction: at / over the limit ------------------------------

test('decideRateLimitAction: count at the limit (600) denies, as does any count above it', () => {
  assert.equal(decideRateLimitAction({ entry: entry(600, NOW + 60_000), now: NOW }), 'deny');
  assert.equal(decideRateLimitAction({ entry: entry(601, NOW + 60_000), now: NOW }), 'deny');
  assert.equal(decideRateLimitAction({ entry: entry(10_000, NOW + 60_000), now: NOW }), 'deny');
  // One instant before resetAt the window is still open, so the limit applies.
  assert.equal(decideRateLimitAction({ entry: entry(600, NOW + 1), now: NOW }), 'deny');
});

// --- decideRateLimitAction: window expiry boundary ---------------------------

test('decideRateLimitAction: at exactly resetAt the entry is expired (resetAt <= now) and a new window starts', () => {
  assert.equal(decideRateLimitAction({ entry: entry(1, NOW), now: NOW }), 'start-new-window');
  assert.equal(decideRateLimitAction({ entry: entry(599, NOW - 1), now: NOW }), 'start-new-window');
  // Expiry is decided before the count: an expired at-limit entry starts over.
  assert.equal(decideRateLimitAction({ entry: entry(600, NOW), now: NOW }), 'start-new-window');
  assert.equal(decideRateLimitAction({ entry: entry(601, NOW - 60_000), now: NOW }), 'start-new-window');
});

// --- isRateLimitEntryExpired: the cleanup-sweep predicate --------------------

test('isRateLimitEntryExpired: resetAt <= now is expired, resetAt > now is live', () => {
  assert.equal(isRateLimitEntryExpired({ entry: entry(1, NOW), now: NOW }), true);
  assert.equal(isRateLimitEntryExpired({ entry: entry(1, NOW - 1), now: NOW }), true);
  assert.equal(isRateLimitEntryExpired({ entry: entry(600, NOW - 60_000), now: NOW }), true);
  assert.equal(isRateLimitEntryExpired({ entry: entry(1, NOW + 1), now: NOW }), false);
  assert.equal(isRateLimitEntryExpired({ entry: entry(600, NOW + 60_000), now: NOW }), false);
});

// --- decideRateLimitCleanup: periodic sweep timing ---------------------------

test('decideRateLimitCleanup: cleanup runs iff now >= nextCleanupAt', () => {
  // Initial state: nextCleanupAt starts at 0, so the first request cleans up.
  assert.equal(decideRateLimitCleanup({ now: NOW, nextCleanupAt: 0 }), 'cleanup');
  // Exactly at the scheduled instant the sweep runs.
  assert.equal(decideRateLimitCleanup({ now: NOW, nextCleanupAt: NOW }), 'cleanup');
  assert.equal(decideRateLimitCleanup({ now: NOW + 1, nextCleanupAt: NOW }), 'cleanup');
  // One instant before, and well before, it does not.
  assert.equal(decideRateLimitCleanup({ now: NOW, nextCleanupAt: NOW + 1 }), 'none');
  assert.equal(decideRateLimitCleanup({ now: NOW, nextCleanupAt: NOW + 60_000 }), 'none');
});

// --- decideRateLimitEviction / rateLimitEvictionKeys -------------------------

test('decideRateLimitEviction: no eviction below 2000 keys, evict-oldest at exactly 2000 and above', () => {
  for (const mapSize of [0, 1, 1_999]) {
    assert.equal(decideRateLimitEviction({ mapSize }), 'none', String(mapSize));
  }
  for (const mapSize of [2_000, 2_001, 5_000]) {
    assert.equal(decideRateLimitEviction({ mapSize }), 'evict-oldest', String(mapSize));
  }
});

test('rateLimitEvictionKeys: below capacity nothing is evicted, even when keys are present', () => {
  assert.deepEqual(rateLimitEvictionKeys({ mapSize: 0, keys: [] }), []);
  assert.deepEqual(rateLimitEvictionKeys({ mapSize: 1_999, keys: ['oldest', 'newer'] }), []);
});

test('rateLimitEvictionKeys: at exactly 2000 keys exactly one key is evicted — the first in iteration (oldest) order', () => {
  const keys2000 = Array.from({ length: 2_000 }, (_, i) => `key-${i}`);
  assert.deepEqual(rateLimitEvictionKeys({ mapSize: 2_000, keys: keys2000 }), ['key-0']);
  // Iteration order is Map insertion order: the first yielded key is the oldest,
  // whatever the keys happen to be named.
  assert.deepEqual(
    rateLimitEvictionKeys({ mapSize: 2_000, keys: ['inserted-first', 'inserted-second'] }),
    ['inserted-first'],
  );
});

test('rateLimitEvictionKeys: above capacity the while-loop evicts until size would drop below 2000', () => {
  // Original: while (size >= 2_000) delete oldest. At 2001 that deletes 2
  // keys (2001 -> 2000 -> 1999); at 2002 it deletes 3.
  assert.deepEqual(
    rateLimitEvictionKeys({ mapSize: 2_001, keys: ['k0', 'k1', 'k2'] }),
    ['k0', 'k1'],
  );
  assert.deepEqual(
    rateLimitEvictionKeys({ mapSize: 2_002, keys: ['k0', 'k1', 'k2', 'k3'] }),
    ['k0', 'k1', 'k2'],
  );
});

test('rateLimitEvictionKeys: at/above capacity with fewer keys present, eviction stops at exhaustion, as implemented', () => {
  // Original loop breaks when keys().next() yields undefined (empty map).
  assert.deepEqual(rateLimitEvictionKeys({ mapSize: 2_000, keys: [] }), []);
  assert.deepEqual(rateLimitEvictionKeys({ mapSize: 2_001, keys: ['only'] }), ['only']);
});

test('rateLimitEvictionKeys: below capacity the key iterable is not consumed (oldest is only read at capacity)', () => {
  let iterated = false;
  const keys = {
    [Symbol.iterator]() {
      iterated = true;
      throw new Error('must not iterate below capacity');
    },
  };
  assert.deepEqual(rateLimitEvictionKeys({ mapSize: 1_999, keys }), []);
  assert.equal(iterated, false);
});

// --- checkRateLimit: observable sequence through the extracted decisions -----
// Real clock, no waiting: 601 synchronous calls land far inside one 60s
// window. Unique IPs per test keep the isolate-global Map isolated.

test('checkRateLimit: the first 600 requests in a window are allowed, the 601st and after are denied', () => {
  const ip = 'rate-limit-sequence-ip';
  for (let i = 1; i <= 600; i++) {
    assert.equal(checkRateLimit(ip), true, `request ${i}`);
  }
  assert.equal(checkRateLimit(ip), false, 'request 601');
  assert.equal(checkRateLimit(ip), false, 'request 602 (denial does not reset the window)');
});

test('checkRateLimit: limits are per IP; a fresh IP starts its own window', () => {
  // The sequence above exhausted a different IP; this one is unaffected.
  assert.equal(checkRateLimit('rate-limit-fresh-ip'), true);
  assert.equal(checkRateLimit('rate-limit-fresh-ip'), true);
});
