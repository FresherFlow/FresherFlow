/**
 * Live listing reads from the public CDN catalog.
 *
 * `feed-index.json` is the searchable snapshot; `jobs/{id}.json` is one listing.
 * Both are public and free, so these functions back the anonymous tools and
 * never touch the authenticated API.
 */

import { fetchCatalogJson, resolveCatalogBase } from './client.js';
import {
    FEED_INDEX_TTL_MS,
    catalogCacheExpiresAt,
    catalogCacheKey,
    decideCatalogCacheAction,
    decideCatalogPendingAction,
    shouldClearCatalogPending,
} from './catalogCache.js';
import { asNullableText, asNumber, asText, asTextList } from '../coerce.js';

export type JobSummary = {
    id: string; slug: string | null; title: string; company: string;
    locations: string[]; employmentTypes: string[]; workMode: string | null;
    category: string; recruitmentMethod: string; salaryRange: string | null;
    salaryPeriod: string | null; experienceMin: number | null; experienceMax: number | null;
    postedAt: string | null; expiresAt: string | null; applyLink: string | null;
    companyLogoUrl: string | null;
    requiredSkills: string[]; allowedDegrees: string[]; allowedPassoutYears: number[];
    /** Listing timestamps as stored by FresherFlow (not a re-check of the employer page). */
    updatedAt: string | null; publishedAt: string | null; jobFunction: string | null;
    /** Derived from known deadlines only; see applicationStatusOf. */
    applicationStatus: 'OPEN' | 'CLOSED';
    /** true when the listing explicitly requires 0 years, false when it requires more, null when unknown. */
    fresherEligible: boolean | null;
    /** Derived role family, e.g. software-development, data, qa-testing. Null when no rule matched. */
    roleFamily: string | null;
    /** Employer-page re-check time when a source provides one; FresherFlow feeds currently carry none. */
    lastCheckedAt: string | null;
    /** Walk-in venue fields when the feed row carries driveDetails; null otherwise. */
    city?: string | null;
    clusterName?: string | null;
    pincode?: string | null;
    landmark?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    nextDriveAt?: string | null;
    dates?: string[];
    coordSource?: 'exact' | 'cluster' | 'none' | null;
    url: string | null;
};

export type SimilarJob = {
    id: string; slug: string | null; title: string; company: string;
    url: string | null; postedAt: string | null; roleFamily: string | null;
};

/** `newest` matches every other catalog tool; `closing-soon` answers "what should I apply to first?". */
export type JobsSort = 'newest' | 'closing-soon';

export type JobsQuery = {
    q?: string; city?: string; area?: string; pincode?: string; company?: string; type?: string;
    /** User-facing category, same names as the website hubs. */
    category?: string;
    /** Exact EmploymentType value, e.g. PART_TIME, FREELANCE, FULL_TIME. */
    employmentType?: string;
    /** Exact RecruitmentMethod value, e.g. WALK_IN, OFF_CAMPUS. */
    recruitmentMethod?: string;
    degree?: string; passoutYear?: number; skill?: string; workMode?: string;
    /** Derived role family filter (see deriveRoleFamily); 'other' matches listings with no derived family. */
    roleFamily?: string;
    /** Only listings explicitly open to freshers (minimum experience 0). */
    fresherOnly?: boolean;
    /** Only listings whose minimum experience is at most this many years; unspecified experience still matches. */
    maxExperienceYears?: number;
    postedWithinDays?: number; closesWithinDays?: number;
    sort?: JobsSort; page?: number; limit?: number;
};

/**
 * Category predicates mirror apps/web/src/features/jobs/utils/walkinMapUtils.ts
 * (matchesFeedType). The axes are independent in the DB: a listing can be both
 * an internship and a walk-in, or part-time and remote. `job` is the remaining
 * EMPLOYMENT category after the other dimensions are removed — it is not a
 * stored category value.
 */
