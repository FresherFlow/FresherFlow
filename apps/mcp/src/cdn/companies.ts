/**
 * Company reads from the public CDN catalog.
 *
 * Two files answer "does this company have jobs?" without an API call:
 *  - `companies.json` — the company directory (name, slug, site, logo);
 *  - `companies/{slug}.json` — that company's listings.
 *
 * The shard is the reason this tool exists: `get_jobs(company=…)` has to scan
 * the whole index, while the shard is one small file and is exact.
 */

import { fetchCatalogJson, resolveCatalogBase } from './client.js';
import {
    COMPANIES_TTL_MS,
    catalogCacheExpiresAt,
    catalogCacheKey,
    decideCatalogCacheAction,
} from './catalogCache.js';
import { asNullableText, asText } from '../coerce.js';
import {
    isLiveOpportunity,
    newestFirst,
    toJobSummary,
    type FeedOpportunity,
    type JobSummary,
} from './jobs.js';

export type CompanyRef = {
    name: string;
    slug: string;
    url: string | null;
    logoUrl: string | null;
};

export type CompanyJobsResult = {
    found: boolean;
    company: CompanyRef | null;
    pageUrl: string | null;
    hasLiveJobs: boolean;
    total: number;
    returned: number;
    truncated: boolean;
    jobs: JobSummary[];
};

const MAX_JOBS = 50;

let companiesCache: { key: string; expiresAt: number; companies: CompanyRef[] } | undefined;

/** Lowercase slug from free text: alphanumeric runs joined by one dash, edge dashes stripped. */
export function slugifyCompany(value: string): string {
    return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** One directory (or shard) record as the tools return it; null when it has no usable name/slug. */
export function toCompanyRef(value: unknown): CompanyRef | null {
    if (!value || typeof value !== 'object') return null;
    const record = value as Record<string, unknown>;
    const name = asText(record.name).trim();
    const slug = asText(record.slug).trim() || slugifyCompany(name);
    if (!name || !slug) return null;
    return {
        name,
        slug,
        url: asNullableText(record.url),
        logoUrl: asNullableText(record.logo_url),
    };
}

/** The companies.json directory as refs; a non-array payload is an empty directory. */
export function toCompanyRefs(data: unknown): CompanyRef[] {
    return Array.isArray(data)
        ? data.map(toCompanyRef).filter((company): company is CompanyRef => company !== null)
        : [];
}

async function loadCompanies(base: URL): Promise<CompanyRef[]> {
    if (companiesCache && decideCatalogCacheAction({ entry: companiesCache, key: catalogCacheKey(base), now: Date.now() }) === 'use-fresh') {
        return companiesCache.companies;
    }
    const data = await fetchCatalogJson('/companies.json', base, { maxBytes: 4 * 1024 * 1024 });
    const companies = toCompanyRefs(data);
    companiesCache = { key: catalogCacheKey(base), expiresAt: catalogCacheExpiresAt(Date.now(), COMPANIES_TTL_MS), companies };
    return companies;
}

/** Directory lookup by exact slug, then exact name, then a name substring; first match wins per tier. */
export function matchCompany(companies: CompanyRef[], query: string): CompanyRef | null {
    const needle = query.trim().toLowerCase();
    if (!needle) return null;
    return companies.find((company) => company.slug.toLowerCase() === needle)
        ?? companies.find((company) => company.name.toLowerCase() === needle)
        ?? companies.find((company) => company.name.toLowerCase().includes(needle))
        ?? null;
}

/** The matched company's slug, or a slugified guess at the query for a shard the directory does not list. */
export function resolveCompanySlug(matched: CompanyRef | null, query: string): string {
    return matched?.slug ?? slugifyCompany(query);
}

/** Canonical FresherFlow company page for a ref; null when there is no company. */
export function companyPageUrl(company: CompanyRef | null, siteUrl: string): string | null {
    return company ? `${siteUrl}/companies/${encodeURIComponent(company.slug)}` : null;
}

/** The directory match when there is one, else the company identity the shard itself carries. */
export function companyFromShard(matched: CompanyRef | null, shard: { company?: unknown; slug?: unknown }): CompanyRef | null {
    return matched ?? toCompanyRef({ name: shard.company, slug: shard.slug });
}

export type CompanyLiveJobs = {
    jobs: JobSummary[];
    total: number;
    truncated: boolean;
};

/** One shard's live listings, newest first and capped, as summaries; total counts every live row. */
export function liveCompanyJobs(opportunities: unknown, now: number, siteUrl: string, limit = MAX_JOBS): CompanyLiveJobs {
    const rows: FeedOpportunity[] = Array.isArray(opportunities)
        ? opportunities as FeedOpportunity[]
        : [];
    const live = rows.filter((row) => isLiveOpportunity(row, now)).sort(newestFirst);
    const jobs = live.slice(0, limit).map((row) => toJobSummary(row, siteUrl));
    return { jobs, total: live.length, truncated: live.length > jobs.length };
}

export async function getCompanyJobs(query: string, baseUrl?: string, siteUrl = ''): Promise<CompanyJobsResult> {
    const base = resolveCatalogBase(baseUrl);
    const companies = await loadCompanies(base);
    const matched = matchCompany(companies, query);

    // Fall back to a slug guess so a company that has a shard but is missing
    // from the directory is still answerable. The shard is authoritative.
    const slug = resolveCompanySlug(matched, query);
    if (!slug) {
        return { found: false, company: null, pageUrl: null, hasLiveJobs: false, total: 0, returned: 0, truncated: false, jobs: [] };
    }

    const shard = await fetchCatalogJson(`/companies/${encodeURIComponent(slug)}.json`, base, {
        maxBytes: 12 * 1024 * 1024,
        timeoutMs: 8_000,
        optional: true,
    }) as { opportunities?: unknown; company?: unknown; slug?: unknown } | null;

    if (!shard) {
        // A known directory entry with no shard has no listings; an unknown
        // company is reported as not found so the agent can say so plainly.
        const company = matched ?? null;
        return {
            found: company !== null,
            company,
            pageUrl: companyPageUrl(company, siteUrl),
            hasLiveJobs: false,
            total: 0,
            returned: 0,
            truncated: false,
            jobs: [],
        };
    }

    const company = companyFromShard(matched, shard);
    const now = Date.now();
    const { jobs, total, truncated } = liveCompanyJobs(shard.opportunities, now, siteUrl);

    return {
        found: company !== null,
        company,
        pageUrl: companyPageUrl(company, siteUrl),
        hasLiveJobs: total > 0,
        total,
        returned: jobs.length,
        truncated,
        jobs,
    };
}
