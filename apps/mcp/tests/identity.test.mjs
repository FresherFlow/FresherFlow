import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

const {
  NO_PRIVILEGES,
  withDefaultCapabilities,
  toConnectionRole,
  displayNameFor,
  toIdentity,
  IDENTITY_TTL_MS,
  IDENTITY_STALE_GRACE_MS,
  IDENTITY_CACHE_MAX_KEYS,
  decideIdentityCacheAction,
  decideIdentityCacheEviction,
  identityCacheEvictionKey,
} = await loadModule('identity.ts', 'src');

// Characterization oracle: the private toIdentity() body in src/identity.ts
// before extraction. The exported pure helpers must reproduce it exactly:
// capabilities spread over NO_PRIVILEGES, displayName fullName || username
// || email || id, role moderator only on exact 'moderator'.
const oracleToIdentity = (identity) => ({
  userId: identity.user.id,
  displayName:
    identity.user.fullName
    || identity.user.username
    || identity.user.email
    || identity.user.id,
  username: identity.user.username,
  role: identity.mcpRole === 'moderator' ? 'moderator' : 'user',
  capabilities: {
    browseJobs: true,
    submitOpportunity: true,
    submitPublishes: false,
    viewOwnSubmissions: true,
    withdrawOwnSubmission: true,
    reviewSubmissions: false,
    approveSubmissions: false,
    createFullListing: false,
    editFullListing: false,
    ...identity.capabilities,
  },
});

const DEFAULT_CAPABILITIES = {
  browseJobs: true,
  submitOpportunity: true,
  submitPublishes: false,
  viewOwnSubmissions: true,
  withdrawOwnSubmission: true,
  reviewSubmissions: false,
  approveSubmissions: false,
  createFullListing: false,
  editFullListing: false,
};

const MODERATOR_CAPABILITIES = {
  browseJobs: true,
  submitOpportunity: true,
  submitPublishes: true,
  viewOwnSubmissions: true,
  withdrawOwnSubmission: true,
  reviewSubmissions: true,
  approveSubmissions: true,
  createFullListing: false,
  editFullListing: true,
};

function apiIdentity(overrides = {}) {
  const { user: userOverrides = {}, ...rest } = overrides;
  // 'in' check, not a default: explicit undefined/null capabilities must reach
  // the mapper as implemented payloads, not be replaced by the moderator set.
  const capabilities = 'capabilities' in overrides ? overrides.capabilities : MODERATOR_CAPABILITIES;
  return {
    signedIn: true,
    mcpRole: 'moderator',
    user: {
      id: 'user-1',
      username: 'asha',
      fullName: 'Asha Rao',
      firstName: 'Asha',
      lastName: 'Rao',
      email: 'asha@example.com',
      role: 'moderator',
      trustLevel: null,
      status: 'ACTIVE',
      ...userOverrides,
    },
    permissions: ['opportunity.publish', 'opportunity.review'],
    capabilities,
    ...rest,
  };
}

// --- NO_PRIVILEGES: the fallback capability set -------------------------------

test('NO_PRIVILEGES: signed-in account defaults, no publish/review/listings as implemented', () => {
  assert.deepEqual(NO_PRIVILEGES, DEFAULT_CAPABILITIES);
  assert.deepEqual(Object.keys(NO_PRIVILEGES), Object.keys(DEFAULT_CAPABILITIES));
});

// --- withDefaultCapabilities: {...NO_PRIVILEGES, ...capabilities} -------------

test('withDefaultCapabilities: full capability set passes through verbatim', () => {
  assert.deepEqual(withDefaultCapabilities(MODERATOR_CAPABILITIES), MODERATOR_CAPABILITIES);
  assert.deepEqual(withDefaultCapabilities({ ...DEFAULT_CAPABILITIES, submitPublishes: true }), {
    ...DEFAULT_CAPABILITIES, submitPublishes: true,
  });
});