export function categoriesOf(item: FeedOpportunity) {
    const types = asTextList(item.employmentTypes).map((value) => value.toUpperCase());
    const method = asText(item.recruitmentMethod).toUpperCase();
    const workMode = asText(item.workMode).toUpperCase();
    const title = asText(item.title);
    const locations = asTextList(item.locations);
    const kind = asText(item.type).toUpperCase();
    const sector = asText(item.sector).toUpperCase();
    const drive = item.driveDetails !== null && item.driveDetails !== undefined;
    const governmentDetails = item.governmentJobDetails !== null && item.governmentJobDetails !== undefined;

    const isGovernment = sector === 'GOVERNMENT' || governmentDetails;
    const isWalkIn = method === 'WALK_IN' || drive || kind.includes('WALK');
    const isOffCampus = ['OFF_CAMPUS', 'ON_CAMPUS', 'POOL_CAMPUS'].includes(method);
    const isDrive = isWalkIn || isOffCampus;
    const isInternship = types.includes('INTERNSHIP') || kind.includes('INTERN');
    const isRemote = workMode === 'REMOTE'
        || locations.some((value) => /remote|work from home|wfh|pan india/i.test(value))
        || /remote/i.test(title);
    const isFullTime = types.includes('FULL_TIME');
    const isPartTime = types.includes('PART_TIME');
    const isFreelance = types.includes('FREELANCE');
    const category = asText(item.category).toUpperCase() || 'EMPLOYMENT';
    const isJob = category === 'EMPLOYMENT'
        && !isInternship && !isDrive && !isGovernment && !isRemote;

    return {
        government: isGovernment, walkIn: isWalkIn, offCampus: isOffCampus,
        internship: isInternship, remote: isRemote, fullTime: isFullTime,
        partTime: isPartTime, freelance: isFreelance, job: isJob,
        types, method,
    };
}

/** Map the user-facing category names advertised by get_jobs to a predicate. */
export function matchesCategory(c: ReturnType<typeof categoriesOf>, category: string): boolean {
    switch (category) {
        case 'job': return c.job;
        case 'internship': return c.internship;
        case 'remote': return c.remote;
        case 'full-time': return c.fullTime;
        case 'part-time': return c.partTime;
        case 'freelance': return c.freelance;
        case 'off-campus': return c.offCampus;
        case 'walk-in': return c.walkIn;
        case 'government': return c.government;
        default: return false;
    }
}
export type JobsResponse = { jobs: JobSummary[]; total: number; page: number; limit: number; hasMore: boolean; nextPage: number | null };

export type FeedOpportunity = Record<string, unknown>;
export type FeedSnapshot = { opportunities: FeedOpportunity[] };

const MAX_JOB_BYTES = 1024 * 1024;

let cache: { key: string; expiresAt: number; snapshot: FeedSnapshot } | undefined;
let pendingIndex: { key: string; promise: Promise<FeedSnapshot> } | undefined;

async function loadIndex(baseUrl: string | undefined): Promise<FeedSnapshot> {
    const base = resolveCatalogBase(baseUrl);
    const key = catalogCacheKey(base);
    if (cache && decideCatalogCacheAction({ entry: cache, key, now: Date.now() }) === 'use-fresh') return cache.snapshot;
    if (pendingIndex && decideCatalogPendingAction({ pending: pendingIndex, key }) === 'use-pending') return pendingIndex.promise;

    const promise = fetchIndex(base);
    pendingIndex = { key, promise };
    try {
        return await promise;
    } finally {
        if (shouldClearCatalogPending(pendingIndex, promise)) pendingIndex = undefined;
    }
}

async function fetchIndex(base: URL): Promise<FeedSnapshot> {
    const data = await fetchCatalogJson('/feeds/feed-index.json', base) as { opportunities?: unknown };
    if (!data || !Array.isArray(data.opportunities)) throw new Error('Public catalog has an invalid format.');
    const snapshot = { opportunities: data.opportunities as FeedOpportunity[] };
    cache = { key: catalogCacheKey(base), expiresAt: catalogCacheExpiresAt(Date.now(), FEED_INDEX_TTL_MS), snapshot };
    return snapshot;
}

// asText / asNullableText / asTextList / asNumber live in ../coerce.js (canonical unknown narrowing).
export function asYearList(value: unknown): number[] {
    if (!Array.isArray(value)) return [];
    return value.flatMap((item) => {
        const year = typeof item === 'number' ? item : typeof item === 'string' && /^\d{4}$/.test(item.trim()) ? Number(item) : NaN;
        return Number.isInteger(year) && year >= 1950 && year <= 2100 ? [year] : [];
    });
}
export function asRecord(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : null;
}

