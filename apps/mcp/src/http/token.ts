/**
 * Request-scoped access-token context for the authenticated API client
 * (`http/client.ts`).
 *
 * This module is the home of the one storage instance: a single
 * `AsyncLocalStorage<string>` singleton, so the run/read helpers below
 * always share one store and concurrent Worker requests never share
 * identity. The token is stored verbatim — no trimming or normalisation
 * on the way in; trimming happens only when a token is parsed from a
 * request header (`parseBearerToken`). Reads outside a run (or after it
 * ends) answer `null`; a stored `''` reads back as `''` (only
 * `null`/`undefined` collapse to `null`), and the falsy-token gates
 * downstream (`bearerAuthorizationHeader` in `http/request.ts`, the
 * dispatch gate) are what turn that into the signed-in 401 / a bare run.
 *
 * `apiFetch` reads through `currentAccessToken`; the worker dispatch
 * enters the scope through `runWithAccessTokenIfPresent`.
 */

import { AsyncLocalStorage } from 'node:async_hooks';

/** Bind each caller's token to its request so concurrent Worker requests never share identity. */
const accessTokenStore = new AsyncLocalStorage<string>();

export function currentAccessToken(): string | null {
  return accessTokenStore.getStore() ?? null;
}

export function runWithAccessToken<T>(token: string, fn: () => Promise<T>): Promise<T> {
  return accessTokenStore.run(token, fn);
}

/**
 * Run `fn` inside the token scope when a token is present, and bare
 * (outside any scope) when it is not. This is the dispatch presence
 * decision verbatim: a falsy token never enters the scope, so reads
 * inside `fn` see `null` rather than a stored empty token.
 */
export function runWithAccessTokenIfPresent<T>(token: string | null, fn: () => Promise<T>): Promise<T> {
  return token ? runWithAccessToken(token, fn) : fn();
}

/**
 * Parse the credential from an `Authorization` header value. Pure core
 * of `bearerFromHeaders`: the value is trimmed, the `Bearer` scheme is
 * matched case-insensitively, and the captured credential is trimmed
 * again. Anything else — a missing value, a non-Bearer scheme, or no
 * credential after the scheme — answers `null`.
 */
export function parseBearerToken(authorization: string | null): string | null {
  if (!authorization) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
  return match ? match[1].trim() : null;
}

/** Read a bearer token from request headers. Case-insensitive per RFC 7235. */
export function bearerFromHeaders(headers: Headers): string | null {
  return parseBearerToken(headers.get('authorization'));
}