test('withDefaultCapabilities: missing, empty, null and undefined capabilities yield the defaults', () => {
  assert.deepEqual(withDefaultCapabilities({}), DEFAULT_CAPABILITIES);
  assert.deepEqual(withDefaultCapabilities(undefined), DEFAULT_CAPABILITIES);
  assert.deepEqual(withDefaultCapabilities(null), DEFAULT_CAPABILITIES);
  assert.deepEqual(withDefaultCapabilities(), DEFAULT_CAPABILITIES);
});

test('withDefaultCapabilities: partial flags override defaults, explicit false wins over a true default', () => {
  assert.deepEqual(withDefaultCapabilities({ reviewSubmissions: true, approveSubmissions: true }), {
    ...DEFAULT_CAPABILITIES, reviewSubmissions: true, approveSubmissions: true,
  });
  // Spread overwrite, not ||: false replaces the browse/submit true defaults.
  assert.deepEqual(withDefaultCapabilities({ browseJobs: false, submitOpportunity: false, viewOwnSubmissions: false }), {
    ...DEFAULT_CAPABILITIES, browseJobs: false, submitOpportunity: false, viewOwnSubmissions: false,
  });
});

test('withDefaultCapabilities: unknown capability keys pass through the spread, as implemented', () => {
  const merged = withDefaultCapabilities({ browseJobs: true, futureCapability: true });
  assert.equal(merged.browseJobs, true);
  assert.equal(merged.futureCapability, true);
});

test('withDefaultCapabilities: result is a fresh object; mutating it touches neither the defaults nor the input', () => {
  const input = { reviewSubmissions: true };
  const merged = withDefaultCapabilities(input);
  assert.notStrictEqual(merged, NO_PRIVILEGES);
  assert.notStrictEqual(merged, input);
  merged.reviewSubmissions = false;
  merged.browseJobs = false;
  assert.equal(NO_PRIVILEGES.reviewSubmissions, false);
  assert.deepEqual(input, { reviewSubmissions: true });
  assert.deepEqual(withDefaultCapabilities(input), { ...DEFAULT_CAPABILITIES, reviewSubmissions: true });
});

test('withDefaultCapabilities: key order follows NO_PRIVILEGES regardless of input order', () => {
  const scrambled = { editFullListing: true, browseJobs: false, reviewSubmissions: true };
  assert.deepEqual(Object.keys(withDefaultCapabilities(scrambled)), Object.keys(DEFAULT_CAPABILITIES));
});

// --- toConnectionRole: exact 'moderator' only ---------------------------------

test('toConnectionRole: only the exact string "moderator" is a moderator', () => {
  assert.equal(toConnectionRole('moderator'), 'moderator');
  assert.equal(toConnectionRole('user'), 'user');
  for (const role of ['admin', 'Moderator', 'MODERATOR', ' moderator', 'moderator ', '', 'staff']) {
    assert.equal(toConnectionRole(role), 'user', JSON.stringify(role));
  }
  for (const role of [undefined, null, 0, false]) {
    assert.equal(toConnectionRole(role), 'user', String(role));
  }
});

// --- displayNameFor: fullName || username || email || id ----------------------

test('displayNameFor: fullName wins, then username, then email, then id', () => {
  const base = { id: 'user-9', fullName: 'Asha Rao', username: 'asha', email: 'asha@example.com' };
  assert.equal(displayNameFor(base), 'Asha Rao');
  assert.equal(displayNameFor({ ...base, fullName: null }), 'asha');
  assert.equal(displayNameFor({ ...base, fullName: null, username: null }), 'asha@example.com');
  assert.equal(displayNameFor({ ...base, fullName: null, username: null, email: null }), 'user-9');
});

test('displayNameFor: empty strings fall through (|| chain), whitespace-only is kept untrimmed', () => {
  const base = { id: 'user-9', fullName: '', username: 'asha', email: 'asha@example.com' };
  assert.equal(displayNameFor(base), 'asha');
  assert.equal(displayNameFor({ ...base, username: '' }), 'asha@example.com');
  assert.equal(displayNameFor({ ...base, username: '', email: '' }), 'user-9');
  assert.equal(displayNameFor({ id: 'user-9', fullName: '   ', username: 'asha', email: null }), '   ');
});

