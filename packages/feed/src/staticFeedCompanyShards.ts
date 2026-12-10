import path from 'path';
import { getCompanySlug, logger, normalizeCompanyName } from '@fresherflow/utils';
import { StorageService } from './storage.service';
import { FeedGeneratorService } from './feedGenerator.service';
import type { CompanyDirectory, CompanyDirectoryEntry } from './companyDirectory.service';
import { StaticFeedPaths } from './staticFeedPaths';

type MappedOpportunity = Record<string, unknown>;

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
async function uploadCompanySlugHistory(
    opportunities: Array<{ company?: unknown; companyWebsite?: unknown }>,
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
    StorageService.writeLocalFile(StaticFeedPaths.COMPANY_SLUG_HISTORY_PATH, body);
    await StorageService.uploadToR2('meta/company-slug-history.json', body, 'application/json');
    logger.info(`[StaticFeedService] Company slug history: ${everLive.size} known slugs, ${Object.keys(aliases).length} aliases`);
}

interface CompanyShardsArgs {
    activeMapped: MappedOpportunity[];
    allMapped: MappedOpportunity[];
    previousCompanyDirectory: CompanyDirectoryEntry[];
    companyDirectory: CompanyDirectory;
}

export async function uploadCompanyShards({
    activeMapped,
    allMapped,
    previousCompanyDirectory,
    companyDirectory,
}: CompanyShardsArgs): Promise<number> {
    const companyEntryFor = (name: string): CompanyDirectoryEntry | null =>
        companyDirectory.byName.get(normalizeCompanyName(name)) ?? null;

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
                StorageService.writeLocalFile(path.join(StaticFeedPaths.COMPANIES_DIR, `${slug}.json`), body);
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
    await uploadCompanySlugHistory(
        allMapped,
        new Set(groupedCompanies.keys()),
        previousCompanyDirectory,
        companyDirectory.byName,
    );
    return groupedCompanies.size;
}