/** Newest first, undated last. Every catalog tool orders alike. */
export function newestFirst(a: FeedOpportunity, b: FeedOpportunity): number {
    const time = (item: FeedOpportunity): number => {
        const parsed = Date.parse(asText(item.postedAt));
        return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
    };
    return time(b) - time(a);
}

/** Derived role family from title, job function and skills — the feed stores no role taxonomy. */
export function deriveRoleFamily(item: FeedOpportunity): string | null {
    if (asText(item.sector).toUpperCase() === 'GOVERNMENT'
        || (item.governmentJobDetails !== null && item.governmentJobDetails !== undefined)) return 'government';
    const text = `${asText(item.title)} ${asText(item.jobFunction)} ${asTextList(item.requiredSkills).join(' ')}`.toLowerCase();
    if (/cyber|infosec|information security|security analyst|soc analyst|penetration|vulnerability/.test(text)) return 'cybersecurity';
    if (/\bqa\b|quality assurance|test engineer|automation test|software test|\bsdet\b/.test(text)) return 'qa-testing';
    if (/data analyst|data scientist|data engineer|data science|machine learning|artificial intelligence|analytics|\bml\b/.test(text)) return 'data';
    if (/devops|cloud|kubernetes|\bsre\b|site reliability|platform engineer|\baws\b|\bazure\b|\bgcp\b|docker/.test(text)) return 'cloud-devops';
    if (/technical support|it support|support engineer|help desk|service desk|customer support/.test(text)) return 'it-support';
    if (/software|developer|engineer|programmer|frontend|backend|full.?stack|web developer|mobile developer|android|\bsde\b/.test(text)) return 'software-development';
    return null;
}

/** Explicit fresher eligibility: 0 years minimum is a positive statement; unknown stays unknown. */
export function fresherEligibleOf(item: FeedOpportunity): boolean | null {
    const min = asNumber(item.experienceMin);
    if (min === 0) return true;
    if (min !== null && min > 0) return false;
    const level = asText(item.experienceLevel).toUpperCase();
    if (level === 'ENTRY_LEVEL' || level === 'INTERN') return true;
    if (level) return false;
    return null;
}

/**
 * Application status derived from KNOWN deadlines only (expiry, application /
 * registration deadlines, drive expiry). FresherFlow does not re-check the
 * employer's page, so this can never promise the external page is still live —
 * it only says no known deadline has passed (OPEN) or one has (CLOSED).
 */
export function applicationStatusOf(item: FeedOpportunity, now = Date.now()): 'OPEN' | 'CLOSED' {
    const drive = asRecord(item.driveDetails);
    const fields = [item.expiresAt, item.applicationDeadline, item.registrationDeadline, item.endsAt, drive?.expiryDate];
    for (const field of fields) {
        const parsed = Date.parse(asText(field));
        if (Number.isFinite(parsed) && parsed <= now) return 'CLOSED';
    }
    return 'OPEN';
}

/** Employer-page re-check timestamp when a feed source provides one; currently none do. */
export function lastCheckedAtOf(item: FeedOpportunity): string | null {
    for (const field of ['lastCheckedAt', 'checkedAt', 'applicationCheckedAt', 'employerPageCheckedAt']) {
        const value = asNullableText(item[field]);
        if (value) return value;
    }
    return null;
}

const QUERY_STOPWORDS = new Set([
    'latest', 'new', 'job', 'jobs', 'opening', 'openings', 'role', 'roles', 'work',
    'opportunity', 'opportunities', 'fresher', 'freshers', 'hiring', 'for', 'in', 'the',
    'a', 'an', 'and', 'or', 'near', 'me', 'please', 'find', 'show', 'get', 'any',
    'current', 'recent', 'available', 'position', 'positions', 'vacancy', 'vacancies',
]);

