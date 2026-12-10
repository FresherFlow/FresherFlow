import { FeedGeneratorService, type FeedOpportunityInput } from './feedGenerator.service';
import { StaticFeedPaths } from './staticFeedPaths';
import { scheduleStaticFeedRefresh } from './staticFeedSchedule';
import {
    getCachedStaticFeedStats,
    invalidateStaticFeedStatsCache,
    refreshStaticFeeds,
    refreshStaticFeedUsernames,
} from './staticFeedRefresh';
import { uploadSingleJob as uploadSingleJobShard } from './staticFeedJobShards';

/**
 * Static feed service facade.
 *
 * Each concern lives in its own sibling module; this facade re-exports the
 * established StaticFeedService interface and keeps the legacy class
 * delegating to those modules, so existing imports from
 * './staticFeed.service' keep working unchanged:
 *
 * - ./staticFeedPaths (storage paths and the feed-version bump)
 * - ./staticFeedPredicates (live/walk-in/government row predicates)
 * - ./staticFeedSitemap (sitemap XML + sitemap-data generation)
 * - ./staticFeedCompanyShards (company shards, garbage collection and
 *   company slug history)
 * - ./staticFeedJobShards (per-job shards, garbage collection and the
 *   single-job upload)
 * - ./staticFeedSchedule (debounce state for scheduleRefresh)
 * - ./staticFeedRefresh (refresh orchestration, stats cache and the
 *   usernames-only refresh)
 *
 * Nothing in those modules may import from staticFeed.service.ts: this
 * facade imports them, so an import back would be a cycle. The debounce
 * runner and the stats generator are handed in by this facade so they
 * still cross the StaticFeedService seam at call time.
 */

/**
 * Service to generate "Distributed Static Data Shards" for discovery.
 * Decoupled from live API for high performance and low infrastructure cost.
 *
 * DEBOUNCE: scheduleRefresh() collapses rapid admin actions (bulk publish,
 * delete, expire) into a single DB query + R2 upload, saving Neon compute hours.
 * Tune via FEED_REFRESH_DEBOUNCE_MS env var (default: 5000ms).
 *
 * Target: the scheduled default is 'bootstrap' rather than 'all' — it rebuilds
 * the discovery feeds a job change can affect (bootstrap, feed-index, walk-ins,
 * expired, stats, sitemap) and skips the unrelated ones (resources). Callers
 * that touch neither use refresh('all') explicitly.
 */
type FeedStats = Awaited<ReturnType<typeof FeedGeneratorService.generateStats>>;

export class StaticFeedService {
    public static get EXPIRED_FEED_PATH() { return StaticFeedPaths.EXPIRED_FEED_PATH; }

    /**
     * Schedules a debounced feed refresh.
     * Multiple calls within the debounce window collapse into one refresh.
     * Use this from all admin action routes (publish/delete/expire/reject/spam/bulk).
     * Direct refresh() is reserved for cron/manual triggers.
     *
     * The returned promise settles when the rebuild has finished — successfully
     * or not. It never rejects: a failed rebuild must not surface as an
     * unhandled rejection in a route that only wanted to schedule one.
     */
    static scheduleRefresh(target: string = 'bootstrap'): Promise<void> {
        return scheduleStaticFeedRefresh(target, (scheduledTarget) => StaticFeedService.refresh(scheduledTarget));
    }

    // Retain delegates for backwards compatibility
    static async generateBootstrapFeed() {
        return FeedGeneratorService.generateBootstrapFeed();
    }

    static async generateWalkinFeed() {
        return FeedGeneratorService.generateWalkinFeed();
    }

    static async generateGovernmentFeed() {
        return FeedGeneratorService.generateGovernmentFeed();
    }

    static async generateExpiredFeed() {
        return FeedGeneratorService.generateExpiredFeed();
    }

    static async generateFeedIndex() {
        return FeedGeneratorService.generateFeedIndex();
    }

    static async generateOpportunityDetail(idOrSlug: string) {
        return FeedGeneratorService.generateOpportunityDetail(idOrSlug);
    }

    static async generateCompaniesMetadata() {
        return FeedGeneratorService.generateCompaniesMetadata();
    }

    static async generateSkillsMetadata() {
        return FeedGeneratorService.generateSkillsMetadata();
    }

    static async generateCompanyShards() {
        return FeedGeneratorService.generateCompanyShards();
    }

    static async generateCategoryShards() {
        return FeedGeneratorService.generateCategoryShards();
    }

    static async generateSitemap() {
        return FeedGeneratorService.generateSitemap();
    }

    static async generateSitemapData() {
        return FeedGeneratorService.generateSitemapData();
    }

    static async generateLinksFeed() {
        return FeedGeneratorService.generateLinksFeed();
    }

    static async generateStats() {
        return FeedGeneratorService.generateStats();
    }

    /**
     * /meta/stats.json used to run six counts plus ten government-category
     * counts on every request. Collapse bursts to one generation per minute
     * and share the in-flight promise across concurrent callers.
     */
    static async getCachedStats(): Promise<FeedStats> {
        return getCachedStaticFeedStats(() => StaticFeedService.generateStats());
    }

    static invalidateStatsCache(): void {
        return invalidateStaticFeedStatsCache();
    }

    static async generateTakenUsernames(): Promise<string[]> {
        return FeedGeneratorService.generateTakenUsernames();
    }

    static async generateResourcesFeed() {
        return FeedGeneratorService.generateResourcesFeed();
    }

    /**
     * REFRESH USERNAMES ALONE
     */
    static async refreshUsernames() {
        return refreshStaticFeedUsernames();
    }

    /**
     * MASTER REFRESH (Optimized to prevent OOM errors on 512MB RAM server tier)
     */
    static async refresh(target: string = 'all') {
        return refreshStaticFeeds(target);
    }

    static async uploadSingleJob(opportunity: FeedOpportunityInput): Promise<void> {
        return uploadSingleJobShard(opportunity);
    }
}