test('displayNameFor: a missing user record throws, as implemented', () => {
  assert.throws(() => displayNameFor(null), TypeError);
  assert.throws(() => displayNameFor(undefined), TypeError);
});

// --- toIdentity: the full API-response -> ConnectionIdentity mapping ----------

test('toIdentity: a full moderator payload maps field-for-field', () => {
  assert.deepEqual(toIdentity(apiIdentity()), {
    userId: 'user-1',
    displayName: 'Asha Rao',
    username: 'asha',
    role: 'moderator',
    capabilities: MODERATOR_CAPABILITIES,
  });
});

test('toIdentity: a normal user payload keeps the API capabilities and the user role', () => {
  const userCapabilities = { ...DEFAULT_CAPABILITIES };
  const identity = toIdentity(apiIdentity({ mcpRole: 'user', capabilities: userCapabilities }));
  assert.equal(identity.role, 'user');
  assert.deepEqual(identity.capabilities, DEFAULT_CAPABILITIES);
});

test('toIdentity: missing capabilities fall back to NO_PRIVILEGES, exactly as the spread implemented', () => {
  for (const capabilities of [{}, undefined, null]) {
    const identity = toIdentity(apiIdentity({ capabilities }));
    assert.deepEqual(identity.capabilities, DEFAULT_CAPABILITIES, String(capabilities));
  }
});

test('toIdentity: displayName falls back fullName -> username -> email -> id; username passes through untouched', () => {
  const cases = [
    [{}, 'Asha Rao', 'asha'],
    [{ fullName: null }, 'asha', 'asha'],
    [{ fullName: '' }, 'asha', 'asha'],
    [{ fullName: null, username: null }, 'asha@example.com', null],
    [{ fullName: null, username: '', email: null }, 'user-1', ''],
    [{ fullName: null, username: null, email: '' }, 'user-1', null],
  ];
  for (const [userOverrides, displayName, username] of cases) {
    const identity = toIdentity(apiIdentity({ user: userOverrides }));
    assert.equal(identity.displayName, displayName, JSON.stringify(userOverrides));
    assert.equal(identity.username, username, JSON.stringify(userOverrides));
    assert.equal(identity.userId, 'user-1');
  }
});

test('toIdentity: role is moderator only on exact "moderator"; every other mcpRole is a user', () => {
  assert.equal(toIdentity(apiIdentity({ mcpRole: 'moderator' })).role, 'moderator');
  assert.equal(toIdentity(apiIdentity({ mcpRole: 'user' })).role, 'user');
  for (const mcpRole of ['admin', 'Moderator', '', undefined, null]) {
    assert.equal(toIdentity(apiIdentity({ mcpRole })).role, 'user', String(mcpRole));
  }
});

test('toIdentity: signedIn, permissions and the wider user record are ignored, as implemented', () => {
  const plain = toIdentity(apiIdentity());
  const decorated = toIdentity(apiIdentity({
    signedIn: false,
    permissions: [],
    user: { firstName: 'Changed', lastName: 'Name', role: 'user', trustLevel: 'HIGH', status: 'SUSPENDED' },
  }));
  assert.deepEqual(decorated, plain);
});

test('toIdentity: output shape and key order are userId, displayName, username, role, capabilities', () => {
  const identity = toIdentity(apiIdentity());
  assert.deepEqual(Object.keys(identity), ['userId', 'displayName', 'username', 'role', 'capabilities']);
  assert.deepEqual(Object.keys(identity.capabilities), Object.keys(DEFAULT_CAPABILITIES));
});

test('toIdentity: matches the pre-extraction oracle across a payload corpus', () => {
  const corpus = [
    apiIdentity(),
    apiIdentity({ mcpRole: 'user' }),
    apiIdentity({ capabilities: {} }),
    apiIdentity({ capabilities: { reviewSubmissions: true } }),
    apiIdentity({ user: { fullName: null, username: null, email: null } }),
    apiIdentity({ user: { fullName: '', username: '', email: '' } }),
    apiIdentity({ mcpRole: 'admin', capabilities: undefined }),
  ];
  for (const payload of corpus) {
    assert.deepEqual(toIdentity(payload), oracleToIdentity(payload));
  }
});

