import { logger } from '../logger.js';
import {
    ApiHttpError,
    ApiUnavailableError,
    apiHttpErrorFromResponse,
    readApiSuccessJson,
    toSafeApiError,
} from './apiResponse.js';
import { validatePlainOrigin } from './origin.js';
import { buildApiHeaders, buildApiUrl } from './request.js';
import { createTimeoutSignal } from './timeoutSignal.js';
import { currentAccessToken } from './token.js';

// The error classes and safe-error builder were extracted to
// `apiResponse.ts` (pure response mapping, unit-tested there); they are
// re-exported here so every existing importer (`api/walkins.ts`, the
// tools, worker errors) keeps its import path and class identity.
export { ApiHttpError, ApiUnavailableError, toSafeApiError };
export { jsonHeaders } from './request.js';
export type { SafeApiError } from './apiResponse.js';

/**
 * The one authenticated HTTP client for the FresherFlow API.
 *
 * The MCP server holds NO business logic and NO database access: every tool is
 * an HTTP call, authenticated with the caller's own OAuth token. This process
 * holds no service key, so it cannot act as an unattributable identity.
 *
 * Resource modules in `src/api/` own endpoint paths and payload shapes; this
 * module owns how a request is made and how an upstream failure is reported.
 */


let apiBaseUrl: string;

export function getApiBaseUrl(): string {
  return apiBaseUrl;
}

export function setApiBaseUrl(url: string): void {
    // Plain HTTP is allowed on any host here, invalid shapes throw the
    // plain-origin error, and a malformed URL keeps the parser's own
    // TypeError — the behaviour this site had before the shared validator.
    const result = validatePlainOrigin(url, { allowAnyHttp: true });
    if (!result.ok) {
        if (result.reason === 'malformed') throw result.error;
        throw new Error('FresherFlow API URL must be a plain HTTP(S) origin');
    }
    apiBaseUrl = result.url.origin;
}

/** One authenticated request. Every API module goes through this. */
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
    // Pure request building (URL joining, credential selection, header
    // assembly) lives in http/request.ts; the order is unchanged — the URL
    // is validated before the token is read.
    const url = buildApiUrl(apiBaseUrl, path);
    const headers = buildApiHeaders(currentAccessToken(), init.headers);

    let res: Response;
    const { signal, clear } = createTimeoutSignal(10_000);
    try {
        res = await fetch(url, {
            ...init,
            headers,
            signal,
            // Cloudflare Workers supports `follow` and `manual`, not `error`.
            // Manual keeps API calls on the configured origin and lets the
            // status mapper fail closed on any redirect.
            redirect: 'manual',
        });
        if (!res.ok) {
            // Logging stays at this fetch site, which knows the path; the
            // response mapper owns only wording, status and details. A 403
            // is an authorization decision, not a broken credential, and a
            // 404 carries no credential log — exactly as before.
            if (res.status === 401 || res.status === 403) {
                logger.error('FresherFlow API rejected the caller credentials', { path, status: res.status });
            } else if (res.status !== 404) {
                logger.error('FresherFlow API request failed', { path, status: res.status });
            }
            throw await apiHttpErrorFromResponse(res);
        }
        try {
            return await readApiSuccessJson<T>(res);
        } catch {
            logger.error('FresherFlow API returned an invalid or oversized JSON response', { path });
            throw new Error('Unexpected response from the FresherFlow API. Please try again shortly.');
        }
    } catch (error) {
        if (error instanceof ApiHttpError) throw error;
        logger.error('FresherFlow API unreachable or timed out', { path, error });
        throw new ApiUnavailableError();
    } finally {
        clear();
    }
}
