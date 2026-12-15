/**
 * Pure catalog-response validation for the public catalog transport
 * (`cdn/client.ts`), following the `http/apiResponse.ts` precedent: this
 * module owns how an upstream catalog response is judged — content type,
 * declared length, empty body, the oversize error and the final JSON parse —
 * and nothing else. It owns no fetch, no timeout signal and no body
 * cancellation; `readCatalogJson` in `client.ts` orchestrates the read and
 * cancels the body when a gate here rejects, exactly as the inline checks did.
 *
 * The catalog wording and error types are preserved byte-for-byte, which is
 * why `readApiSuccessJson` / `parseApiSuccessBody` are not reused: their gate
 * is case-sensitive, they wrap every failure in `ApiUnavailableError`, and
 * they read at most 5 MiB. The catalog gate lowercases before its substring
 * test, its failures are plain `Error`s (and the `SyntaxError` from parsing
 * propagates unwrapped), and the byte limit is the caller's `maxBytes`
 * (12 MiB by default in `client.ts`).
 *
 * The bounded read itself is stream I/O, not a pure check, so it stays with
 * the caller: `readCatalogJson` delegates to the shared `readBoundedText`
 * in `http/` and passes `createCatalogTooLargeError` as its limit-error
 * factory, the same error the content-length pre-check raises here.
 */

/** The gate the inline check ran: missing header counts as an empty type. */
export function assertCatalogContentType(contentType: string | null): void {
    if (!(contentType ?? '').toLowerCase().includes('application/json')) {
        throw new Error('Public catalog returned an unexpected content type.');
    }
}

/**
 * Fast-fail on a declared length over `maxBytes`, before any body is read.
 * `Number(null)` and empty or malformed values are 0 / NaN, so only a finite
 * length over the limit rejects — exactly as the inline check behaved.
 */
export function assertCatalogContentLength(contentLength: string | null, maxBytes: number): void {
    const length = Number(contentLength);
    if (Number.isFinite(length) && length > maxBytes) {
        throw createCatalogTooLargeError();
    }
}

/** A response with no body stream at all has nothing to parse. */
export function assertCatalogBodyPresent(body: unknown): void {
    if (!body) throw new Error('Public catalog response is empty');
}

/** The one oversize wording, shared by the pre-check and the bounded reader. */
export function createCatalogTooLargeError(): Error {
    return new Error('Public catalog response is too large');
}

/**
 * Parse an already-read catalog body: the content type must include
 * `application/json` (case-insensitively, as the original gate did) and the
 * text must parse as JSON. Unlike `parseApiSuccessBody`, failures are not
 * wrapped — the catalog's plain `Error` wording and the parser's
 * `SyntaxError` reach the caller unchanged.
 */
export function parseCatalogJsonBody(contentType: string | null, text: string): unknown {
    assertCatalogContentType(contentType);
    return JSON.parse(text) as unknown;
}