test('toIdentity: malformed identity shapes throw TypeError, as implemented (no synthesised identity)', () => {
  assert.throws(() => toIdentity(null), TypeError);
  assert.throws(() => toIdentity(undefined), TypeError);
  assert.throws(() => toIdentity({}), TypeError);
  assert.throws(() => toIdentity({ capabilities: {} }), TypeError);
  assert.throws(() => toIdentity({ capabilities: {}, mcpRole: 'user', user: null }), TypeError);
  assert.throws(() => toIdentity({ capabilities: {} }), TypeError);
});

// --- Identity cache decisions: pure fresh/stale/fetch/throw + eviction ------
// Characterization of the pre-extraction resolver in src/identity.ts:
//   fresh:  cached && cached.expiresAt > now            (strict, pre-fetch now)
//   stale:  cached && cached.expiresAt + 300_000 > now   (strict, same pre-fetch now, on fetch error)
//   evict:  on successful fetch only, if size >= 2000 delete the single
//           oldest (first in Map iteration order) key, then set.
// Expected values below use independent literals (60_000 / 300_000 / 2_000),
// not the exported constants recomputed through the implementation.

const CACHE_NOW = 1_000_000;
const entryExpiringAt = (expiresAt) => ({ expiresAt });

test('identity cache constants: TTL 60s, stale grace 5min, max 2000 keys as implemented', () => {
  assert.equal(IDENTITY_TTL_MS, 60_000);
  assert.equal(IDENTITY_STALE_GRACE_MS, 300_000);
  assert.equal(IDENTITY_CACHE_MAX_KEYS, 2_000);
});

test('decideIdentityCacheAction: a fresh entry (expiresAt > now) is used without fetching', () => {
  assert.equal(decideIdentityCacheAction({ entry: entryExpiringAt(CACHE_NOW + 1), now: CACHE_NOW }), 'use-fresh');
  assert.equal(decideIdentityCacheAction({ entry: entryExpiringAt(CACHE_NOW + 60_000), now: CACHE_NOW }), 'use-fresh');
  assert.equal(
    decideIdentityCacheAction({ entry: entryExpiringAt(CACHE_NOW + 1), now: CACHE_NOW, fetchFailed: false }),
    'use-fresh',
  );
});

test('decideIdentityCacheAction: at exactly expiresAt the entry is no longer fresh (strict >), so fetch', () => {
  assert.equal(decideIdentityCacheAction({ entry: entryExpiringAt(CACHE_NOW), now: CACHE_NOW }), 'fetch');
  assert.equal(decideIdentityCacheAction({ entry: entryExpiringAt(CACHE_NOW - 1), now: CACHE_NOW }), 'fetch');
});

test('decideIdentityCacheAction: a missing entry fetches; with a failed fetch it throws (no synthesised identity)', () => {
  for (const entry of [undefined, null]) {
    assert.equal(decideIdentityCacheAction({ entry, now: CACHE_NOW }), 'fetch');
    assert.equal(decideIdentityCacheAction({ entry, now: CACHE_NOW, fetchFailed: true }), 'throw');
  }
  assert.equal(decideIdentityCacheAction({ now: CACHE_NOW }), 'fetch');
  assert.equal(decideIdentityCacheAction({ now: CACHE_NOW, fetchFailed: true }), 'throw');
});

test('decideIdentityCacheAction: stale-within-grace entry fetches first (a successful fetch refreshes it)', () => {
  // Expired but expiresAt + grace > now: the pre-fetch decision is to fetch.
  assert.equal(decideIdentityCacheAction({ entry: entryExpiringAt(CACHE_NOW - 1), now: CACHE_NOW }), 'fetch');
  assert.equal(decideIdentityCacheAction({ entry: entryExpiringAt(CACHE_NOW - 299_999), now: CACHE_NOW }), 'fetch');
  assert.equal(
    decideIdentityCacheAction({ entry: entryExpiringAt(CACHE_NOW - 1), now: CACHE_NOW, fetchFailed: false }),
    'fetch',
  );
});

