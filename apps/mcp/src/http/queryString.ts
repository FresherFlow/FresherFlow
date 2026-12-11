/**
 * Query-string building for the API modules in `src/api/`, shared by every
 * site that turns optional filters into a `?…` suffix.
 *
 * Entries are `[key, value]` pairs in wire order; `undefined` values are
 * skipped and every other value (including `''` and `0`) is kept, matching
 * the per-site gates the callers had before. Callers whose old gate was
 * truthiness pass `value || undefined` so `''`/`0` stay dropped there.
 *
 * Encoding is `URLSearchParams` (application/x-www-form-urlencoded), which
 * is what most call sites already used. The submissions sites used
 * `encodeURIComponent` templates; those migrate safely only because their
 * sole callers pass the status zod enum (`PENDING_REVIEW`, `PUBLISHED`,
 * `REJECTED`, `MERGED` — `[A-Z_]` only), on which both encoders agree byte
 * for byte. On free text they differ (space: `+` vs `%20`), so a future
 * free-text caller must not be routed through those two sites unchecked.
 */

export type QueryParamValue = string | number;

/** One `[key, value]` pair; `undefined` values are omitted from the output. */
export type QueryParamEntry = readonly [key: string, value: QueryParamValue | undefined];

/**
 * Build a `?…` suffix from ordered entries, or `''` when nothing survives,
 * so callers can interpolate it directly after a path.
 */
export function buildQueryString(entries: Iterable<QueryParamEntry>): string {
    const params = new URLSearchParams();
    for (const [key, value] of entries) {
        if (value !== undefined) params.set(key, String(value));
    }
    const query = params.toString();
    return query ? `?${query}` : '';
}