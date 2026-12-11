/**
 * Plain-origin validation, shared by every site that turns configuration
 * text into an origin: the authenticated API base URL (`http/client.ts`),
 * the public catalog base (`cdn/client.ts`) and the Worker's public origins
 * (`worker.ts`). All three rejected the same shapes — credentials, a path
 * other than `/`, a query or a fragment — and differed only in which
 * protocols they accept and what an invalid value becomes.
 */

const LOOPBACK_HOSTNAMES: readonly string[] = ['localhost', '127.0.0.1', '[::1]'];

export interface PlainOriginOptions {
    /**
     * Allow `http:` on any host, not only on loopback. The default (used by
     * the catalog and the Worker) accepts `https:` anywhere plus `http:` on
     * loopback only; the API base URL opts in because its configured origin
     * may be plain HTTP on a non-loopback host.
     */
    allowAnyHttp?: boolean;
}

/**
 * The outcome of validating one candidate origin. `malformed` keeps the
 * parser's own error so a caller that used to let `new URL(...)` throw can
 * rethrow it untouched; `invalid` is a parseable URL with the wrong
 * protocol or shape. Callers map each outcome to their own behaviour
 * (throw with a site-specific message, or fall back to an empty string).
 */
export type PlainOriginResult =
    | { ok: true; url: URL }
    | { ok: false; reason: 'malformed'; error: unknown }
    | { ok: false; reason: 'invalid' };

export function validatePlainOrigin(value: string, options: PlainOriginOptions = {}): PlainOriginResult {
    let url: URL;
    try {
        url = new URL(value);
    } catch (error) {
        return { ok: false, reason: 'malformed', error };
    }
    const loopbackHttp = url.protocol === 'http:' && LOOPBACK_HOSTNAMES.includes(url.hostname);
    const protocolAllowed = options.allowAnyHttp
        ? url.protocol === 'http:' || url.protocol === 'https:'
        : url.protocol === 'https:' || loopbackHttp;
    if (!protocolAllowed
        || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
        return { ok: false, reason: 'invalid' };
    }
    return { ok: true, url };
}
