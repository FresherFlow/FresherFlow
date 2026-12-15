import path from 'path';
import { prisma } from '@fresherflow/database';
import { OpportunityStatus } from '@fresherflow/types';
import { logger } from '@fresherflow/utils';
import { StorageService } from './storage.service';
import { FeedGeneratorService } from './feedGenerator.service';
import { CompanyDirectoryService } from './companyDirectory.service';
import { notifyWebFeedChanged } from './webRevalidation.service';
import { StaticFeedPaths } from './staticFeedPaths';
import { hasLiveDrive, isBaseLive, isGovernmentRow, isWalkinRow } from './staticFeedPredicates';
import { uploadStaticFeedSitemaps } from './staticFeedSitemap';
import { uploadCompanyShards } from './staticFeedCompanyShards';
import { uploadJobShards } from './staticFeedJobShards';

type FeedStats = Awaited<ReturnType<typeof FeedGeneratorService.generateStats>>;

let statsCache: { value: FeedStats; at: number } | null = null;
let statsPending: Promise<FeedStats> | null = null;

/**
 * /meta/stats.json used to run six counts plus ten government-category
 * counts on every request. Collapse bursts to one generation per minute
 * and share the in-flight promise across concurrent callers.
 */
export async function getCachedStaticFeedStats(
    generateStats: () => Promise<FeedStats>,
): Promise<FeedStats> {
    const now = Date.now();
    if (statsCache && now - statsCache.at < 60_000) return statsCache.value;
    if (statsPending) return statsPending;

    statsPending = generateStats()
        .then((value) => {
            putStaticFeedStatsCache(value);
            return value;
        })
        .finally(() => {
            statsPending = null;
        });
    return statsPending;
}

function putStaticFeedStatsCache(value: FeedStats): void {
    statsCache = { value, at: Date.now() };
}

export function invalidateStaticFeedStatsCache(): void {
    statsCache = null;
}

/**
 * REFRESH USERNAMES ALONE
 */
