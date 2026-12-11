import { whoami } from './api/identity.js';
import type { McpCapabilities, McpIdentity } from './api/identity.js';
import { currentAccessToken } from './http/token.js';
import { logger } from './logger.js';

/**
 * Who this MCP connection is acting as, and what that account may do.
 *
 * ChatGPT and Claude pick tools from the list the server advertises, so the
 * role has to be known *before* the tool list is built. `worker.ts` resolves
 * it once per HTTP request and hands it to `createFresherFlowMcpServer`, which
 * registers only the tools that role may actually use.
 *
 * The role comes from the API, never from the client: the OAuth token is opaque
 * and the caller cannot claim a role. `whoami` resolves it from the same RBAC
 * grants the admin panel edits, so promoting someone to moderator in the admin
 * panel changes what their AI client can do on its next request.
 */

export type McpRole = 'moderator' | 'user';

// Canonical definition is in ./api/identity.js (the API-sourced shape);
// re-exported here so existing imports from this module keep working.
export type { McpCapabilities };

export interface ConnectionIdentity {
    userId: string;
    /** Best human label for the account: full name, else username, else id. */
    displayName: string;
    username: string | null;
    role: McpRole;
    capabilities: McpCapabilities;
}

/** Capability set for an account the API could not describe beyond "signed in". */
export const NO_PRIVILEGES: McpCapabilities = {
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

/** The API-granted capabilities over the signed-in defaults. A missing or partial set keeps the defaults; the result is a fresh object. */
export function withDefaultCapabilities(capabilities: Partial<McpCapabilities> | null | undefined): McpCapabilities {
    return { ...NO_PRIVILEGES, ...capabilities };
}

/** The connection role for an API role label: moderator only on the exact label, user otherwise. */
export function toConnectionRole(mcpRole: string): McpRole {
    return mcpRole === 'moderator' ? 'moderator' : 'user';
}

/** Best human label for the account: full name, else username, else email, else id. */
export function displayNameFor(user: McpIdentity['user']): string {
    return (
        user.fullName
        || user.username
        || user.email
        || user.id
    );
}

/** Map the API identity response to the connection identity the tool list is gated on. Pure: no fetch, no cache. */
export function toIdentity(identity: McpIdentity): ConnectionIdentity {
    const capabilities = withDefaultCapabilities(identity.capabilities);
    return {
        userId: identity.user.id,
        displayName: displayNameFor(identity.user),
        username: identity.user.username,
        role: toConnectionRole(identity.mcpRole),
        capabilities,
    };
}

// OpenSEO resolves identity from token props plus a local membership read, with
// no HTTP hop per MCP message. This worker has no database, so cache the API's
// answer briefly by token hash: one whoami per token per minute instead of one
// per initialize / tools/list / ping / tool call. RBAC changes still land within
// the TTL, and a revoked token's cached identity dies with the isolate.
export const IDENTITY_TTL_MS = 60_000;
// OpenSEO keeps the last good value on an upstream failure (DashboardCacheService
// stale-on-error). A sleeping API must not take down tools that need no API, so
// reuse a previously granted identity for a bounded grace window. Never
// synthesise or elevate capabilities: only what the API already granted.
export const IDENTITY_STALE_GRACE_MS = 5 * 60_000;
export const IDENTITY_CACHE_MAX_KEYS = 2_000;
/** What the resolver should do with a cached identity entry. Pure decision only — no Map, fetch or clock access. */
export type IdentityCacheAction = 'use-fresh' | 'use-stale' | 'fetch' | 'throw';

/** Whether to evict before storing a freshly fetched identity. Pure decision only. */
export type IdentityCacheEvictionAction = 'evict-oldest' | 'none';

/** The slice of a cache entry the freshness decisions depend on. */
export interface IdentityCacheEntryLike {
    expiresAt: number;
}

export interface DecideIdentityCacheActionInput {
    entry?: IdentityCacheEntryLike | null;
    now: number;
    fetchFailed?: boolean;
}

export interface DecideIdentityCacheEvictionInput {
    cacheSize: number;
}

export interface IdentityCacheEvictionKeyInput<K> {
    cacheSize: number;
    keys: Iterable<K>;
}

/**
 * Decide the next cache action, exactly as the resolver behaved inline:
 * fresh is `expiresAt > now` (strict), and on fetch failure stale is
 * `expiresAt + IDENTITY_STALE_GRACE_MS > now` (strict) against the same
 * pre-fetch `now`. A stale entry without a fetch failure still fetches, so a
 * successful fetch refreshes it; without an entry a failed fetch throws.
 */
export function decideIdentityCacheAction(input: DecideIdentityCacheActionInput): IdentityCacheAction {
    if (input.fetchFailed) {
        return input.entry && input.entry.expiresAt + IDENTITY_STALE_GRACE_MS > input.now ? 'use-stale' : 'throw';
    }
    return input.entry && input.entry.expiresAt > input.now ? 'use-fresh' : 'fetch';
}

/** Evict exactly one entry before a successful store iff the cache is at capacity (`cacheSize >= IDENTITY_CACHE_MAX_KEYS`). */
export function decideIdentityCacheEviction(input: DecideIdentityCacheEvictionInput): IdentityCacheEvictionAction {
    return input.cacheSize >= IDENTITY_CACHE_MAX_KEYS ? 'evict-oldest' : 'none';
}

/**
 * The single key to evict: the first in iteration order (oldest inserted),
 * or `undefined` below capacity / with no keys present. Below capacity the
 * iterable is not consumed, matching the resolver only reading the oldest
 * key at capacity.
 */
export function identityCacheEvictionKey<K>(input: IdentityCacheEvictionKeyInput<K>): K | undefined {
    if (decideIdentityCacheEviction({ cacheSize: input.cacheSize }) === 'none') return undefined;
    return input.keys[Symbol.iterator]().next().value;
}

const identityCache = new Map<string, { identity: ConnectionIdentity; expiresAt: number }>();

/** Hash the opaque token so the cache never holds a credential. */
async function tokenKey(token: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
    return Array.from(new Uint8Array(digest))
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('');
}

/**
 * Resolve the current identity for one HTTP request.
 *
 * The caller must already be inside `runWithAccessToken`. A cached identity is
 * keyed by the token itself, so one caller can never observe another's role.
 * A failure propagates; an unverified identity is never assumed.
 */
export async function resolveConnectionIdentity(): Promise<ConnectionIdentity> {
    const token = currentAccessToken();
    // Without a request-scoped token, let whoami() raise the proper 401.
    if (!token) return toIdentity(await whoami());

    const key = await tokenKey(token);
    const cached = identityCache.get(key);
    const now = Date.now();
    if (cached && decideIdentityCacheAction({ entry: cached, now }) === 'use-fresh') return cached.identity;

    try {
        const identity = toIdentity(await whoami());
        const evictKey = identityCacheEvictionKey({ cacheSize: identityCache.size, keys: identityCache.keys() });
        if (evictKey !== undefined) identityCache.delete(evictKey);
        identityCache.set(key, { identity, expiresAt: Date.now() + IDENTITY_TTL_MS });
        return identity;
    } catch (error) {
        if (cached && decideIdentityCacheAction({ entry: cached, now, fetchFailed: true }) === 'use-stale') {
            logger.warn('Using cached identity while the FresherFlow API is unavailable', {
                tokenHashPrefix: key.slice(0, 8),
            });
            return cached.identity;
        }
        throw error;
    }
}
