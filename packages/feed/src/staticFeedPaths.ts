import path from 'path';
import { StorageService } from './storage.service';

/**
 * Storage paths for the static feed snapshot, plus the feed-version bump.
 *
 * Internal module behind the StaticFeedService facade (see
 * staticFeed.service.ts); not exported from the package index. The getters
 * evaluate StorageService.getPublicRoot() on every access, exactly as the
 * former private getters on StaticFeedService did, so a caller (or test)
 * that stubs the public root is always honoured.
 */
export class StaticFeedPaths {
    /**
     * Writes the CDN cache-buster (`meta/feed-version.json`).
     *
     * Every feed and job file the web app reads is version-addressed
     * (`?v=<version>`), so this one small object is what makes a re-uploaded
     * file reachable at all: with the version unchanged, the edge keeps
     * answering the cached copy for that URL no matter what was written to R2.
     * Invalidating Next.js tags does not help either — a tag bust only re-reads
     * the same URL.
     */
    static async bumpFeedVersion(): Promise<void> {
        const versionBody = JSON.stringify({ version: Date.now().toString() });
        StorageService.writeLocalFile(StaticFeedPaths.FEED_VERSION_PATH, versionBody);
        await StorageService.uploadToR2('meta/feed-version.json', versionBody, 'application/json');
    }
    static get PUBLIC_ROOT() { return StorageService.getPublicRoot(); }
    static get FEEDS_DIR() { return path.join(StaticFeedPaths.PUBLIC_ROOT, 'feeds'); }
    static get SITEMAPS_DIR() { return path.join(StaticFeedPaths.PUBLIC_ROOT, 'sitemaps'); }
    static get META_DIR() { return path.join(StaticFeedPaths.PUBLIC_ROOT, 'meta'); }
    static get JOBS_DIR() { return path.join(StaticFeedPaths.PUBLIC_ROOT, 'jobs'); }
    static get COMPANIES_DIR() { return path.join(StaticFeedPaths.PUBLIC_ROOT, 'companies'); }
    static get CATEGORIES_DIR() { return path.join(StaticFeedPaths.PUBLIC_ROOT, 'categories'); }

    // Feeds
    static get BOOTSTRAP_PATH() { return path.join(StaticFeedPaths.FEEDS_DIR, 'bootstrap-feed.min.json'); }
    static get FEED_INDEX_PATH() { return path.join(StaticFeedPaths.FEEDS_DIR, 'feed-index.json'); }
    static get GOVERNMENT_PATH() { return path.join(StaticFeedPaths.FEEDS_DIR, 'government-feed.json'); }
    static get WALKINS_PATH() { return path.join(StaticFeedPaths.FEEDS_DIR, 'walkins-feed.json'); }
    static get EXPIRED_FEED_PATH() { return path.join(StaticFeedPaths.FEEDS_DIR, 'expired-feed.min.json'); }
    static get RESOURCES_PATH() { return path.join(StaticFeedPaths.FEEDS_DIR, 'resources-feed.json'); }
    static get LINKS_PATH() { return path.join(StaticFeedPaths.FEEDS_DIR, 'links.min.json'); }
    static get SYLLABUS_PATH() { return path.join(StaticFeedPaths.FEEDS_DIR, 'syllabus.json'); }

    // Sitemaps
    static get SITEMAP_PATH() { return path.join(StaticFeedPaths.SITEMAPS_DIR, 'sitemap.xml'); }
    static get SITEMAP_INDEX_PATH() { return path.join(StaticFeedPaths.SITEMAPS_DIR, 'sitemap-index.xml'); }
    static get SITEMAP_DATA_PATH() { return path.join(StaticFeedPaths.SITEMAPS_DIR, 'sitemap-data.json'); }

    // Metadata
    static get FEED_VERSION_PATH() { return path.join(StaticFeedPaths.META_DIR, 'feed-version.json'); }
    static get STATS_PATH() { return path.join(StaticFeedPaths.META_DIR, 'stats.json'); }
    static get USERNAMES_PATH() { return path.join(StaticFeedPaths.META_DIR, 'taken-usernames.min.json'); }
    static get GENERATED_HUBS_PATH() { return path.join(StaticFeedPaths.META_DIR, 'generated-hubs.json'); }
    static get COMPANY_SLUG_HISTORY_PATH() { return path.join(StaticFeedPaths.META_DIR, 'company-slug-history.json'); }
}