const SOFTWARE_TERMS = ['software', 'developer', 'engineer', 'engineering', 'programmer', 'programming', 'sde', 'backend', 'frontend', 'fullstack', 'web', 'mobile'];
const DATA_TERMS = ['data', 'analyst', 'analytics', 'scientist', 'machine', 'learning', 'ml', 'ai'];
const QA_TERMS = ['qa', 'test', 'testing', 'tester', 'quality', 'automation', 'sdet'];
const CLOUD_TERMS = ['cloud', 'devops', 'aws', 'azure', 'gcp', 'kubernetes', 'docker', 'sre', 'platform', 'infrastructure'];
const SECURITY_TERMS = ['security', 'cyber', 'cybersecurity', 'infosec', 'soc', 'vulnerability'];
const SUPPORT_TERMS = ['support', 'helpdesk', 'service', 'technical'];
const IT_BROAD_TERMS = [...SOFTWARE_TERMS, ...DATA_TERMS, ...QA_TERMS, ...CLOUD_TERMS, ...SECURITY_TERMS, ...SUPPORT_TERMS];

const SYNONYM_GROUPS: Record<string, readonly string[]> = {
    software: SOFTWARE_TERMS, developer: SOFTWARE_TERMS, engineer: SOFTWARE_TERMS,
    engineering: SOFTWARE_TERMS, programmer: SOFTWARE_TERMS, programming: SOFTWARE_TERMS,
    sde: SOFTWARE_TERMS, backend: SOFTWARE_TERMS, frontend: SOFTWARE_TERMS,
    fullstack: SOFTWARE_TERMS, full: SOFTWARE_TERMS,
    data: DATA_TERMS, analyst: DATA_TERMS, analytics: DATA_TERMS, scientist: DATA_TERMS,
    qa: QA_TERMS, test: QA_TERMS, testing: QA_TERMS, tester: QA_TERMS, sdet: QA_TERMS,
    cloud: CLOUD_TERMS, devops: CLOUD_TERMS, kubernetes: CLOUD_TERMS, docker: CLOUD_TERMS,
    security: SECURITY_TERMS, cyber: SECURITY_TERMS, cybersecurity: SECURITY_TERMS, infosec: SECURITY_TERMS,
    support: SUPPORT_TERMS, helpdesk: SUPPORT_TERMS,
    intern: ['intern', 'internship', 'trainee', 'apprenticeship', 'apprentice'],
    internship: ['intern', 'internship', 'trainee', 'apprenticeship', 'apprentice'],
};