test('decideIdentityCacheAction: stale-within-grace entry is served when the fetch fails', () => {
  assert.equal(
    decideIdentityCacheAction({ entry: entryExpiringAt(CACHE_NOW - 1), now: CACHE_NOW, fetchFailed: true }),
    'use-stale',
  );
  assert.equal(
    decideIdentityCacheAction({ entry: entryExpiringAt(CACHE_NOW - 299_999), now: CACHE_NOW, fetchFailed: true }),
    'use-stale',
  );
  // Exactly at expiry is already stale (see strict-fresh test) yet well within grace.
  assert.equal(
    decideIdentityCacheAction({ entry: entryExpiringAt(CACHE_NOW), now: CACHE_NOW, fetchFailed: true }),
    'use-stale',
  );
});

test('decideIdentityCacheAction: at exactly expiresAt + grace the entry is no longer servable on fetch failure (strict >)', () => {
  assert.equal(
    decideIdentityCacheAction({ entry: entryExpiringAt(CACHE_NOW - 300_000), now: CACHE_NOW, fetchFailed: true }),
    'throw',
  );
  assert.equal(
    decideIdentityCacheAction({ entry: entryExpiringAt(CACHE_NOW - 300_001), now: CACHE_NOW, fetchFailed: true }),
    'throw',
  );
  // One instant inside the grace boundary still falls back to stale.
  assert.equal(
    decideIdentityCacheAction({ entry: entryExpiringAt(CACHE_NOW - 299_999), now: CACHE_NOW, fetchFailed: true }),
    'use-stale',
  );
});

test('decideIdentityCacheAction: a failed fetch against a still-fresh entry also resolves to the cached entry, as the catch-path formula implemented', () => {
  assert.equal(
    decideIdentityCacheAction({ entry: entryExpiringAt(CACHE_NOW + 60_000), now: CACHE_NOW, fetchFailed: true }),
    'use-stale',
  );
});

test('decideIdentityCacheEviction: no eviction below 2000 keys, evict-oldest at exactly 2000 and above', () => {
  for (const cacheSize of [0, 1, 1_999]) {
    assert.equal(decideIdentityCacheEviction({ cacheSize }), 'none', String(cacheSize));
  }
  for (const cacheSize of [2_000, 2_001, 5_000]) {
    assert.equal(decideIdentityCacheEviction({ cacheSize }), 'evict-oldest', String(cacheSize));
  }
});

test('identityCacheEvictionKey: below capacity nothing is evicted, even when keys are present', () => {
  assert.equal(identityCacheEvictionKey({ cacheSize: 1_999, keys: ['oldest', 'newer'] }), undefined);
  assert.equal(identityCacheEvictionKey({ cacheSize: 0, keys: [] }), undefined);
});

test('identityCacheEvictionKey: at capacity exactly one key is evicted — the first in iteration (oldest) order', () => {
  const keys2000 = Array.from({ length: 2_000 }, (_, i) => `key-${i}`);
  assert.equal(identityCacheEvictionKey({ cacheSize: 2_000, keys: keys2000 }), 'key-0');
  // Iteration order is Map insertion order: the first yielded key is the oldest,
  // whatever the keys happen to be named.
  assert.equal(identityCacheEvictionKey({ cacheSize: 2_000, keys: ['inserted-first', 'inserted-second'] }), 'inserted-first');
  // Above capacity still yields a single oldest key (the resolver deletes one).
  assert.equal(identityCacheEvictionKey({ cacheSize: 2_001, keys: ['inserted-first', 'inserted-second'] }), 'inserted-first');
});

test('identityCacheEvictionKey: at capacity with no keys present there is nothing to evict, as implemented', () => {
  assert.equal(identityCacheEvictionKey({ cacheSize: 2_000, keys: [] }), undefined);
});

test('identityCacheEvictionKey: below capacity the key iterable is not consumed (oldest is only read at capacity)', () => {
  let iterated = false;
  const keys = {
    [Symbol.iterator]() {
      iterated = true;
      throw new Error('must not iterate below capacity');
    },
  };
  assert.equal(identityCacheEvictionKey({ cacheSize: 1_999, keys }), undefined);
  assert.equal(iterated, false);
});
