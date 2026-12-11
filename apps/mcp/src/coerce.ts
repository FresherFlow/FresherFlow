/**
 * Canonical narrowing of unknown JSON payloads (public CDN files, API
 * responses): one seam for 'this field should be a string / number / list,
 * but the payload is untrusted'.
 *
 * The interface is deliberately small and total: every helper accepts
 * unknown and never throws, so callers do not re-check types. None of
 * them trims: values pass through byte-for-byte, and callers that need a
 * trimmed comparison trim explicitly at the call site. The one exception
 * is the blank check in asNonBlankText, which rejects whitespace-only
 * strings without trimming the survivors.
 *
 * Lives at the src root (like logger.ts) because its consumers span
 * cdn/, api/ and tools/: in cdn/ the API layer would import the
 * public-catalog layer, and in http/ it would claim a transport concern
 * it does not have.
 */

/** A string, or '' when the value is not a string. No trimming. */
export function asText(value: unknown): string {
    return typeof value === 'string' ? value : '';
}

/** A non-empty string, or null. Whitespace-only strings are kept as-is. */
export function asNullableText(value: unknown): string | null {
    return typeof value === 'string' && value ? value : null;
}

/**
 * A string with at least one non-whitespace character, or null. The
 * surviving value is returned untrimmed. This is the blank-rejection
 * gate the account profile mapping always used, kept distinct from
 * asNullableText because that helper preserves whitespace-only text.
 */
export function asNonBlankText(value: unknown): string | null {
    return typeof value === 'string' && value.trim() ? value : null;
}

/**
 * The string elements of an array, or []. Non-strings are dropped;
 * strings are kept verbatim, including '' and whitespace-only entries.
 */
export function asTextList(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

/** A finite number, or null. NaN, +/-Infinity and numeric strings are rejected. */
export function asNumber(value: unknown): number | null {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