/** Substantive search tokens from a natural-language query (stopwords dropped). */
export function queryTokens(q: string | undefined): string[] {
    if (!q) return [];
    return q.toLowerCase().split(/[^a-z0-9+#]+/)
        .filter((token) => token.length > 0 && !QUERY_STOPWORDS.has(token));
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Word-boundary hit (optional plural), so "java" does not match "javascript". */
export function termHit(term: string, fieldText: string): boolean {
    return new RegExp(`(^|[^a-z0-9])${escapeRegExp(term)}s?([^a-z0-9]|$)`).test(fieldText);
}

/**
 * Relevance of one listing to a tokenised query: title hits weigh most, then
 * skills and the literal company name, then job function / category. Synonyms
 * expand each token (software ≈ developer ≈ engineer), and the bare token
 * "it" is the broad technology concept from "latest IT jobs". A score of 0
 * means the listing does not match the query at all.
 */
export function scoreJobQuery(item: FeedOpportunity, tokens: string[]): number {
    const title = asText(item.title).toLowerCase();
    const company = asText(item.company).toLowerCase();
    const skills = asTextList(item.requiredSkills).map((value) => value.toLowerCase());
    const context = `${asText(item.jobFunction)} ${asText(item.category)} ${asText(item.type)}`.toLowerCase();
    let score = 0;
    for (const token of tokens) {
        const terms = token === 'it' ? IT_BROAD_TERMS : (SYNONYM_GROUPS[token] ?? [token]);
        if (terms.some((term) => termHit(term, title))) score += 3;
        if (skills.some((skill) => terms.some((term) => termHit(term, skill)))) score += 2;
        if (termHit(token, company)) score += 2;
        if (terms.some((term) => termHit(term, context))) score += 1;
    }
    return score;
}

/** Earliest deadline first, undated closers last: a listing without an expiry cannot be "soonest". */
export function closingSoonFirst(a: FeedOpportunity, b: FeedOpportunity): number {
    const deadline = (item: FeedOpportunity): number => {
        const parsed = Date.parse(asText(item.expiresAt));
        return Number.isFinite(parsed) ? parsed : Number.POSITIVE_INFINITY;
    };
    return deadline(a) - deadline(b);
}

/** Relevance comparator for a tokenised query: score descending, newest breaking ties. */
export function relevanceFirst(tokens: string[]): (a: FeedOpportunity, b: FeedOpportunity) => number {
    return (a, b) => scoreJobQuery(b, tokens) - scoreJobQuery(a, tokens) || newestFirst(a, b);
}

/**
 * The `get_jobs` order for one query. An explicit sort wins; a text query
 * with no explicit sort is a relevance question ("latest IT jobs" = best
 * matches first); otherwise newest first. The catalog carries no ordering
 * guarantee, so sorting in `getJobs` is what makes the pagination contract
 * true: page 2 must be older than page 1.
 */
export function comparatorForJobsQuery(query: JobsQuery, tokens: string[]): (a: FeedOpportunity, b: FeedOpportunity) => number {
    return query.sort === 'closing-soon'
        ? closingSoonFirst
        : query.sort === undefined && tokens.length > 0
            ? relevanceFirst(tokens)
            : newestFirst;
}
/** Walk-in venue fields from a feed row's driveDetails, or nulls when it carries none. */
export function walkinFieldsOf(item: FeedOpportunity) {
    const drive = asRecord(item.driveDetails);
    if (!drive) {
        return {
            city: null, clusterName: null, pincode: null, landmark: null,
            latitude: null, longitude: null, nextDriveAt: null, dates: [] as string[],
            coordSource: null as 'exact' | 'cluster' | 'none' | null,
        };
    }
    const clusterName = asNullableText(drive.clusterName) ?? asNullableText(drive.techCluster);
    const latitude = asNumber(drive.latitude);
    const longitude = asNumber(drive.longitude);
    return {
        city: asNullableText(drive.city),
        clusterName,
        pincode: asNullableText(drive.pincode),
        landmark: asNullableText(drive.landmark),
        latitude,
        longitude,
        nextDriveAt: asNullableText(item.nextDriveAt),
        dates: asTextList(drive.dates),
        coordSource: (latitude !== null && longitude !== null ? 'exact' : clusterName ? 'cluster' : 'none') as 'exact' | 'cluster' | 'none',
    };
}

/** One catalog row as the listing tools return it. */
export function toJobSummary(item: FeedOpportunity, siteUrl: string, now = Date.now()): JobSummary {
    const slug = asNullableText(item.slug);
    const kind = asText(item.type).toLowerCase();
    const walkInFields = walkinFieldsOf(item);
    const isWalkIn = categoriesOf(item).walkIn;
    return {
        id: asText(item.id), slug, title: asText(item.title), company: asText(item.company),
        locations: asTextList(item.locations), employmentTypes: asTextList(item.employmentTypes),
        workMode: asNullableText(item.workMode), category: asText(item.category) || asText(item.type),
        recruitmentMethod: asText(item.recruitmentMethod) || (kind.includes('walk') ? 'WALK_IN' : 'REGULAR'),
        salaryRange: asNullableText(item.salaryRange),
        salaryPeriod: asNullableText(item.salaryPeriod), experienceMin: asNumber(item.experienceMin),
        experienceMax: asNumber(item.experienceMax),        postedAt: asNullableText(item.postedAt),
        expiresAt: asNullableText(item.expiresAt),
        // The apply link is the point of a job search. Returning it in the list
        // means "find me jobs and where to apply" is one call, not one per job.
        applyLink: asNullableText(item.applyLink),
        companyLogoUrl: asNullableText(item.companyLogoUrl),
        requiredSkills: asTextList(item.requiredSkills),
        allowedDegrees: asTextList(item.allowedDegrees),
        allowedPassoutYears: asYearList(item.allowedPassoutYears),
        updatedAt: asNullableText(item.updatedAt), publishedAt: asNullableText(item.publishedAt),
        jobFunction: asNullableText(item.jobFunction),
        applicationStatus: applicationStatusOf(item, now),
        fresherEligible: fresherEligibleOf(item), roleFamily: deriveRoleFamily(item),
        lastCheckedAt: lastCheckedAtOf(item),
        ...walkInFields,
        url: slug ? (isWalkIn ? `${siteUrl}/drives/walk-in/${encodeURIComponent(slug)}` : `${siteUrl}/jobs/${encodeURIComponent(slug)}`) : null,
    };
}

export function isLiveOpportunity(item: FeedOpportunity, now: number): boolean {
    if (item.status !== 'PUBLISHED') return false;
    for (const field of ['expiresAt', 'registrationDeadline', 'applicationDeadline', 'endsAt']) {
        const value = asText(item[field]);
        if (!value) continue;
        const deadline = Date.parse(value);
        if (!Number.isFinite(deadline) || deadline <= now) return false;
    }
    return true;
}

/**
 * Pure filter predicate for one catalog row against a get_jobs query.
 * Every set dimension must pass (AND); unset dimensions pass. Does not
 * check liveness (status/expiry): callers filter live listings first.
 * now is explicit so postedWithinDays / closesWithinDays share the
 * caller's snapshot instant and stay testable.
 */
const CITY_ALIASES: Record<string, string> = {
    bangalore: 'bengaluru',
    gurgaon: 'gurugram',
    secunderabad: 'hyderabad',
};

export function matchesJobFilters(item: FeedOpportunity, query: JobsQuery, now = Date.now()): boolean {
    const city = query.city?.toLowerCase();
    const area = query.area?.toLowerCase();
    const cityVariants = city ? Array.from(new Set([city, CITY_ALIASES[city.trim()] ?? city])) : [];
    const drive = asRecord(item.driveDetails);
    const driveCityTexts = [drive?.city, drive?.clusterName, drive?.venueAddress].map((value) => asText(value).toLowerCase());
    const areaTexts = [drive?.clusterName, drive?.venueAddress, drive?.landmark].map((value) => asText(value).toLowerCase());
    const company = query.company?.toLowerCase();
    const degree = query.degree?.toUpperCase();
    const skill = query.skill?.toLowerCase();
    const workMode = query.workMode?.toUpperCase();
    const category = query.category?.toLowerCase();
    const employmentType = query.employmentType?.toUpperCase();
    const recruitmentMethod = query.recruitmentMethod?.toUpperCase();
    const tokens = queryTokens(query.q);
    const postedAfter = query.postedWithinDays ? now - query.postedWithinDays * 86_400_000 : null;
    const closesBefore = query.closesWithinDays ? now + query.closesWithinDays * 86_400_000 : null;

    const dims = categoriesOf(item);
    const employer = asText(item.company);
    const locations = asTextList(item.locations);
    const types = asTextList(item.employmentTypes);
    const method = asText(item.recruitmentMethod).toLowerCase();
    const kind = asText(item.type).toLowerCase();
    // Government is a sector, not a category: a government submission is
    // stored as EMPLOYMENT with sector GOVERNMENT (and usually a
    // governmentJobDetails block). Matching the category string meant this
    // filter could never return a single listing.
    const isGovernment = asText(item.sector).toUpperCase() === 'GOVERNMENT'
        || (item.governmentJobDetails !== null && item.governmentJobDetails !== undefined);
    const degrees = asTextList(item.allowedDegrees).map((value) => value.toUpperCase());
    const passoutYears = asYearList(item.allowedPassoutYears);
    const skills = asTextList(item.requiredSkills);
    const experienceMin = asNumber(item.experienceMin);
    const posted = Date.parse(asText(item.postedAt));
    const closes = Date.parse(asText(item.expiresAt));
    return (tokens.length === 0 || scoreJobQuery(item, tokens) > 0)
        && (!city || locations.some((value) => cityVariants.some((variant) => value.toLowerCase().includes(variant)))
            || driveCityTexts.some((value) => cityVariants.some((variant) => value.includes(variant))))
        && (!area || areaTexts.some((value) => value.includes(area)))
        && (!query.pincode || asText(drive?.pincode) === query.pincode)
        // Substring, as this tool documents: "Infosys" should find
        // "Infosys Limited", and "infosys bpo" should find "Infosys".
        && (!company || employer.toLowerCase().includes(company))
        && (!query.type || (query.type === 'internship' ? kind.includes('intern') || types.some((value) => value.toLowerCase().includes('intern'))
            : query.type === 'walk-in' ? method.includes('walk') || kind.includes('walk') : isGovernment))
        // A listing with no degree buckets is open to every level; one that
        // names buckets must name the requested one.
        && (!degree || degrees.length === 0 || degrees.includes(degree))
        // Like degree buckets, an empty pass-out year list means the
        // listing does not restrict eligibility by graduation year.
        && (query.passoutYear === undefined || passoutYears.length === 0 || passoutYears.includes(query.passoutYear))
        && (!skill || skills.some((value) => value.toLowerCase().includes(skill)))
        && (!workMode || asText(item.workMode).toUpperCase() === workMode)
        && (!category || matchesCategory(dims, category))
        && (!employmentType || dims.types.includes(employmentType))
        && (!recruitmentMethod || dims.method === recruitmentMethod)
        && (postedAfter === null || (Number.isFinite(posted) && posted >= postedAfter))
        && (closesBefore === null || (Number.isFinite(closes) && closes > now && closes <= closesBefore))
        && (!query.roleFamily || (query.roleFamily === 'other' ? deriveRoleFamily(item) === null : deriveRoleFamily(item) === query.roleFamily))
        && (!query.fresherOnly || fresherEligibleOf(item) === true)
        && (query.maxExperienceYears === undefined || experienceMin === null || experienceMin <= query.maxExperienceYears);
}

export async function getJobs(query: JobsQuery = {}, baseUrl?: string, siteUrl = ''): Promise<JobsResponse> {
    const now = Date.now();
    const all = (await loadIndex(baseUrl)).opportunities.filter((item) => isLiveOpportunity(item, now));
    const tokens = queryTokens(query.q);

    const filtered = all.filter((item) => matchesJobFilters(item, query, now))
        .sort(comparatorForJobsQuery(query, tokens));

    const page = query.page ?? 1; const limit = query.limit ?? 20;
    const jobs = filtered.slice((page - 1) * limit, page * limit).map((item) => toJobSummary(item, siteUrl, now));
    const hasMore = page * limit < filtered.length;
    return { jobs, total: filtered.length, page, limit, hasMore, nextPage: hasMore ? page + 1 : null };
}

export type PublicJobDetail = {
    id: string; slug: string | null; title: string; company: string; companyWebsite: string | null;
    companyLogoUrl: string | null;
    description: string; descriptionTruncated: boolean; category: string; sector: string | null;
    employmentTypes: string[]; recruitmentMethod: string | null;
    driveDetails: Record<string, unknown> | null; governmentJobDetails: Record<string, unknown> | null;
    locations: string[]; workMode: string | null;
    experienceMin: number | null; experienceMax: number | null; salaryRange: string | null;
    salaryPeriod: string | null; salaryMin: number | null; salaryMax: number | null; stipend: string | null;
    allowedDegrees: string[]; allowedCourses: string[]; allowedSpecializations: string[];
    allowedPassoutYears: number[]; requiredSkills: string[]; applicationDeadline: string | null;
    registrationDeadline: string | null; postedAt: string | null; expiresAt: string | null;
    applyLink: string | null;
    updatedAt: string | null; publishedAt: string | null; jobFunction: string | null;
    applicationStatus: 'OPEN' | 'CLOSED'; fresherEligible: boolean | null;
    roleFamily: string | null; lastCheckedAt: string | null;
    url: string | null; similarJobs: SimilarJob[];
};

/** Up to five live neighbours: same company first, then same role family and shared skills. */
export function similarJobsFor(detail: FeedOpportunity, snapshot: FeedSnapshot, siteUrl: string, now: number): SimilarJob[] {
    const id = asText(detail.id);
    const company = asText(detail.company).toLowerCase();
    const family = deriveRoleFamily(detail);
    const skills = new Set(asTextList(detail.requiredSkills).map((value) => value.toLowerCase()));
    return snapshot.opportunities
        .filter((item) => isLiveOpportunity(item, now) && asText(item.id) !== id)
        .map((item) => {
            let score = 0;
            if (company && asText(item.company).toLowerCase() === company) score += 3;
            if (family && deriveRoleFamily(item) === family) score += 2;
            const shared = asTextList(item.requiredSkills).filter((value) => skills.has(value.toLowerCase())).length;
            score += Math.min(shared, 3);
            return { item, score };
        })
        .filter(({ score }) => score > 0)
        .sort((a, b) => b.score - a.score || newestFirst(a.item, b.item))
        .slice(0, 5)
        .map(({ item }) => {
            const slug = asNullableText(item.slug);
            return {
                id: asText(item.id), slug, title: asText(item.title), company: asText(item.company),
                url: slug ? `${siteUrl}/jobs/${encodeURIComponent(slug)}` : null,
                postedAt: asNullableText(item.postedAt), roleFamily: deriveRoleFamily(item),
            };
        });
}
/** Look up a live listing by its public id or slug, then read its detail file. */
export async function getJob(identifier: string, baseUrl?: string, siteUrl = ''): Promise<PublicJobDetail | null> {
    const base = resolveCatalogBase(baseUrl);
    const snapshot = await loadIndex(baseUrl);
    const now = Date.now();
    const match = snapshot.opportunities.find((item) => isLiveOpportunity(item, now)
        && (item.id === identifier || item.slug === identifier));
    if (!match) return null;
    const id = asText(match.id);
    if (!id || id.length > 128) throw new Error('The public catalog contains an invalid listing id.');

    const detail = await fetchCatalogJson(`/jobs/${encodeURIComponent(id)}.json`, base, {
        maxBytes: MAX_JOB_BYTES,
        timeoutMs: 6_000,
        optional: true,
    }) as FeedOpportunity | null;
    if (!detail || typeof detail !== 'object' || detail.id !== id || !isLiveOpportunity(detail, Date.now())) return null;

    const description = asText(detail.description);
    const descriptionLimit = 20_000;
    const slug = asNullableText(detail.slug) ?? asNullableText(match.slug);
    return {
        id, slug, title: asText(detail.title), company: asText(detail.company),
        companyWebsite: asNullableText(detail.companyWebsite),
        companyLogoUrl: asNullableText(detail.companyLogoUrl),
        description: description.slice(0, descriptionLimit), descriptionTruncated: description.length > descriptionLimit,
        category: asText(detail.category) || asText(detail.type), sector: asNullableText(detail.sector),
        employmentTypes: asTextList(detail.employmentTypes),
        recruitmentMethod: asNullableText(detail.recruitmentMethod),
        // Walk-in venue/dates and government vacancy details are the whole
        // reason someone opens these listings; the catalog carries them, so
        // the tool must return them instead of a title and a link.
        driveDetails: asRecord(detail.driveDetails),
        governmentJobDetails: asRecord(detail.governmentJobDetails),
        locations: asTextList(detail.locations),
        workMode: asNullableText(detail.workMode), experienceMin: asNumber(detail.experienceMin),
        experienceMax: asNumber(detail.experienceMax), salaryRange: asNullableText(detail.salaryRange),
        salaryPeriod: asNullableText(detail.salaryPeriod), salaryMin: asNumber(detail.salaryMin),
        salaryMax: asNumber(detail.salaryMax), stipend: asNullableText(detail.stipend),
        allowedDegrees: asTextList(detail.allowedDegrees), allowedCourses: asTextList(detail.allowedCourses),
        allowedSpecializations: asTextList(detail.allowedSpecializations),
        allowedPassoutYears: asYearList(detail.allowedPassoutYears),
        requiredSkills: asTextList(detail.requiredSkills), applicationDeadline: asNullableText(detail.applicationDeadline),
        registrationDeadline: asNullableText(detail.registrationDeadline), postedAt: asNullableText(detail.postedAt),
        expiresAt: asNullableText(detail.expiresAt), applyLink: asNullableText(detail.applyLink),
        updatedAt: asNullableText(detail.updatedAt), publishedAt: asNullableText(detail.publishedAt),
        jobFunction: asNullableText(detail.jobFunction),
        applicationStatus: applicationStatusOf(detail), fresherEligible: fresherEligibleOf(detail),
        roleFamily: deriveRoleFamily(detail), lastCheckedAt: lastCheckedAtOf(detail),
        similarJobs: similarJobsFor(detail, snapshot, siteUrl, Date.now()),
        url: slug ? `${siteUrl}/jobs/${encodeURIComponent(slug)}` : null,
    };
}
