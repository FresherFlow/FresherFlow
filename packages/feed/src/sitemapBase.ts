/**
 * Refuse to generate sitemaps against an origin that is not the public site.
 *
 * This exists because it already went wrong. `getPublicSiteUrl()` falls back to
 * `http://localhost:3000` whenever `PUBLIC_FRONTEND_URL`, `PUBLIC_WEB_URL` and
 * `FRONTEND_URL` are all unset or unparseable. A publish run under that
 * condition uploaded eight sitemaps in which **every single `<loc>` was
 * `http://localhost:3000/...`** — 180 URLs pointing at a machine that does not
 * exist. Google cannot fetch those, so the entire sitemap contributed nothing,
 * and it did so silently: the run reported success, the files were 200 on the
 * CDN, and nothing errored anywhere.
 *
 * The web app cannot repair it either. `app/api/public/sitemap/route.ts`
 * rewrites `SITE_URL` to the request host, so it corrects an already-correct
 * production origin — but it has no way to recognise and replace a `localhost`
 * origin, so the bad value passes straight through to the crawler.
 *
 * So this fails loudly instead. `refresh()` catches and logs the throw, which
 * means the publish aborts and leaves the previous (valid) sitemaps in place —
 * a loud failure beats silently publishing an unindexable one.
 *
 * Every sitemap producer must call this with `getPublicSiteUrl()`: the one
 * below is the sitemap owner, and `FeedGeneratorService.generateSitemap` serves
 * the same index to the API route. It used to read `FRONTEND_URL` itself, so an
 * empty value produced `src=""`-style locs that nothing guarded.
 */
export function assertSitemapBaseUrl(baseUrl: string): void {
    if (!baseUrl) {
        throw new Error(
            '[sitemap] Refusing to generate sitemaps: getPublicSiteUrl() is empty. ' +
                'Set PUBLIC_WEB_URL (or PUBLIC_FRONTEND_URL / FRONTEND_URL) to the public web origin.'
        );
    }

    let hostname: string;
    try {
        hostname = new URL(baseUrl).hostname.toLowerCase();
    } catch {
        throw new Error(
            `[sitemap] Refusing to generate sitemaps: getPublicSiteUrl() returned the ` +
                `unparseable value ${JSON.stringify(baseUrl)}. Set PUBLIC_WEB_URL to the public ` +
                'web origin.'
        );
    }

    if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === '0.0.0.0') {
        throw new Error(
            `[sitemap] Refusing to generate sitemaps: getPublicSiteUrl() resolved to the ` +
                `local origin ${JSON.stringify(baseUrl)}. Publishing this would put localhost URLs in ` +
                'every <loc>, which no crawler can fetch. Set PUBLIC_WEB_URL to the public web ' +
                'origin.'
        );
    }

    if (hostname === '127.0.0.1' || /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname)) {
        throw new Error(
            `[sitemap] Refusing to generate sitemaps: getPublicSiteUrl() resolved to a ` +
                `private/loopback address ${JSON.stringify(baseUrl)}. Set PUBLIC_WEB_URL to the ` +
                'public web origin.'
        );
    }
}
