/**
 * Pure request building for the authenticated API client
 * (`http/client.ts`), shared with the anonymous walk-ins branch
 * (`api/walkins.ts`).
 *
 * This module owns how a request is assembled: joining the configured API
 * origin with a tool-module path, selecting the credential header, and
 * merging caller headers over the defaults. It owns no fetch, no module
 * state and no timeout signal: `apiFetch` reads the configured base URL
 * and the request-scoped token, passes them in here, and keeps fetch
 * execution, logging and error propagation at its own site.
 *
 * There is no service-key fallback and no anonymous mode in `apiFetch`:
 * the only credential this server holds is the caller's own token, and a
 * missing token is the signed-in 401 from `bearerAuthorizationHeader`.
 * The anonymous walk-ins branch stays distinguishable by calling only
 * `defaultApiHeaders` (no Authorization) and keeping its own manual
 * redirect and 200-only handling.
 *
 * Mapping preserved from the inline `apiFetch` code:
 *
 * | Input                                        | Result            |
 * | base unset                                   | not-configured error |
 * | path off-origin or without a leading '/'     | stay-on-origin error |
 * | token absent (null, undefined or '')         | signed-in 401 `ApiHttpError` |
 * | caller headers                               | merged last, over defaults and Authorization |
 */

import { ApiHttpError } from './apiResponse.js';

// The API's CSRF gate rejects any non-safe method without this header. Browsers
// cannot set it cross-origin, so it does not weaken CSRF. Without it the POST
// returns 403.
export const FIRST_PARTY_CLIENT_HEADER = 'fresherflow-client';

/**
 * Join the configured API origin with a tool-module path. Tool modules pass
 * fixed relative paths (query suffix included); enforce that invariant so a
 * bad path cannot turn the authenticated client into an arbitrary fetch
 * proxy. The stored base is a plain origin (see `setApiBaseUrl`), which is
 * what the verbatim origin comparison expects.
 */
export function buildApiUrl(apiBaseUrl: string, path: string): URL {
    if (!apiBaseUrl) throw new Error('FresherFlow API URL is not configured');
    const url = new URL(path, apiBaseUrl);
    if (url.origin !== apiBaseUrl || !path.startsWith('/')) {
        throw new Error('FresherFlow API requests must stay on the configured origin');
    }
    return url;
}

/**
 * The Authorization header for the caller's own token. No token in the
 * request scope is a credential problem, not a server bug: answer with the
 * same 401 challenge as an upstream rejection.
 */
export function bearerAuthorizationHeader(callerToken: string | null | undefined): string {
    if (!callerToken) {
        throw new ApiHttpError(
            'FresherFlow tools need a signed-in account. Ask the user to connect FresherFlow '
            + 'and sign in, then retry.',
            401,
        );
    }
    return `Bearer ${callerToken}`;
}

/** Default headers for every API request, authenticated or anonymous. */
export function defaultApiHeaders(): Record<string, string> {
    return {
        Accept: 'application/json',
        'X-Requested-From': FIRST_PARTY_CLIENT_HEADER,
    };
}

/** JSON headers for endpoints that take a body. The token is added by `buildApiHeaders`. */
export const jsonHeaders = (): Record<string, string> => ({ 'Content-Type': 'application/json' });

/**
 * Assemble the authenticated header set: the defaults, then the caller's
 * bearer credential, then any caller-supplied headers merged over both
 * (so `jsonHeaders()` adds its content type, and a caller header still
 * wins over a default or the Authorization value, exactly as the inline
 * merge in `apiFetch` behaved). The credential check runs before the
 * merge, so caller headers cannot rescue a missing token.
 */
export function buildApiHeaders(
    callerToken: string | null | undefined,
    callerHeaders?: HeadersInit | null,
): Record<string, string> {
    const headers = defaultApiHeaders();

    // The only credential this server ever holds is the caller's own token.
    headers['Authorization'] = bearerAuthorizationHeader(callerToken);

    if (callerHeaders) {
        for (const [key, value] of Object.entries(callerHeaders as Record<string, string>)) {
            headers[key] = value;
        }
    }

    return headers;
}