export async function refreshStaticFeedUsernames() {
    try {
        StorageService.ensureDirectoryExists(StaticFeedPaths.META_DIR);
        const usernames = await FeedGeneratorService.generateTakenUsernames();
        const body = JSON.stringify(usernames);
        StorageService.writeLocalFile(StaticFeedPaths.USERNAMES_PATH, body);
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
export async function refreshStaticFeeds(target: string = 'all'): Promise<void> {
    try {
        logger.info(`Starting static asset regeneration (Target: ${target})...`);

        // Load companies.json to map company names to their custom slugs
        await FeedGeneratorService.loadCompanySlugMap();

        // 1. Ensure dirs
        [StaticFeedPaths.PUBLIC_ROOT, StaticFeedPaths.FEEDS_DIR, StaticFeedPaths.SITEMAPS_DIR, StaticFeedPaths.META_DIR, StaticFeedPaths.JOBS_DIR, StaticFeedPaths.COMPANIES_DIR].forEach(d => {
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

        const allMapped = FeedGeneratorService.mapFeedOpportunities(allOpportunities);
        const now = new Date();
        const nowMs = now.getTime();

        // 3. Split live vs dead in memory. The consolidated query above
        // intentionally still fetches every live-status row (dead rows are
        // needed below for the expired feed + per-job shards), so this
        // filter is what decides live membership. It mirrors
        // FeedGeneratorService.baseLiveWhere: sweeper stamp, main
        // deadline, and the three secondary deadline axes. Only
        // membership tightens — row shape is unchanged.

        // Apply lifecycle checks to raw Prisma rows before mapping: mapFeedOpportunities
        // drops those fields from the client payload, which would make expired rows look live.
        const liveOpportunityIds = new Set(allOpportunities.filter((opp) => isBaseLive(opp, nowMs)).map((opp) => opp.id));
        const activeMapped = allMapped.filter((opp) => liveOpportunityIds.has(opp.id as string));
        const indexMapped = activeMapped.filter((opp) => hasLiveDrive(opp, nowMs));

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

        // 4. Generate & Upload Master Bootstrap Feed & Daily Date-Based Feeds
        if (target === 'all' || target === 'bootstrap') {
            const bootstrap = {
                opportunities: activeMapped,
                timestamp: Date.now(),
                generatedAt: now.toISOString(),
                count: activeMapped.length
            };
            const bootstrapBody = JSON.stringify(bootstrap);
            StorageService.writeLocalFile(StaticFeedPaths.BOOTSTRAP_PATH, bootstrapBody);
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
            StorageService.writeLocalFile(StaticFeedPaths.FEED_INDEX_PATH, indexBody);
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
            StorageService.writeLocalFile(StaticFeedPaths.GOVERNMENT_PATH, governmentBody);
            await StorageService.uploadToR2('feeds/government-feed.json', governmentBody, 'application/json');
        }

        // 5b. Generate & Upload Walk-ins Feed (including Hyderabad Tech Cluster Map Feed)
        if (target === 'all' || target === 'walkin' || target === 'bootstrap') {
            const walkinMapped = activeMapped.filter(opp => isWalkinRow(opp) && hasLiveDrive(opp, nowMs));
            const walkins = {
                opportunities: walkinMapped,
                timestamp: Date.now(),
                generatedAt: now.toISOString(),
                count: walkinMapped.length
            };
            const walkinsBody = JSON.stringify(walkins);
            StorageService.writeLocalFile(StaticFeedPaths.WALKINS_PATH, walkinsBody);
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
            StorageService.writeLocalFile(StaticFeedPaths.EXPIRED_FEED_PATH, expiredBody);
            await StorageService.uploadToR2('feeds/expired-feed.min.json', expiredBody, 'application/json');
        }

        // 7. Sync syllabus.json from R2
        if (target === 'all' || target === 'govt') {
            try {
                const syllabusBody = await StorageService.fetchFromR2('feeds/syllabus.json') || await StorageService.fetchFromR2('syllabus.json');
                if (syllabusBody) {
                    StorageService.writeLocalFile(StaticFeedPaths.SYLLABUS_PATH, syllabusBody);
                } else {
                    const localSyllabus = StorageService.readLocalFile(StaticFeedPaths.SYLLABUS_PATH);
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
            putStaticFeedStatsCache(stats);
            const statsBody = JSON.stringify(stats);
            StorageService.writeLocalFile(StaticFeedPaths.STATS_PATH, statsBody);
            await StorageService.uploadToR2('meta/stats.json', statsBody, 'application/json');
        }


        // 10. Generate & Upload Sitemap XML and JSON Data
        if (target === 'all' || target === 'sitemap' || target === 'bootstrap' || target === 'govt') {
            const profileSitemapData = await FeedGeneratorService.generateProfileSitemapData();
            await uploadStaticFeedSitemaps({
                activeMapped,
                renderableMapped,
                companyDirectory,
                nowMs,
                profileSitemapData,
            });
        }

        // 11. Generate & Upload Taken Usernames
        let usernamesLength = 0;
        if (target === 'all' || target === 'bootstrap') {
            const usernames = await FeedGeneratorService.generateTakenUsernames();
            usernamesLength = usernames.length;
            const usernamesBody = JSON.stringify(usernames);
            StorageService.writeLocalFile(StaticFeedPaths.USERNAMES_PATH, usernamesBody);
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
            StorageService.writeLocalFile(StaticFeedPaths.LINKS_PATH, linksBody);
            await StorageService.uploadToR2('feeds/links.min.json', linksBody, 'application/json');
        }

        // 13. Generate & Upload Resources Feed
        if (target === 'all' || target === 'resources') {
            const resourcesFeed = await FeedGeneratorService.generateResourcesFeed();
            const resourcesBody = JSON.stringify(resourcesFeed);
            StorageService.writeLocalFile(StaticFeedPaths.RESOURCES_PATH, resourcesBody);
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
            StorageService.writeLocalFile(path.join(StaticFeedPaths.PUBLIC_ROOT, 'companies.json'), companiesBody);
            await StorageService.uploadToR2('companies.json', companiesBody, 'application/json');
            logger.info(`[StaticFeedService] Uploaded companies.json (${companiesMetadata.length} companies)`);
        }

        // 15. Group & Upload Company Shards sequentially (garbage collect references)
        let companyShardsCount = 0;
        if (target === 'all' || target === 'companies' || target === 'bootstrap' || target === 'govt') {
            companyShardsCount = await uploadCompanyShards({
                activeMapped,
                allMapped,
                previousCompanyDirectory,
                companyDirectory,
            });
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
            await uploadJobShards(renderableMapped);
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
        await StaticFeedPaths.bumpFeedVersion();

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
