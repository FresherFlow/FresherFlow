/**
 * Module-level cache for regexes compiled from CDN metadata.
 *
 * matchFromCdn() used to construct thousands of RegExp objects per job (one
 * per skill, course and city). Patterns are derived from keyword strings and
 * have no mutable state (no /g or /y flags), so a compiled pattern is safe to
 * reuse for the lifetime of the process.
 */
const compiled = new Map<string, RegExp>();

export function cachedRegex(source: string, flags: string): RegExp {
    const key = flags + '\u0000' + source;
    let pattern = compiled.get(key);
    if (!pattern) {
        pattern = new RegExp(source, flags);
        compiled.set(key, pattern);
    }
    return pattern;
}
