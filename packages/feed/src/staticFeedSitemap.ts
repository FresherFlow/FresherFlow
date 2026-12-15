import path from 'path';
import { assertSitemapBaseUrl } from './sitemapBase';
import { getPublicSiteUrl } from './runtimeConfig';
import { StorageService } from './storage.service';
import { FeedGeneratorService } from './feedGenerator.service';
import type { CompanyDirectory, CompanyDirectoryEntry } from './companyDirectory.service';
import { StaticFeedPaths } from './staticFeedPaths';
import { hasLiveDrive, isGovernmentRow, isWalkinRow } from './staticFeedPredicates';

type MappedOpportunity = Record<string, unknown>;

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

interface StaticFeedSitemapArgs {
    activeMapped: MappedOpportunity[];
    renderableMapped: MappedOpportunity[];
    companyDirectory: CompanyDirectory;
    nowMs: number;
    /** Public profile usernames for `/u/{username}` sitemap entries. */
    profileSitemapData: Array<{ username: string; profilePublishedAt: Date | null }>;
}

export async function uploadStaticFeedSitemaps({
    activeMapped,
    renderableMapped,
    companyDirectory,
    nowMs,
    profileSitemapData,
}: StaticFeedSitemapArgs): Promise<void> {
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
    const sitemapOpps = renderableMapped;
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
        .filter(([, count]) => count >= 5)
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
        ...Array.from(activeRolesCounts.entries()).filter(([, count]) => count >= 5).map(([r]) => r)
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
        .filter(([, count]) => count >= 3)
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
    activeMapped.forEach(opp => {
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
    validCompanies.filter(c => activeMapped.some((o) => o.company === c.name)).forEach(c => companiesXml += `  <url><loc>${xmlLoc(baseUrl)}/companies/${xmlLoc(c.slug)}</loc><changefreq>daily</changefreq></url>\n`);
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
    const walkinOpps = activeMapped.filter((o) => isWalkinRow(o) && hasLiveDrive(o, nowMs));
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
    // Live-only, unlike sitemapOpps (renderable = live + 45-day grace):
    // an expired govt URL in the sitemap advertises a dead page (P1-6).
    const govtOpps = activeMapped.filter(isGovernmentRow);
    govtOpps.forEach(opp => {
        const slugOrId = (opp.slug || opp.id) as string;
        const rawDate = (opp.updatedAt || opp.postedAt) as string | Date | undefined;
        const dateStr = rawDate ? new Date(rawDate).toISOString().split('T')[0] : staticDate;
        govtXml += `  <url><loc>${xmlLoc(baseUrl)}/govt/${encodeURIComponent(slugOrId)}</loc><lastmod>${dateStr}</lastmod><changefreq>weekly</changefreq></url>\n`;
    });
    govtXml += '</urlset>';

    // 9. sitemap-profiles.xml (one or more shards, 50k URLs each)
    //
    // Public profiles are high-cardinality: every `/u/{username}` page that is
    // live, public/unlisted and published gets one entry. Sharded so a single
    // file never exceeds the 50,000 URL sitemap limit.
    const PROFILE_PAGE_SIZE = 50_000;
    const profileSitemapFiles: string[] = [];
    for (let shard = 0; shard * PROFILE_PAGE_SIZE < profileSitemapData.length; shard++) {
        const slice = profileSitemapData.slice(shard * PROFILE_PAGE_SIZE, (shard + 1) * PROFILE_PAGE_SIZE);
        const profileShardXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
            slice.map(p => {
                const dateStr = p.profilePublishedAt ? new Date(p.profilePublishedAt).toISOString().split('T')[0] : staticDate;
                return `  <url><loc>${xmlLoc(baseUrl)}/u/${xmlLoc(p.username)}</loc><lastmod>${dateStr}</lastmod><changefreq>weekly</changefreq></url>`;
            }).join('\n') +
            `\n</urlset>`;
        const fileName = `sitemap-profiles${shard > 0 ? `-${shard + 1}` : ''}.xml`;
        StorageService.writeLocalFile(path.join(StaticFeedPaths.SITEMAPS_DIR, fileName), profileShardXml);
        await StorageService.uploadToR2(`sitemaps/${fileName}`, profileShardXml, 'application/xml');
        profileSitemapFiles.push(fileName);
    }

    // 10. sitemap-index.xml
    const sitemaps = [
        'sitemap-jobs.xml',
        'sitemap-walkins.xml',
        'sitemap-govt.xml',
        'sitemap-companies.xml',
        'sitemap-skills.xml',
        'sitemap-roles.xml',
        'sitemap-locations.xml',
        'sitemap-batches.xml',
        ...profileSitemapFiles,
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
    StorageService.writeLocalFile(StaticFeedPaths.SITEMAP_INDEX_PATH, indexXml);
    StorageService.writeLocalFile(StaticFeedPaths.SITEMAP_PATH, indexXml); // Write to sitemap.xml as index sitemap
    StorageService.writeLocalFile(path.join(StaticFeedPaths.SITEMAPS_DIR, 'sitemap-jobs.xml'), jobsXml);
    StorageService.writeLocalFile(path.join(StaticFeedPaths.SITEMAPS_DIR, 'sitemap-walkins.xml'), walkinsXml);
    StorageService.writeLocalFile(path.join(StaticFeedPaths.SITEMAPS_DIR, 'sitemap-govt.xml'), govtXml);
    StorageService.writeLocalFile(path.join(StaticFeedPaths.SITEMAPS_DIR, 'sitemap-companies.xml'), companiesXml);
    StorageService.writeLocalFile(path.join(StaticFeedPaths.SITEMAPS_DIR, 'sitemap-skills.xml'), skillsXml);
    StorageService.writeLocalFile(path.join(StaticFeedPaths.SITEMAPS_DIR, 'sitemap-roles.xml'), rolesXml);
    StorageService.writeLocalFile(path.join(StaticFeedPaths.SITEMAPS_DIR, 'sitemap-locations.xml'), locationsXml);
    StorageService.writeLocalFile(path.join(StaticFeedPaths.SITEMAPS_DIR, 'sitemap-batches.xml'), batchesXml);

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
    StorageService.writeLocalFile(StaticFeedPaths.SITEMAP_DATA_PATH, sitemapDataBody);
    await StorageService.uploadToR2('sitemaps/sitemap-data.json', sitemapDataBody, 'application/json');
}
