import path from 'path';
import prisma from '../../database/prisma';
import { OpportunityStatus, RecruitmentMethod, Sector } from '@fresherflow/types';
import { INDIAN_CITIES } from '@fresherflow/constants';
import { logger, getCompanySlug, normalizeCompanyName } from '@fresherflow/utils';
import { getPublicSiteUrl } from '../../../utils/runtimeConfig';
import { StorageService } from '../platform/storage.service';
import { FeedGeneratorService } from './feedGenerator.service';
import { CompanyDirectoryService, type CompanyDirectoryEntry } from './companyDirectory.service';
import { notifyWebFeedChanged } from './webRevalidation.service';

/**
 * `opp.type` no longer exists — the taxonomy split it into independent
 * dimensions, and it is not in getFeedSelectFields(). Every predicate that
 * tested `opp.type === '…'` therefore evaluated to false forever, which left
 * sitemap-walkins.xml empty and sent every government job to a /jobs/ URL.
 * These mirror the DB-mode generators (feedGenerator.service.ts) so the CDN
 * snapshot and the API cannot disagree about what counts as what.
 */
type FeedRow = {
    type?: string;
    sector?: string;
    recruitmentMethod?: string;
    driveDetails?: unknown;
    governmentJobDetails?: unknown;
};

const isWalkinRow = (opp: unknown): boolean => {
    const row = (opp ?? {}) as FeedRow;
    return row.recruitmentMethod === RecruitmentMethod.WALK_IN || Boolean(row.driveDetails);
};

const isGovernmentRow = (opp: unknown): boolean => {
    const row = (opp ?? {}) as FeedRow;
    return row.sector === Sector.GOVERNMENT || Boolean(row.governmentJobDetails);
};

/**
 * Escape a value for use inside a `<loc>` element.
 *
 * Every sitemap `<loc>` in this file is built by string interpolation of values
 * that ultimately come from scraped job postings: slugs, company names, city
 * and skill names. A company legitimately named `A & B` or `L&T` produces a
 * raw `&` in the XML, which is not well-formed — a single one of those makes
 * the whole child sitemap unparseable, and an unparseable sitemap is silently
 * dropped rather than reported.
 *
 * `&` must be replaced first, otherwise the ampersands introduced by the later
 * replacements get double-escaped. The control-character strip is what keeps
 * a stray newline inside a scraped company name from being read as the end of
 * the `<loc>` element.
 */
function xmlLoc(value: string): string {
    return value
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u001F\u007F]/g, '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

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
 */
