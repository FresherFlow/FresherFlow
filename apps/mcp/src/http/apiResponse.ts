/**
 * Pure error-mapping and response-parsing for the authenticated API client
 * (`http/client.ts`), shared with the anonymous walk-ins branch
 * (`api/walkins.ts`, via the `client.ts` re-export of `toSafeApiError`).
 *
 * This module owns how an upstream response becomes an error or a parsed
 * body: the status-to-`ApiHttpError` mapping, the safe upstream wording
 * (`toSafeApiError`), and the bounded JSON success read. It owns no fetch,
 * no auth header and no timeout signal — `apiFetch` orchestrates those and
 * delegates here. Callers log at the fetch site, where the request path is
 * known; the helpers here only decide wording, status and details.
 *
 * Mapping preserved from the inline `apiFetch` / `toSafeApiError` code:
 *
 * | Response        | Result                                                          |
 * | 404             | fixed "not found" wording, body discarded unread, no details  |
 * | 401             | fixed reconnect wording, body discarded unread, no details  |
 * | 403 / other !ok | safe upstream message + `details` passthrough                 |
 * | 2xx non-JSON, unparseable or over 5_242_880 bytes | `ApiUnavailableError` |
 */

import { readBoundedText } from './readBoundedText.js';

/**
 * Strip filesystem paths and V8 stack frames from an upstream message so
 * server internals can never leak to MCP clients. URLs are left intact.
 */
