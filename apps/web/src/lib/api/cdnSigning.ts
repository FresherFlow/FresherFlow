import { CDN_URL, IS_DB_FEED } from '@/lib/utils/runtimeConfig';

/**
 * Version-addresses a public CDN feed URL.
 *
 * Every artifact this helper touches (bootstrap feed, feed index, expired
 * and government feeds, per-job shards, metadata JSON) is public data: the
 * edge worker serves these paths unsigned, and there is no signing secret
 * in this deployment. So the "signature" is just the feed version — the
 * URL is stable until the next publish changes the version, which is what
 * makes the CDN/Next data-cache entries immutable per version. Kept async
 * and named as-is because feedServer.ts awaits it.
 */
export async function signUrlWithVersion(url: string, version: string): Promise<string> {
    // FEED_SOURCE=db reads the API directly; no version to pin to.
    if (IS_DB_FEED) return url;

    const parsedUrl = new URL(url, CDN_URL);
    parsedUrl.searchParams.set('v', version);
    return parsedUrl.toString();
}
