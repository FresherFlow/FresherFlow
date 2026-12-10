/**
 * Shared constants, error shape and crypto helpers for the MCP OAuth
 * service modules extracted from mcpOAuth.service.ts.
 *
 * Nothing here may import from mcpOAuth.service.ts: the facade re-exports
 * the public names below, so an import back would be a cycle. Helpers that
 * were private to the original module (the TTL constants, `sha256`,
 * `randomToken`) are exported for sibling modules only and are not
 * re-exported by the facade.
 */

import crypto from 'crypto';

/** The one scope this surface grants. Advertised in the discovery documents. */
export const MCP_OAUTH_SCOPE = 'mcp';

// OpenSEO raised its MCP access token to 24 hours specifically to cut
// reconnect interruptions. An hourly token means every long-running AI session
// has to re-authorize, which also spends the IP-keyed OAuth rate-limit budget.
export const ACCESS_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const REFRESH_TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 days
export const CODE_TTL_MS = 5 * 60 * 1000; // 5 minutes
/** Refresh a token's lastUsedAt no more often than this, to avoid a write per call. */
export const LAST_USED_WRITE_INTERVAL_MS = 60 * 1000;

/**
 * A failure the OAuth endpoints must surface in RFC 6749 shape
 * (`{ error, error_description }`) rather than the API's usual envelope.
 */
export class OAuthError extends Error {
    readonly status: number;
    readonly error: string;

    constructor(status: number, error: string, description: string) {
        super(description);
        this.name = 'OAuthError';
        this.status = status;
        this.error = error;
    }
}

export function sha256(value: string): string {
    return crypto.createHash('sha256').update(value).digest('hex');
}

export function randomToken(bytes = 32): string {
    return crypto.randomBytes(bytes).toString('base64url');
}

/**
 * PKCE S256 verification. The client sends the SHA-256 of its verifier,
 * base64url-encoded; we recompute and compare in constant time.
 *
 * `plain` is not supported on purpose: the MCP authorization spec requires S256,
 * and accepting `plain` would let an intercepted code be replayed with it.
 */
export function verifyPkceChallenge(codeVerifier: string, codeChallenge: string): boolean {
    if (!codeVerifier || !codeChallenge) return false;
    const computed = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
    const presented = Buffer.from(computed);
    const expected = Buffer.from(codeChallenge);
    if (presented.length !== expected.length) return false;
    return crypto.timingSafeEqual(presented, expected);
}