export function scrubErrorText(value: string): string {
    return value
        .replace(/[A-Za-z]:\\[^\s"'<>]*/g, '[path]')
        .replace(/\/[^\s"'<>]*node_modules\/[^\s"'<>]*/g, '[path]')
        .replace(/\n\s*at\s+[^\n]*/g, '')
        .trim();
}

/** One field-level failure, as the API reports it. */
interface ApiFieldIssue {
    field: string;
    message: string;
}

export interface SafeApiError {
    message: string;
    details?: unknown;
}

function asFieldIssues(details: unknown): ApiFieldIssue[] {
    if (!Array.isArray(details)) return [];
    return details.flatMap((entry) => {
        if (typeof entry === 'string' && entry.trim()) return [{ field: '', message: entry.trim() }];
        if (!entry || typeof entry !== 'object') return [];
        const record = entry as Record<string, unknown>;
        const field = typeof record.field === 'string' ? record.field : '';
        const message = typeof record.message === 'string' ? record.message : '';
        if (!message.trim()) return [];
        return [{ field, message: message.trim() }];
    });
}

/**
 * Build a safe, useful error from an already-read non-2xx response body.
 * Pure core of `toSafeApiError`: `text` is the bounded body read and
 * `contentType` the response's content type (or `null` when absent).
 *
 * The API returns `{ error: { message, details } }`, where `details` names every
 * failing field. Dropping `details` (and slicing the message at 300 chars) is
 * why an agent used to see only the first problem, or a bare "API error (400)".
 */
export function safeApiErrorFromBody(
    status: number,
    contentType: string | null,
    text: string,
): SafeApiError {
    const fallback = `FresherFlow API error (${status})`;
    try {
        const type = contentType ?? '';
        if (!text || type.includes('text/html') || /^\s*</.test(text)) return { message: fallback };
        const body = JSON.parse(text) as {
            error?: { message?: unknown; details?: unknown };
            message?: unknown;
            details?: unknown;
        };
        const details = body?.error?.details ?? body?.details;
        const raw = body?.error?.message ?? body?.message;
        const base = typeof raw === 'string' && raw.trim() ? scrubErrorText(raw) : fallback;

        // Append any detail the message does not already mention, one line per
        // field. Duplicates are common because Zod's message is the same list.
        const missing = asFieldIssues(details).filter((issue) => {
            if (!issue.field) return false;
            return !base.includes(issue.field);
        });
        const withDetails = missing.length > 0
            ? `${base}\n${missing.map((issue) => `- ${issue.field}: ${issue.message}`).join('\n')}`
            : base;

        // 2000 chars fits a full field list; 300 used to cut later fields off.
        return { message: withDetails.slice(0, 2000) || fallback, details };
    } catch {
        return { message: fallback };
    }
}

/**
 * Build a safe, useful error from a non-2xx upstream response.
 *
 * Reads at most 16_384 bytes; an oversize, empty, HTML or unparseable body
 * collapses to the bare `FresherFlow API error (<status>)` fallback.
 */
export async function toSafeApiError(res: Response): Promise<SafeApiError> {
    const fallback = `FresherFlow API error (${res.status})`;
    try {
        const contentType = res.headers.get('content-type') ?? '';
        const text = await readBoundedText(res, 16_384);
        return safeApiErrorFromBody(res.status, contentType, text);
    } catch {
        return { message: fallback };
    }
}

function discardResponseBody(res: Response): void {
    if (!res.body) return;
    try {
        void res.body.cancel().catch(() => {});
    } catch {
        // Body cleanup is best-effort; the HTTP status remains authoritative.
    }
}

/**
 * A failure that carries the HTTP status it should be answered with.
 *
 * `worker.ts` maps this to a response by `status` — never by message text:
 * the API's wording is human-readable and changes, and matching on it is what
 * once turned an inactive account's 403 ("…not active…") into a 401
 * "reconnect" challenge. Transport failures (unreachable, timeout,
 * unparseable body) stay plain `Error`s: they have no upstream status and
 * map to a generic internal error.
 */
/** A transport-level failure: the API did not return an HTTP status at all. */
export class ApiUnavailableError extends Error {
    constructor(message = 'Cannot reach the FresherFlow API. Please try again shortly.') {
        super(message);
        this.name = 'ApiUnavailableError';
    }
}

export class ApiHttpError extends Error {
    readonly status: number;
    /** Field-level issues from the API, when the error carries them. */
    readonly details?: unknown;

    constructor(message: string, status: number, details?: unknown) {
        super(message);
        this.name = 'ApiHttpError';
        this.status = status;
        this.details = details;
    }
}

/**
 * Map an HTTP status to the `ApiHttpError` callers throw. Pure: `safe` is
 * the already-built safe error for statuses that surface upstream wording.
 *
 * 404 and 401 have fixed wording and ignore `safe` entirely — a 401 body is
 * never read, so upstream text cannot talk a user out of reconnecting. A
 * 403 is an authorization decision, not a broken credential, so it (like
 * every other status) uses the safe message and passes `details` through.
 * Without `safe`, other statuses fall back to `FresherFlow API error (<n>)`.
 */
export function apiHttpErrorForStatus(status: number, safe?: SafeApiError): ApiHttpError {
    if (status === 404) {
        return new ApiHttpError('The requested FresherFlow API endpoint was not found.', 404);
    }
    if (status === 401) {
        return new ApiHttpError(
            'FresherFlow rejected this connection\'s access token. Disconnect and reconnect '
            + 'FresherFlow in your AI client to sign in again.',
            401,
        );
    }
    return new ApiHttpError(
        safe?.message ?? `FresherFlow API error (${status})`,
        status,
        safe?.details,
    );
}

/**
 * Map a non-ok upstream response to its `ApiHttpError`. Call only for
 * `!res.ok` responses. The 404 and 401 bodies are discarded unread (their
 * wording is fixed); 403 and every other failure read the safe error body.
 * Logging stays with the caller, which knows the request path.
 */
export async function apiHttpErrorFromResponse(res: Response): Promise<ApiHttpError> {
    if (res.status === 404 || res.status === 401) {
        discardResponseBody(res);
        return apiHttpErrorForStatus(res.status);
    }
    const safe = await toSafeApiError(res);
    return apiHttpErrorForStatus(res.status, safe);
}

/**
 * Parse an already-read success body. Pure core of `readApiSuccessJson`:
 * the content type must include `application/json` and the text must parse
 * as JSON; anything else is an `ApiUnavailableError`.
 */
export function parseApiSuccessBody<T>(contentType: string | null, text: string): T {
    try {
        const type = contentType ?? '';
        if (!type.includes('application/json')) throw new Error('Unexpected content type');
        return JSON.parse(text) as T;
    } catch {
        throw new ApiUnavailableError();
    }
}

/**
 * Read and parse a success response body: JSON content type required, at
 * most 5_242_880 bytes. A wrong content type, an unparseable body and an
 * oversize body all surface as `ApiUnavailableError` — the API answered,
 * but nothing usable came back.
 */
export async function readApiSuccessJson<T>(res: Response): Promise<T> {
    try {
        const contentType = res.headers.get('content-type') ?? '';
        if (!contentType.includes('application/json')) throw new Error('Unexpected content type');
        return parseApiSuccessBody(contentType, await readBoundedText(res, 5_242_880));
    } catch {
        throw new ApiUnavailableError();
    }
}