function assertSitemapBaseUrl(baseUrl: string): void {
    if (!baseUrl) {
        throw new Error(
            '[StaticFeedService] Refusing to generate sitemaps: getPublicSiteUrl() is empty. ' +
                'Set PUBLIC_FRONTEND_URL (or PUBLIC_WEB_URL / FRONTEND_URL) to the public web origin, ' +
                'e.g. https://fresherflow.in'
        );
    }

    let hostname: string;
    try {
        hostname = new URL(baseUrl).hostname.toLowerCase();
    } catch {
        throw new Error(
            `[StaticFeedService] Refusing to generate sitemaps: getPublicSiteUrl() returned the ` +
                `unparseable value ${JSON.stringify(baseUrl)}. Set PUBLIC_FRONTEND_URL to the public ` +
                'web origin, e.g. https://fresherflow.in'
        );
    }

    if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === '0.0.0.0') {
        throw new Error(
            `[StaticFeedService] Refusing to generate sitemaps: getPublicSiteUrl() resolved to the ` +
                `local origin ${JSON.stringify(baseUrl)}. Publishing this would put localhost URLs in ` +
                'every <loc>, which no crawler can fetch. Set PUBLIC_FRONTEND_URL to the public web ' +
                'origin, e.g. https://fresherflow.in'
        );
    }

    if (hostname === '127.0.0.1' || /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname)) {
        throw new Error(
            `[StaticFeedService] Refusing to generate sitemaps: getPublicSiteUrl() resolved to a ` +
                `private/loopback address ${JSON.stringify(baseUrl)}. Set PUBLIC_FRONTEND_URL to the ` +
                'public web origin, e.g. https://fresherflow.in'
        );
    }
}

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
    private static statsCache: { value: FeedStats; at: number } | null = null;
    private static statsPending: Promise<FeedStats> | null = null;
    private static refreshTimer: ReturnType<typeof setTimeout> | null = null;
    /**
     * Everyone waiting for the pending rebuild to land.
     *
     * The debounce means several callers share ONE rebuild, and the caller that
     * scheduled it last is the only one whose timer survives. Without this list
     * the earlier callers would wait forever, and "tell the web app the feed
     * moved" — which has to happen after the rebuild — would never be sent.
     */
    private static refreshWaiters: Array<() => void> = [];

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
        return new Promise<void>((resolve) => {
            this.refreshWaiters.push(resolve);
            const debounceMs = parseInt(process.env.FEED_REFRESH_DEBOUNCE_MS || '5000', 10);
            if (this.refreshTimer) clearTimeout(this.refreshTimer);
            this.refreshTimer = setTimeout(() => {
                this.refreshTimer = null;
                const waiters = this.refreshWaiters;
                this.refreshWaiters = [];
                void this.refresh(target).then(
                    () => {
                        waiters.forEach((notify) => notify());
                    },
                    (error: unknown) => {
                        logger.error('[StaticFeedService] Scheduled feed rebuild failed', {
                            target,
                            error: error instanceof Error ? error.message : String(error),
                        });
                        waiters.forEach((notify) => notify());
                    },
                );
            }, debounceMs);
        });
    }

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
    private static async bumpFeedVersion(): Promise<void> {
        const versionBody = JSON.stringify({ version: Date.now().toString() });
        StorageService.writeLocalFile(this.FEED_VERSION_PATH, versionBody);
        await StorageService.uploadToR2('meta/feed-version.json', versionBody, 'application/json');
    }

    private static get PUBLIC_ROOT() { return StorageService.getPublicRoot(); }
    private static get FEEDS_DIR() { return path.join(this.PUBLIC_ROOT, 'feeds'); }
    private static get SITEMAPS_DIR() { return path.join(this.PUBLIC_ROOT, 'sitemaps'); }
    private static get META_DIR() { return path.join(this.PUBLIC_ROOT, 'meta'); }
    private static get JOBS_DIR() { return path.join(this.PUBLIC_ROOT, 'jobs'); }
    private static get COMPANIES_DIR() { return path.join(this.PUBLIC_ROOT, 'companies'); }
    private static get CATEGORIES_DIR() { return path.join(this.PUBLIC_ROOT, 'categories'); }

    // Feeds
    private static get BOOTSTRAP_PATH() { return path.join(this.FEEDS_DIR, 'bootstrap-feed.min.json'); }
    private static get FEED_INDEX_PATH() { return path.join(this.FEEDS_DIR, 'feed-index.json'); }
    private static get GOVERNMENT_PATH() { return path.join(this.FEEDS_DIR, 'government-feed.json'); }
    private static get WALKINS_PATH() { return path.join(this.FEEDS_DIR, 'walkins-feed.json'); }
    public static get EXPIRED_FEED_PATH() { return path.join(this.FEEDS_DIR, 'expired-feed.min.json'); }
    private static get RESOURCES_PATH() { return path.join(this.FEEDS_DIR, 'resources-feed.json'); }
    private static get LINKS_PATH() { return path.join(this.FEEDS_DIR, 'links.min.json'); }
    private static get SYLLABUS_PATH() { return path.join(this.FEEDS_DIR, 'syllabus.json'); }

    // Sitemaps
    private static get SITEMAP_PATH() { return path.join(this.SITEMAPS_DIR, 'sitemap.xml'); }
    private static get SITEMAP_INDEX_PATH() { return path.join(this.SITEMAPS_DIR, 'sitemap-index.xml'); }
    private static get SITEMAP_DATA_PATH() { return path.join(this.SITEMAPS_DIR, 'sitemap-data.json'); }

    // Metadata
    private static get FEED_VERSION_PATH() { return path.join(this.META_DIR, 'feed-version.json'); }
    private static get STATS_PATH() { return path.join(this.META_DIR, 'stats.json'); }
    private static get USERNAMES_PATH() { return path.join(this.META_DIR, 'taken-usernames.min.json'); }
    private static get GENERATED_HUBS_PATH() { return path.join(this.META_DIR, 'generated-hubs.json'); }
    private static get COMPANY_SLUG_HISTORY_PATH() { return path.join(this.META_DIR, 'company-slug-history.json'); }

    /**
     * Builds the durable record of every /companies/{slug} this platform has
     * ever published, so a crawled URL can never become a 404.
     *
     * The page reads this for two decisions: an entry in `aliases` means the
     * requested slug is retired and must 308 to its replacement, and an entry
     * in `everLive` means the slug once had jobs and must render (200) even
     * when it has none now.
     *
     * Sources, unioned:
     *  - every company name/slug/website in companies.json, which is append-only
     *  - every company string that has ever appeared on an Opportunity row,
     *    including expired and deleted ones, so a company that dropped out of
     *    the directory is still recognised
     *
     * `aliases` also covers the pure name-slug form (`llt-india-pvt-ltd`), which
     * is what the feed generator used to emit before the domain-word fix. Those
     * URLs are in Google's index and must resolve, not 404.
     */
    private static async uploadCompanySlugHistory(
        opportunities: Array<Record<string, unknown>>,
        liveCompanySlugs: Set<string>,
        previousDirectory: CompanyDirectoryEntry[],
        currentByName: Map<string, CompanyDirectoryEntry>,
    ): Promise<void> {
        const aliases: Record<string, string> = {};
        const everLive = new Set<string>();

        const previous = await StorageService.fetchFromR2('meta/company-slug-history.json');
        if (previous) {
            try {
                const parsed = JSON.parse(previous);
                // Carry forward: the file must only ever grow, or a regeneration
                // that misses a company would erase its redirect history.
                for (const [from, to] of Object.entries(parsed?.aliases || {})) {
                    if (typeof from === 'string' && typeof to === 'string') aliases[from] = to;
                }
                for (const slug of Array.isArray(parsed?.everLive) ? parsed.everLive : []) {
                    if (typeof slug === 'string' && slug) everLive.add(slug);
                }
            } catch (e) {
                logger.error('[StaticFeedService] Failed to parse existing company-slug-history.json', e);
            }
        }

        const directoryContent = await StorageService.fetchFromR2('companies.json');
        if (directoryContent) {
            try {
                for (const c of JSON.parse(directoryContent) as Array<{ name?: string; slug?: string; url?: string | null }>) {
                    if (!c || !c.name) continue;
                    const url = typeof c.url === 'string' ? c.url : null;
                    const canonical = c.slug || getCompanySlug(c.name, url);
                    if (!canonical) continue;
                    everLive.add(canonical);
                    // The name-slug form was a real published URL before the
                    // domain-word slug became canonical.
                    const nameSlug = FeedGeneratorService.slugify(c.name);
                    if (nameSlug && nameSlug !== canonical) {
                        aliases[nameSlug] = canonical;
                        everLive.add(nameSlug);
                    }
                    // A slug derived from a URL that has since changed.
                    const derived = getCompanySlug(c.name, url);
                    if (derived && derived !== canonical) {
                        aliases[derived] = canonical;
                        everLive.add(derived);
                    }
                }
            } catch (e) {
                logger.error('[StaticFeedService] Failed to fold companies.json into slug history', e);
            }
        }

        for (const opp of opportunities) {
            const name = opp?.company;
            if (typeof name !== 'string' || !name.trim()) continue;
            const website = typeof opp.companyWebsite === 'string' ? opp.companyWebsite : null;
            const canonical = FeedGeneratorService.getCompanySlug(name, website);
            if (!canonical) continue;
            everLive.add(canonical);
            const nameSlug = FeedGeneratorService.slugify(name);
            if (nameSlug && nameSlug !== canonical) {
                aliases[nameSlug] = canonical;
                everLive.add(nameSlug);
            }
        }

        // A slug that changed because the company gained a domain (or its
        // website was corrected) is the one alias the derivations above cannot
        // see: the old slug was produced by a different URL or an older
        // algorithm, so recomputing it yields the new value. Match the previous
        // directory entry to today's canonical entry by name and record the
        // hop, or an indexed `/companies/inter` becomes a 404 after the rename.
        for (const entry of previousDirectory) {
            const canonical = currentByName.get(normalizeCompanyName(entry.name))?.slug;
            if (canonical && canonical !== entry.slug) {
                aliases[entry.slug] = canonical;
                everLive.add(entry.slug);
            }
        }

        for (const slug of liveCompanySlugs) everLive.add(slug);

        // Never point a slug at itself - the web resolver follows up to 3 hops
        // and a self-alias is a pointless extra request.
        for (const [from, to] of Object.entries(aliases)) {
            if (from === to) delete aliases[from];
        }

        const body = JSON.stringify({
            generatedAt: Date.now(),
            aliases,
            everLive: Array.from(everLive).sort(),
        });
        StorageService.writeLocalFile(this.COMPANY_SLUG_HISTORY_PATH, body);
        await StorageService.uploadToR2('meta/company-slug-history.json', body, 'application/json');
        logger.info(`[StaticFeedService] Company slug history: ${everLive.size} known slugs, ${Object.keys(aliases).length} aliases`);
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
        const now = Date.now();
        if (this.statsCache && now - this.statsCache.at < 60_000) return this.statsCache.value;
        if (this.statsPending) return this.statsPending;

        this.statsPending = this.generateStats()
            .then((value) => {
                this.putStatsCache(value);
                return value;
            })
            .finally(() => {
                this.statsPending = null;
            });
        return this.statsPending;
    }

    private static putStatsCache(value: FeedStats): void {
        this.statsCache = { value, at: Date.now() };
    }

    static invalidateStatsCache(): void {
        this.statsCache = null;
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
        try {
            StorageService.ensureDirectoryExists(this.META_DIR);
            const usernames = await FeedGeneratorService.generateTakenUsernames();
            const body = JSON.stringify(usernames);
            StorageService.writeLocalFile(this.USERNAMES_PATH, body);
            logger.info('[StaticFeedService] Occupied usernames list updated', { count: usernames.length });

            // Upload to Cloudflare R2
            await StorageService.uploadToR2('meta/taken-usernames.min.json', body, 'application/json');
        } catch (error) {
            logger.error('[StaticFeedService] Failed to regenerate occupied usernames', error);
        }
    }

    /**
     * MASTER REFRESH (Optimized to prevent OOM errors on 512MB RAM server tier)
     */
    static async refresh(target: string = 'all') {
        try {
            logger.info(`Starting static asset regeneration (Target: ${target})...`);

            // Load companies.json to map company names to their custom slugs
            await FeedGeneratorService.loadCompanySlugMap();

            // 1. Ensure dirs
            [this.PUBLIC_ROOT, this.FEEDS_DIR, this.SITEMAPS_DIR, this.META_DIR, this.JOBS_DIR, this.COMPANIES_DIR].forEach(d => {
                StorageService.ensureDirectoryExists(d);
            });

            // 2. Fetch all published opportunities once (Consolidated Query)
            const allOpportunities = await FeedGeneratorService.withDbRetry(async () => {
                return prisma.opportunity.findMany({
                    where: {
                        status: OpportunityStatus.PUBLISHED,
                        deletedAt: null,
                    },
                    select: FeedGeneratorService.getFeedSelectFields(),
                    orderBy: { postedAt: 'desc' },
                });
            });

            const allMapped = FeedGeneratorService.mapFeedOpportunities(allOpportunities as unknown as Record<string, unknown>[]) as unknown as Array<Record<string, unknown> & { expiresAt?: string | Date | null; expiredAt?: string | Date | null; registrationDeadline?: string | Date | null; applicationDeadline?: string | Date | null; endsAt?: string | Date | null; nextDriveAt?: string | Date | null; driveDetails?: unknown; status?: string; deletedAt?: string | Date | null }>;
            const now = new Date();
            const nowMs = now.getTime();

            // 3. Split live vs dead in memory. The consolidated query above
            // intentionally still fetches every live-status row (dead rows are
            // needed below for the expired feed + per-job shards), so this
            // filter is what decides live membership. It mirrors
            // FeedGeneratorService.baseLiveWhere: sweeper stamp, main
            // deadline, and the three secondary deadline axes. Only
            // membership tightens — row shape is unchanged.
            const isBaseLive = (opp: { status?: string; deletedAt?: string | Date | null; expiredAt?: string | Date | null; expiresAt?: string | Date | null; registrationDeadline?: string | Date | null; applicationDeadline?: string | Date | null; endsAt?: string | Date | null }): boolean => {
                if (opp.status !== OpportunityStatus.PUBLISHED) return false;
                if (opp.deletedAt) return false;
                if (opp.expiredAt) return false;
                const deadlines = [opp.expiresAt, opp.registrationDeadline, opp.applicationDeadline, opp.endsAt];
                for (const d of deadlines) {
                    if (d == null) continue;
                    const ms = new Date(d as string | Date).getTime();
                    if (Number.isNaN(ms) || ms <= nowMs) return false;
                }
                return true;
            };
            // Drive-date rule, mirroring liveDriveWhere: a null nextDriveAt
            // passes only when there is no DriveDetails at all. Applied to
            // the index + walk-in subsets only, exactly like the generators.
            const hasLiveDrive = (opp: { nextDriveAt?: string | Date | null; driveDetails?: unknown }): boolean => {
                if (opp.nextDriveAt != null) {
                    const ms = new Date(opp.nextDriveAt as string | Date).getTime();
                    return !Number.isNaN(ms) && ms >= nowMs;
                }
                return opp.driveDetails == null;
            };
            // Apply lifecycle checks to raw Prisma rows before mapping: mapFeedOpportunities
            // drops those fields from the client payload, which would make expired rows look live.
            const liveOpportunityIds = new Set(allOpportunities.filter(isBaseLive).map((opp) => opp.id));
            const activeMapped = allMapped.filter((opp) => liveOpportunityIds.has(opp.id as string));
            const indexMapped = activeMapped.filter(hasLiveDrive);

            // One canonical company per domain, shared by the sitemap,
            // sitemap-data, OG cache and company shards. Deriving the slug from
            // each row's name string produced one shard per spelling, all with
            // the same R2 key, so the last upload silently won.
            const previousCompanyDirectory = await CompanyDirectoryService.load();
            const companyDirectory = CompanyDirectoryService.build(
                activeMapped.map((opp) => ({
                    company: opp.company as string | undefined,
                    companyWebsite: (opp as { companyWebsite?: string | null }).companyWebsite,
                    companyLogoUrl: (opp as { companyLogoUrl?: string | null }).companyLogoUrl,
                })),
                previousCompanyDirectory,
            );
            const companyEntryFor = (name: string): CompanyDirectoryEntry | null =>
                companyDirectory.byName.get(normalizeCompanyName(name)) ?? null;

            // 4. Generate & Upload Master Bootstrap Feed & Daily Date-Based Feeds
            if (target === 'all' || target === 'bootstrap') {
                const bootstrap = {
                    opportunities: activeMapped,
                    timestamp: Date.now(),
                    generatedAt: now.toISOString(),
                    count: activeMapped.length
                };
                const bootstrapBody = JSON.stringify(bootstrap);
                StorageService.writeLocalFile(this.BOOTSTRAP_PATH, bootstrapBody);
                await StorageService.uploadToR2('feeds/bootstrap-feed.min.json', bootstrapBody, 'application/json');

                // 4b. Lightweight feed index — card-rendering fields only.
                // ~700 bytes/job vs ~2.5KB/job in the full bootstrap.
                // Web /jobs pages fetch this instead of the full feed.
                // Mobile and detail pages continue using the full bootstrap.
                // Projection lives in FeedGeneratorService so the CDN snapshot
                // and the FEED_SOURCE=db route cannot drift. Past-date drives
                // are excluded here exactly like generateFeedIndex().
                const indexOpps = FeedGeneratorService.projectFeedIndex(indexMapped);
                const feedIndex = {
                    opportunities: indexOpps,
                    timestamp: Date.now(),
                    generatedAt: now.toISOString(),
                    count: indexOpps.length
                };
                const indexBody = JSON.stringify(feedIndex);
                StorageService.writeLocalFile(this.FEED_INDEX_PATH, indexBody);
                await StorageService.uploadToR2('feeds/feed-index.json', indexBody, 'application/json');
            }

            // 5. Generate & Upload Government Feed
            //
            // `bootstrap` is included because that is the target every job
            // mutation schedules (see feedRefresh.ts). Publishing, editing,
            // expiring or deleting a government listing rebuilt every discovery
            // feed except this one, so /govt kept serving the pre-change
            // snapshot until somebody pressed "Regenerate all".
            if (target === 'all' || target === 'govt' || target === 'bootstrap') {
                const governmentMapped = activeMapped.filter(isGovernmentRow);
                const government = {
                    opportunities: governmentMapped,
                    timestamp: Date.now(),
                    generatedAt: now.toISOString(),
                    count: governmentMapped.length
                };
                const governmentBody = JSON.stringify(government);
                StorageService.writeLocalFile(this.GOVERNMENT_PATH, governmentBody);
                await StorageService.uploadToR2('feeds/government-feed.json', governmentBody, 'application/json');
            }

            // 5b. Generate & Upload Walk-ins Feed (including Hyderabad Tech Cluster Map Feed)
            if (target === 'all' || target === 'walkin' || target === 'bootstrap') {
                const walkinMapped = activeMapped.filter(opp => isWalkinRow(opp) && hasLiveDrive(opp));
                const walkins = {
                    opportunities: walkinMapped,
                    timestamp: Date.now(),
                    generatedAt: now.toISOString(),
                    count: walkinMapped.length
                };
                const walkinsBody = JSON.stringify(walkins);
                StorageService.writeLocalFile(this.WALKINS_PATH, walkinsBody);
                // One key, not two. `feeds/walkins.json` used to receive the
                // same body as `feeds/walkins-feed.json` on every refresh and
                // nothing in apps/web or apps/mobile ever fetched it.
                await StorageService.uploadToR2('feeds/walkins-feed.json', walkinsBody, 'application/json');
            }

            // 6. Generate & Upload Expired Feed (Past 45 Days)
            //
            // The window is computed once and reused by the sitemap below, so
            // the expired feed and sitemap membership cannot drift apart.
            const fortyFiveDaysAgo = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
            const expiredMapped = allMapped.filter(opp => {
                if (!opp.expiresAt) return false;
                const exp = new Date(opp.expiresAt as string | Date);
                return exp <= now && exp > fortyFiveDaysAgo;
            });
            const renderableIds = new Set([...activeMapped, ...expiredMapped].map((opp) => opp.id as string));
            const renderableMapped = allMapped.filter((opp) => renderableIds.has(opp.id as string));
            if (target === 'all' || target === 'expired' || target === 'bootstrap' || target === 'govt') {
                const expired = {
                    opportunities: expiredMapped,
                    timestamp: Date.now(),
                    generatedAt: now.toISOString(),
                    count: expiredMapped.length
                };
                const expiredBody = JSON.stringify(expired);
                StorageService.writeLocalFile(this.EXPIRED_FEED_PATH, expiredBody);
                await StorageService.uploadToR2('feeds/expired-feed.min.json', expiredBody, 'application/json');
            }

            // 7. Sync syllabus.json from R2
            if (target === 'all' || target === 'govt') {
                try {
                    const syllabusBody = await StorageService.fetchFromR2('feeds/syllabus.json') || await StorageService.fetchFromR2('syllabus.json');
                    if (syllabusBody) {
                        StorageService.writeLocalFile(this.SYLLABUS_PATH, syllabusBody);
                    } else {
                        const localSyllabus = StorageService.readLocalFile(this.SYLLABUS_PATH);
                        if (localSyllabus) {
                            await StorageService.uploadToR2('feeds/syllabus.json', localSyllabus, 'application/json');
                        }
                    }
                } catch (err) {
                    logger.error('[StaticFeedService] Failed to sync syllabus.json from R2', err);
                }
            }

            // 9. Generate & Upload Stats
            //
            // Must be the full breakdown (internships / remote / walkins /
            // government / govtCategories), not just a total: the web sidebar
            // reads `meta/stats.json` to badge each nav row, and a total-only
            // payload silently zeroes every filter-specific count.
            if (target === 'all' || target === 'bootstrap') {
                const stats = await FeedGeneratorService.generateStats();
                this.putStatsCache(stats);
                const statsBody = JSON.stringify(stats);
                StorageService.writeLocalFile(this.STATS_PATH, statsBody);
                await StorageService.uploadToR2('meta/stats.json', statsBody, 'application/json');
            }

            // 10. Generate & Upload Sitemap XML and JSON Data
            if (target === 'all' || target === 'sitemap' || target === 'bootstrap' || target === 'govt') {
                // Sitemap membership is the set of detail pages that actually
                // render: live rows plus rows still inside the 45-day expired
                // grace window (the same two sets the feeds publish).
                //
                // This used to filter `allMapped` on `expiresAt` alone. Rows
                // archived by the sweeper (`expiredAt`) or by a secondary
                // deadline have no `expiresAt`, so they were kept forever and
                // the sitemap advertised hundreds of jobs the live feed had
                // already dropped. Their job shards were then garbage
                // collected, and every one of those URLs answered 500.
                const sitemapOpps = renderableMapped as Record<string, unknown>[];
                const companiesCounts = new Map<string, number>();
                sitemapOpps.forEach((opp) => {
                    if (opp.company && typeof opp.company === 'string') {
                        companiesCounts.set(opp.company, (companiesCounts.get(opp.company) || 0) + 1);
                    }
                });

                const baseUrl = getPublicSiteUrl();
                assertSitemapBaseUrl(baseUrl);
                const staticDate = new Date().toISOString().split('T')[0];
                // Every entry here must be a live, indexable, canonical 200.
                //
                // `/jobs/walkins` was here and had to come out: `next.config.ts`
                // 301s it to `/drives/walk-in`, so listing it handed Google a
                // redirect instead of a page. `/drives/walk-in` — the actual hub —
                // was missing. Sitemaps should list destination URLs, not the
                // legacy spellings that lead to them.
                const staticRoutes = [
                    '',
                    '/jobs',
                    '/jobs/browse',
                    '/jobs/internships',
                    '/jobs/full-time',
                    '/jobs/part-time',
                    '/jobs/remote',
                    '/drives',
                    '/drives/off-campus',
                    '/drives/walk-in',
                    '/govt',
                    '/companies',
                    '/resources',
                    '/community',
                    '/recruiters',
                    '/about',
                    '/blog',
                    '/contact',
                    '/privacy',
                    '/terms',
                    '/app'
                ];

                // 1. Companies — one entry per domain (built above), shared by
                // the sitemap, sitemap-data, OG cache and company shards.
                const validCompanies: CompanyDirectoryEntry[] = companyDirectory.entries;

                // 2. Skills (Active opportunities only, count >= 5 - matches web SKILL_MIN_JOBS = 5 & dynamicParams = false)
                const activeSkillsCounts = new Map<string, number>();
                activeMapped.forEach(opp => {
                    ((opp.requiredSkills as string[]) || []).forEach(s => {
                        if (s) {
                            const slug = FeedGeneratorService.slugify(s);
                            if (slug) {
                                activeSkillsCounts.set(slug, (activeSkillsCounts.get(slug) || 0) + 1);
                            }
                        }
                    });
                });
                const validSkills = Array.from(activeSkillsCounts.entries())
                    .filter(([_, count]) => count >= 5)
                    .map(([s]) => s);

                // 3. Roles (Active opportunities only, matches web ROLE_OVERRIDES & ROLE_MIN_JOBS = 5)
                const ROLE_OVERRIDES: Record<string, { label: string; keywords: string[] }> = {
                    'software-engineer': {
                        label: 'Software Engineer',
                        keywords: ['software engineer', 'software developer', 'sde', 'full stack', 'backend developer', 'frontend developer', 'programmer', 'developer'],
                    },
                    'data-analyst': {
                        label: 'Data Analyst',
                        keywords: ['data analyst', 'bi analyst', 'data analytics', 'data scientist', 'ml engineer'],
                    },
                    'business-analyst': {
                        label: 'Business Analyst',
                        keywords: ['business analyst', 'product analyst', 'consultant', 'ba '],
                    },
                    'frontend-developer': {
                        label: 'Frontend Developer',
                        keywords: ['frontend developer', 'frontend engineer', 'ui developer', 'web developer'],
                    },
                    'test-engineer': {
                        label: 'Test Engineer',
                        keywords: ['test engineer', 'qa', 'quality assurance', 'sdet', 'automation engineer', 'tester'],
                    },
                };

                const activeRolesCounts = new Map<string, number>();
                for (const opp of activeMapped) {
                    const titleLower = ((opp.title as string) || '').toLowerCase();
                    const jfSlug = opp.jobFunction ? FeedGeneratorService.slugify(opp.jobFunction as string) : null;

                    for (const [slug, roleInfo] of Object.entries(ROLE_OVERRIDES)) {
                        if (jfSlug === slug || roleInfo.keywords.some(kw => titleLower.includes(kw))) {
                            activeRolesCounts.set(slug, (activeRolesCounts.get(slug) || 0) + 1);
                        }
                    }
                    if (jfSlug && !ROLE_OVERRIDES[jfSlug]) {
                        activeRolesCounts.set(jfSlug, (activeRolesCounts.get(jfSlug) || 0) + 1);
                    }
                }
                const validRoles = Array.from(new Set([
                    ...Object.keys(ROLE_OVERRIDES).filter(r => (activeRolesCounts.get(r) || 0) > 0),
                    ...Array.from(activeRolesCounts.entries()).filter(([_, count]) => count >= 5).map(([r]) => r)
                ]));

                // 4. Locations (Active opportunities only, canonical location mapping & LOCATION_MIN_JOBS = 3)
                const VALID_LOCATIONS_MAP: Record<string, string[]> = {
                    'bangalore': ['bangalore', 'bengaluru'],
                    'hyderabad': ['hyderabad'],
                    'pune': ['pune'],
                    'chennai': ['chennai'],
                    'mumbai': ['mumbai'],
                    'delhi-ncr': ['delhi', 'noida', 'gurugram', 'ncr', 'gurgaon'],
                    'remote': ['remote', 'work from home', 'wfh', 'telecommute']
                };
                const BLOCKED_LOCATIONS = new Set([
                    'pan india', 'india', 'remote', 'work from home', 'wfh',
                    'multiple locations', 'various locations', 'anywhere', 'worldwide',
                    'across india', 'all india', 'multiple cities',
                ]);
                const getCanonicalLoc = (loc: string): string | null => {
                    const lower = loc.toLowerCase().trim();
                    for (const [canonicalSlug, aliases] of Object.entries(VALID_LOCATIONS_MAP)) {
                        if (aliases.some(alias => lower.includes(alias))) return canonicalSlug;
                    }
                    return null;
                };

                const activeLocationsCounts = new Map<string, number>();
                for (const opp of activeMapped) {
                    if (opp.workMode === 'REMOTE') {
                        activeLocationsCounts.set('remote', (activeLocationsCounts.get('remote') || 0) + 1);
                    }
                    for (const loc of ((opp.locations as string[]) || [])) {
                        if (!loc) continue;
                        const key = loc.trim();
                        const lLower = key.toLowerCase();
                        if (BLOCKED_LOCATIONS.has(lLower) || key.includes(',') || key.includes('(') || key.length > 40 || key.length < 2) continue;
                        const rawSlug = FeedGeneratorService.slugify(key);
                        const canonical = getCanonicalLoc(rawSlug) || rawSlug;
                        activeLocationsCounts.set(canonical, (activeLocationsCounts.get(canonical) || 0) + 1);
                    }
                }
                const validLocations = Array.from(activeLocationsCounts.entries())
                    .filter(([_, count]) => count >= 3)
                    .map(([l]) => l);

                // 5. Batches (Active opportunities only, count >= 3 & valid years)
                const activeBatchesCounts = new Map<number, number>();
                activeMapped.forEach(opp => {
                    ((opp.allowedPassoutYears as number[]) || []).forEach(y => {
                        if (typeof y === 'number' && y >= 2015 && y <= 2035) {
                            activeBatchesCounts.set(y, (activeBatchesCounts.get(y) || 0) + 1);
                        }
                    });
                });
                // Batch hubs already earn search demand before they reach three
                // live roles, especially the current and next graduating years.
                // Keep the three-role threshold for older batches, but list a
                // current or future year as soon as one live role declares it.
                const currentYear = new Date().getUTCFullYear();
                const validBatches = Array.from(activeBatchesCounts.entries())
                    .filter(([year, count]) => count >= 3 || (year >= currentYear && count >= 1))
                    .map(([b]) => b);

                // 1. sitemap-jobs.xml
                let jobsXml = '<?xml version="1.0" encoding="UTF-8"?>\n';
                jobsXml += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
                // Static routes deliberately carry NO <lastmod>.
                //
                // They used to be stamped with today's date on every publish, which
                // is a claim that all ~20 of them changed today, every day. A
                // crawler that learns a field is noise stops using it for anything,
                // including the per-opportunity dates below that ARE honest. The
                // staticDate fallback therefore applies only where a real
                // modification time is missing, never to the route list.
                //
                // Same reasoning as `freehire/web/src/lib/sitemap.ts:89-92`, which
                // leaves lastmod undefined when there is no honest date to state.
                staticRoutes.forEach(r => jobsXml += `  <url><loc>${xmlLoc(baseUrl + r)}</loc></url>\n`);
                sitemapOpps.forEach(opp => {
                    const slugOrId = (opp.slug || opp.id) as string;
                    const rawDate = (opp.updatedAt || opp.postedAt) as string | Date | undefined;
                    const dateStr = rawDate ? new Date(rawDate).toISOString().split('T')[0] : staticDate;
                    // Walk-in drives are recruitment events with their own detail
                    // namespace, not job postings under /jobs.
                    const prefix = isGovernmentRow(opp) ? 'govt' : isWalkinRow(opp) ? 'drives/walk-in' : 'jobs';
                    jobsXml += `  <url><loc>${xmlLoc(baseUrl)}/${prefix}/${encodeURIComponent(slugOrId)}</loc><lastmod>${dateStr}</lastmod><changefreq>weekly</changefreq></url>\n`;
                });
                jobsXml += '</urlset>';

                // 2. sitemap-companies.xml
                let companiesXml = '<?xml version="1.0" encoding="UTF-8"?>\n';
                companiesXml += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
                validCompanies.forEach(c => companiesXml += `  <url><loc>${xmlLoc(baseUrl)}/companies/${xmlLoc(c.slug)}</loc><changefreq>daily</changefreq></url>\n`);
                companiesXml += '</urlset>';

                // 3. sitemap-skills.xml
                let skillsXml = '<?xml version="1.0" encoding="UTF-8"?>\n';
                skillsXml += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
                // Canonical board URLs under the unified /jobs namespace (doc 22 v2):
// skills → /jobs/{slug}-jobs
validSkills.forEach(s => skillsXml += `  <url><loc>${xmlLoc(baseUrl)}/jobs/${xmlLoc(s)}-jobs</loc><changefreq>daily</changefreq></url>\n`);
                skillsXml += '</urlset>';

                // 4. sitemap-roles.xml
                let rolesXml = '<?xml version="1.0" encoding="UTF-8"?>\n';
                rolesXml += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
                // roles → /jobs/{slug}-jobs
validRoles.forEach(r => rolesXml += `  <url><loc>${xmlLoc(baseUrl)}/jobs/${xmlLoc(r)}-jobs</loc><changefreq>daily</changefreq></url>\n`);
                rolesXml += '</urlset>';

                // 5. sitemap-locations.xml
                let locationsXml = '<?xml version="1.0" encoding="UTF-8"?>\n';
                locationsXml += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
                // cities → /jobs/{slug}-jobs ('remote' included — it's a city board in the registry)
validLocations.forEach(l => locationsXml += `  <url><loc>${xmlLoc(baseUrl)}/jobs/${xmlLoc(l)}-jobs</loc><changefreq>daily</changefreq></url>\n`);
                locationsXml += '</urlset>';

                // 6. sitemap-batches.xml
                let batchesXml = '<?xml version="1.0" encoding="UTF-8"?>\n';
                batchesXml += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
                // batches → /jobs/{year}-batch (years keep the -batch form, no -jobs suffix)
validBatches.forEach(b => batchesXml += `  <url><loc>${xmlLoc(baseUrl)}/jobs/${b}-batch</loc><changefreq>daily</changefreq></url>\n`);
                batchesXml += '</urlset>';

                // 7. sitemap-walkins.xml
                let walkinsXml = '<?xml version="1.0" encoding="UTF-8"?>\n';
                walkinsXml += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
                // The hub URL. This was `/jobs/walkins`, which `next.config.ts`
                // 301s to `/drives/walk-in` — so the sitemap was advertising a
                // redirect as a page. `/drives/walk-in` is also in staticRoutes;
                // a duplicate `<loc>` across two child sitemaps is harmless but
                // pointless, so only the per-city pages live here.
                walkinsXml += `  <url><loc>${xmlLoc(baseUrl)}/drives/walk-in</loc><changefreq>daily</changefreq></url>\n`;
                const walkinOpps = activeMapped.filter(isWalkinRow);
                walkinOpps.forEach(opp => {
                    const slugOrId = (opp.slug || opp.id) as string;
                    const rawDate = (opp.updatedAt || opp.postedAt) as string | Date | undefined;
                    const dateStr = rawDate ? new Date(rawDate).toISOString().split('T')[0] : staticDate;
                    walkinsXml += `  <url><loc>${xmlLoc(baseUrl)}/drives/walk-in/${encodeURIComponent(slugOrId)}</loc><lastmod>${dateStr}</lastmod><changefreq>daily</changefreq></url>\n`;
                });
                walkinsXml += '</urlset>';

                // 8. sitemap-govt.xml
                let govtXml = '<?xml version="1.0" encoding="UTF-8"?>\n';
                govtXml += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
                govtXml += `  <url><loc>${xmlLoc(baseUrl)}/govt</loc><changefreq>daily</changefreq></url>\n`;
                const govtOpps = sitemapOpps.filter(isGovernmentRow);
                govtOpps.forEach(opp => {
                    const slugOrId = (opp.slug || opp.id) as string;
                    const rawDate = (opp.updatedAt || opp.postedAt) as string | Date | undefined;
                    const dateStr = rawDate ? new Date(rawDate).toISOString().split('T')[0] : staticDate;
                    govtXml += `  <url><loc>${xmlLoc(baseUrl)}/govt/${encodeURIComponent(slugOrId)}</loc><lastmod>${dateStr}</lastmod><changefreq>weekly</changefreq></url>\n`;
                });
                govtXml += '</urlset>';

                // 9. sitemap-index.xml
                const sitemaps = [
                    'sitemap-jobs.xml',
                    'sitemap-walkins.xml',
                    'sitemap-govt.xml',
                    'sitemap-companies.xml',
                    'sitemap-skills.xml',
                    'sitemap-roles.xml',
                    'sitemap-locations.xml',
                    'sitemap-batches.xml'
                ];
                let indexXml = '<?xml version="1.0" encoding="UTF-8"?>\n';
                indexXml += '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
                // The one place a `staticDate` lastmod is correct: this child file IS
                // rewritten by this run, so today really is when it last changed.
                // That is the distinction the per-URL entries above fail to make.
                sitemaps.forEach(s => {
                    indexXml += `  <sitemap>\n    <loc>${xmlLoc(baseUrl)}/${s}</loc>\n    <lastmod>${staticDate}</lastmod>\n  </sitemap>\n`;
                });
                indexXml += '</sitemapindex>';

                // Write local files
                StorageService.writeLocalFile(this.SITEMAP_INDEX_PATH, indexXml);
                StorageService.writeLocalFile(this.SITEMAP_PATH, indexXml); // Write to sitemap.xml as index sitemap
                StorageService.writeLocalFile(path.join(this.SITEMAPS_DIR, 'sitemap-jobs.xml'), jobsXml);
                StorageService.writeLocalFile(path.join(this.SITEMAPS_DIR, 'sitemap-walkins.xml'), walkinsXml);
                StorageService.writeLocalFile(path.join(this.SITEMAPS_DIR, 'sitemap-govt.xml'), govtXml);
                StorageService.writeLocalFile(path.join(this.SITEMAPS_DIR, 'sitemap-companies.xml'), companiesXml);
                StorageService.writeLocalFile(path.join(this.SITEMAPS_DIR, 'sitemap-skills.xml'), skillsXml);
                StorageService.writeLocalFile(path.join(this.SITEMAPS_DIR, 'sitemap-roles.xml'), rolesXml);
                StorageService.writeLocalFile(path.join(this.SITEMAPS_DIR, 'sitemap-locations.xml'), locationsXml);
                StorageService.writeLocalFile(path.join(this.SITEMAPS_DIR, 'sitemap-batches.xml'), batchesXml);

                // Upload to R2
                await StorageService.uploadToR2('sitemaps/sitemap-index.xml', indexXml, 'application/xml');
                await StorageService.uploadToR2('sitemaps/sitemap.xml', indexXml, 'application/xml');
                await StorageService.uploadToR2('sitemaps/sitemap-jobs.xml', jobsXml, 'application/xml');
                await StorageService.uploadToR2('sitemaps/sitemap-walkins.xml', walkinsXml, 'application/xml');
                await StorageService.uploadToR2('sitemaps/sitemap-govt.xml', govtXml, 'application/xml');
                await StorageService.uploadToR2('sitemaps/sitemap-companies.xml', companiesXml, 'application/xml');
                await StorageService.uploadToR2('sitemaps/sitemap-skills.xml', skillsXml, 'application/xml');
                await StorageService.uploadToR2('sitemaps/sitemap-roles.xml', rolesXml, 'application/xml');
                await StorageService.uploadToR2('sitemaps/sitemap-locations.xml', locationsXml, 'application/xml');
                await StorageService.uploadToR2('sitemaps/sitemap-batches.xml', batchesXml, 'application/xml');

                const sitemapData = {
                    companies: validCompanies.map(({ name, slug }) => ({ name, slug })),
                    opportunities: sitemapOpps.map(opp => ({
                        id: opp.id,
                        slug: opp.slug,
                        type: opp.type,
                        postedAt: opp.postedAt,
                        updatedAt: opp.updatedAt
                    })),
                    timestamp: Date.now()
                };
                const sitemapDataBody = JSON.stringify(sitemapData);
                StorageService.writeLocalFile(this.SITEMAP_DATA_PATH, sitemapDataBody);
                await StorageService.uploadToR2('sitemaps/sitemap-data.json', sitemapDataBody, 'application/json');

                // Dynamic Hub static OG Image Generation with R2 cache check!
                try {
                    logger.info('[StaticFeedService] Checking and generating static OG images for hubs...');
                    let cache: {
                        companies: string[];
                        locations: string[];
                        skills: string[];
                        batches: string[];
                        roles: string[];
                    } = { companies: [], locations: [], skills: [], batches: [], roles: [] };

                    try {
                        const localCache = StorageService.readLocalFile(this.GENERATED_HUBS_PATH) || await StorageService.fetchFromR2('meta/generated-hubs.json') || await StorageService.fetchFromR2('generated-hubs.json');
                        if (localCache) {
                            cache = JSON.parse(localCache);
                            if (!cache.companies) cache.companies = [];
                            if (!cache.locations) cache.locations = [];
                            if (!cache.skills) cache.skills = [];
                            if (!cache.batches) cache.batches = [];
                            if (!cache.roles) cache.roles = [];
                        }
                    } catch (err) {
                        logger.warn('[StaticFeedService] Failed to load generated-hubs.json cache, starting fresh', err);
                    }

                    const { generateAndUploadHubOgImage } = await import('./ogImage.service');

                    // 1. Companies OG
                    for (const company of validCompanies) {
                        const slug = company.slug;
                        if (!slug) continue;
                        if (!cache.companies.includes(slug)) {
                            // logger.info(`[StaticFeedService] Generating OG card for company: ${company}`);
                            // await generateAndUploadHubOgImage('company', company, slug);
                            cache.companies.push(slug);
                        }
                    }

                    // 2. Locations OG
                    for (const loc of validLocations) {
                        const slug = FeedGeneratorService.slugify(loc);
                        if (!slug) continue;
                        if (!cache.locations.includes(slug)) {
                            // logger.info(`[StaticFeedService] Generating OG card for location: ${loc}`);
                            // await generateAndUploadHubOgImage('location', loc, slug);
                            cache.locations.push(slug);
                        }
                    }

                    // 3. Skills OG
                    for (const skill of validSkills) {
                        const slug = FeedGeneratorService.slugify(skill);
                        if (!slug) continue;
                        if (!cache.skills.includes(slug)) {
                            const label = skill.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
                            // logger.info(`[StaticFeedService] Generating OG card for skill: ${label}`);
                            // await generateAndUploadHubOgImage('skill', label, slug);
                            cache.skills.push(slug);
                        }
                    }

                    // 4. Batches OG
                    for (const year of validBatches) {
                        const slug = year.toString();
                        if (!cache.batches.includes(slug)) {
                            // logger.info(`[StaticFeedService] Generating OG card for batch: ${year}`);
                            // await generateAndUploadHubOgImage('batch', year.toString(), slug);
                            cache.batches.push(slug);
                        }
                    }

                    // 5. Roles OG
                    for (const role of validRoles) {
                        const slug = FeedGeneratorService.slugify(role);
                        if (!slug) continue;
                        if (!cache.roles.includes(slug)) {
                            const label = role.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
                            // logger.info(`[StaticFeedService] Generating OG card for role: ${label}`);
                            // await generateAndUploadHubOgImage('role', label, slug);
                            cache.roles.push(slug);
                        }
                    }

                    // Save updated cache
                    const cacheBody = JSON.stringify(cache);
                    StorageService.writeLocalFile(this.GENERATED_HUBS_PATH, cacheBody);
                    await StorageService.uploadToR2('meta/generated-hubs.json', cacheBody, 'application/json');
                    logger.info('[StaticFeedService] Static OG cards generated and cache updated successfully!');
                } catch (err) {
                    logger.error('[StaticFeedService] Failed in static OG generation pipeline', err);
                }
            }

            // 11. Generate & Upload Taken Usernames
            let usernamesLength = 0;
            if (target === 'all' || target === 'bootstrap') {
                const usernames = await FeedGeneratorService.generateTakenUsernames();
                usernamesLength = usernames.length;
                const usernamesBody = JSON.stringify(usernames);
                StorageService.writeLocalFile(this.USERNAMES_PATH, usernamesBody);
                await StorageService.uploadToR2('meta/taken-usernames.min.json', usernamesBody, 'application/json');
            }

            // 12. Generate & Upload Links Feed
            if (target === 'all' || target === 'bootstrap') {
                const linksOpps = activeMapped.map(opp => ({
                    id: opp.id,
                    slug: opp.slug,
                    title: opp.title,
                    company: opp.company,
                    type: opp.type,
                    status: opp.status,
                    locations: opp.locations,
                    expiresAt: opp.expiresAt,
                    companyLogoUrl: opp.companyLogoUrl,
                    events: opp.events
                }));
                const linksFeed = { opportunities: linksOpps, timestamp: Date.now(), count: linksOpps.length };
                const linksBody = JSON.stringify(linksFeed);
                StorageService.writeLocalFile(this.LINKS_PATH, linksBody);
                await StorageService.uploadToR2('feeds/links.min.json', linksBody, 'application/json');
            }

            // 13. Generate & Upload Resources Feed
            if (target === 'all' || target === 'resources') {
                const resourcesFeed = await FeedGeneratorService.generateResourcesFeed();
                const resourcesBody = JSON.stringify(resourcesFeed);
                StorageService.writeLocalFile(this.RESOURCES_PATH, resourcesBody);
                await StorageService.uploadToR2('feeds/resources-feed.json', resourcesBody, 'application/json');
            }

            // 14. Upload companies metadata (root companies.json)
            //
            // Deliberately NOT wrapped in try/catch. Swallowing this failure let
            // the rebuild carry on to step 16 and bump the feed version, which
            // promoted a snapshot whose companies.json still held the previous
            // contents — and the new `?v=` URL then cached that mismatch for an
            // hour. A failed metadata upload has to fail the rebuild before the
            // version moves; the caller (and the admin button) already treat a
            // thrown refresh as a failed regeneration.
            if (target === 'all' || target === 'companies' || target === 'bootstrap') {
                const companiesMetadata = await FeedGeneratorService.generateCompaniesMetadata();
                const companiesBody = JSON.stringify(companiesMetadata);
                StorageService.writeLocalFile(path.join(this.PUBLIC_ROOT, 'companies.json'), companiesBody);
                await StorageService.uploadToR2('companies.json', companiesBody, 'application/json');
                logger.info(`[StaticFeedService] Uploaded companies.json (${companiesMetadata.length} companies)`);
            }

                // 15. Group & Upload Company Shards sequentially (garbage collect references)
                let companyShardsCount = 0;
                if (target === 'all' || target === 'companies' || target === 'bootstrap' || target === 'govt') {
                const groupedCompanies = new Map<string, { entry: CompanyDirectoryEntry | null; jobs: typeof activeMapped }>();
                for (const opp of activeMapped) {
                    if (!opp.company) continue;
                    const entry = companyEntryFor(opp.company as string);
                    const slug = entry?.slug ?? FeedGeneratorService.getCompanySlug(
                        opp.company as string,
                        (opp as { companyWebsite?: string | null }).companyWebsite ?? null,
                    );
                    if (!slug) continue;
                    const group: { entry: CompanyDirectoryEntry | null; jobs: typeof activeMapped } =
                        groupedCompanies.get(slug) ?? { entry, jobs: [] };
                    if (!group.entry && entry) group.entry = entry;
                    group.jobs.push(opp);
                    groupedCompanies.set(slug, group);
                }

                companyShardsCount = groupedCompanies.size;

                // Collect what is on the bucket BEFORE writing, so garbage
                // collection compares against the real prior state. Runs before
                // any delete regardless of outcome, so a later upload failure
                // leaves the previous set intact.
                const previousShardKeys = await StorageService.listR2Keys('companies/');
                const uploadedKeys: string[] = [];

                // Batched like the job shards below: an unthrottled await loop
                // over every company hammers R2 and trips its rate limiter.
                const SHARD_BATCH_SIZE = 10;
                const shardEntries = Array.from(groupedCompanies.entries());
                for (let i = 0; i < shardEntries.length; i += SHARD_BATCH_SIZE) {
                    const chunk = shardEntries.slice(i, i + SHARD_BATCH_SIZE);
                    await Promise.all(
                        chunk.map(async ([slug, group]) => {
                            const company = group.entry?.name ?? (group.jobs[0]?.company as string);
                            const shardData = {
                                company,
                                slug,
                                opportunities: group.jobs,
                                count: group.jobs.length,
                                timestamp: Date.now()
                            };
                            const body = JSON.stringify(shardData);
                            StorageService.writeLocalFile(path.join(this.COMPANIES_DIR, `${slug}.json`), body);
                            await StorageService.uploadToR2(`companies/${slug}.json`, body, 'application/json');
                            uploadedKeys.push(`companies/${slug}.json`);
                        })
                    );
                }

                // Garbage collect shards for companies that no longer have live
                // jobs. Only reached when every upload above succeeded, so a
                // partial run can never orphan a live shard. A truncated listing
                // means the bucket could not be fully enumerated, and deleting
                // from an incomplete picture would remove shards that are still
                // live - so a truncated list skips collection entirely.
                if (groupedCompanies.size > 0 && !previousShardKeys.truncated) {
                    const live = new Set(uploadedKeys);
                    const stale = previousShardKeys.keys.filter(
                        k => k.endsWith('.json') && !live.has(k)
                    );
                    let deleted = 0;
                    for (const key of stale) {
                        try {
                            await StorageService.deleteFromR2(key);
                            deleted++;
                        } catch (e) {
                            logger.warn(`[StaticFeedService] Failed to delete stale company shard ${key}`, e);
                        }
                    }
                    if (deleted > 0) {
                        logger.info(`[StaticFeedService] Removed ${deleted} stale company shard(s)`);
                    }
                }

                // Written from `allMapped`, not `activeMapped`: a company whose
                // last job expired must stay recognised as ever-published so its
                // crawled page renders an archive instead of a 404.
                await this.uploadCompanySlugHistory(
                    allMapped as unknown as Array<Record<string, unknown>>,
                    new Set(groupedCompanies.keys()),
                    previousCompanyDirectory,
                    companyDirectory.byName,
                );
            }

            // 15. Generate & Save Individual Job Shards locally, and upload them
            //
            // The shards used to be uploaded ONLY for the explicit 'jobs'
            // target, so a 'bootstrap' or 'all' rebuild wrote them to local
            // disk and left the CDN copy stale forever: /jobs/[slug] kept
            // resolving the pre-edit listing from jobs/<id>.json while the
            // list pages showed the new one. They are uploaded on every
            // rebuild that writes them.
            if (target === 'all' || target === 'bootstrap' || target === 'jobs') {
                StorageService.ensureDirectoryExists(this.JOBS_DIR);
                for (const opp of renderableMapped) {
                    const jobBody = JSON.stringify(opp);
                    const id = (opp as { id?: string }).id;
                    if (id) {
                        StorageService.writeLocalFile(path.join(this.JOBS_DIR, `${id}.json`), jobBody);
                    }
                }

                // Collect what is on the bucket BEFORE writing, so garbage
                // collection compares against the real prior state.
                const previousShardKeys = await StorageService.listR2Keys('jobs/');
                const uploadedKeys: string[] = [];

                // Upload to R2 with small batches to stay within free tier
                // RAM/network limits: an unthrottled await loop over every job
                // hammers R2 and trips its rate limiter.
                const BATCH_SIZE = 5;
                for (let i = 0; i < renderableMapped.length; i += BATCH_SIZE) {
                    const chunk = renderableMapped.slice(i, i + BATCH_SIZE);
                    await Promise.all(
                        chunk.map(opp => {
                            const id = (opp as { id?: string }).id;
                            if (!id) return Promise.resolve();
                            const jobBody = JSON.stringify(opp);
                            const key = `jobs/${id}.json`;
                            return StorageService.uploadToR2(key, jobBody, 'application/json')
                                .then(() => {
                                    uploadedKeys.push(key);
                                });
                        })
                    );
                    await new Promise(resolve => setTimeout(resolve, 50));
                }

                // Garbage collect the shards of jobs that are no longer live.
                // A shard that outlives its job keeps serving a live detail
                // page for a listing that was archived or deleted: the object
                // is still on the CDN and the web resolves /jobs/[slug] from
                // it. The company shards have had this for a while; the job
                // shards did not.
                await this.collectStaleJobShards(previousShardKeys, uploadedKeys);
            }

            // 16. Bump the feed version LAST.
            //
            // Every feed and job file is version-addressed (`?v=<version>`),
            // so the version is the cache key. Bumping it in the middle of the
            // run (step 8 before the company/job shards were uploaded) opened a
            // window where a client read the new version and requested objects
            // that still held the previous content — and the edge caches that
            // mismatch for an hour. Bumping after the last upload means a new
            // version can only ever point at the snapshot it names.
            await this.bumpFeedVersion();

            logger.info('Static shards regenerated successfully', {
                target,
                companies: companyShardsCount,
                jobsInBootstrap: activeMapped.length,
                usernamesCount: usernamesLength
            });

            // The snapshot on the CDN has moved, so the web app has to be told
            // that its cached copies of the feeds are stale.
            //
            // This is the ONE place that knows the new snapshot exists: the
            // feed version was bumped and every shard was uploaded above. A
            // tag bust only makes Next re-read the SAME CDN URL, so the
            // announcement has to happen after the upload — announcing it
            // earlier re-caches the version that is about to be replaced.
            //
            // Fire-and-forget: a web app that cannot be reached must not fail
            // the rebuild that already succeeded.
            void notifyWebFeedChanged(`feed-refresh:${target}`);
        } catch (error) {
            // Rethrow: callers (the admin regenerate endpoint in particular)
            // need to know the regeneration failed. Swallowing here made
            // /regenerate-feeds report success on a total R2 outage, and the
            // admin UI showed "successfully regenerated" either way.
            logger.error('Failed to regenerate static shards', error);
            throw error;
        }
    }

    /**
     * Delete the per-job shards of jobs that are no longer in the feed.
     *
     * `renderableMapped` holds live rows and the 45-day expired-page grace set.
     * A swept, otherwise inactive, or older listing is missing from the uploaded
     * set and its shard is collected here. Without this the CDN keeps serving
     * `jobs/<id>.json` for a listing the web no longer considers renderable.
     *
     * Guards, in the same spirit as the company shard GC above:
     *   - a truncated bucket listing means the bucket could not be fully
     *     enumerated, and deleting from an incomplete picture would remove
     *     shards that are still live, so collection is skipped entirely;
     *   - an empty upload set means this run found no live job at all, which
     *     is far more likely to be a broken query than an empty catalogue, so
     *     nothing is deleted.
     */
    private static async collectStaleJobShards(
        previousShardKeys: { keys: string[]; truncated: boolean },
        uploadedKeys: string[],
    ): Promise<void> {
        if (previousShardKeys.truncated) {
            logger.warn('[StaticFeedService] Skipping job shard cleanup: the bucket listing was truncated');
            return;
        }
        if (uploadedKeys.length === 0) {
            logger.warn('[StaticFeedService] Skipping job shard cleanup: no live job shard was written');
            return;
        }

        const live = new Set(uploadedKeys);
        const stale = previousShardKeys.keys.filter(
            k => k.endsWith('.json') && !live.has(k)
        );
        let deleted = 0;
        for (const key of stale) {
            try {
                await StorageService.deleteFromR2(key);
                deleted++;
            } catch (e) {
                logger.warn(`[StaticFeedService] Failed to delete stale job shard ${key}`, e);
            }
        }
        if (deleted > 0) {
            logger.info(`[StaticFeedService] Removed ${deleted} stale job shard(s)`);
        }
    }

    /**
     * Upload an individual job JSON directly to R2 (atomic update on publish/edit - 1 small upload).
     *
     * The shard is only reachable at a NEW `?v=` URL, so the version has to move
     * with it. Writing the file alone left the edit invisible: the web app kept
     * requesting `jobs/<id>.json?v=<old version>`, which the edge served from
     * cache. When a debounced refresh is already scheduled, that refresh bumps
     * the version moments later, and two bumps in a row would only churn cache
     * keys, so the bump is skipped in that case.
     */
    static async uploadSingleJob(opportunity: Record<string, unknown>): Promise<void> {
        try {
            const mapped = FeedGeneratorService.mapFeedOpportunities([opportunity])[0];
            if (!mapped) return;
            const jobBody = JSON.stringify(mapped);
            const id = (opportunity as { id?: string }).id;

            StorageService.ensureDirectoryExists(this.JOBS_DIR);
            if (id) {
                StorageService.writeLocalFile(path.join(this.JOBS_DIR, `${id}.json`), jobBody);
                await StorageService.uploadToR2(`jobs/${id}.json`, jobBody, 'application/json');
            }

            if (!this.refreshTimer) {
                await this.bumpFeedVersion();
            }
        } catch (error) {
            logger.error('[StaticFeedService] Failed to upload single job JSON to R2', error);
        }
    }
}
