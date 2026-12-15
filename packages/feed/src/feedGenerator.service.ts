import { prisma } from '@fresherflow/database';
import { Prisma, ProfileVisibility, type Opportunity } from '@prisma/client';
import { OpportunityStatus, RecruitmentMethod, Sector, EmploymentType } from '@fresherflow/types';
import { logger, getCompanySlug as deriveCompanySlug, normalizeCompanyName } from '@fresherflow/utils';
import { StorageService } from './storage.service';
import { getPublicSiteUrl } from './runtimeConfig';
import { assertSitemapBaseUrl } from './sitemapBase';
import { CompanyDirectoryService, type CompanyDirectoryEntry } from './companyDirectory.service';

/**
 * Row shape produced by `getFeedSelectFields()` — keep this list in sync
 * with that select. Every DB-backed feed generator queries with that select,
 * so its rows are assignable to this type without a cast.
 */
export type FeedOpportunityRow = Pick<
    Opportunity,
    | 'id' | 'slug' | 'category' | 'recruitmentMethod' | 'sector' | 'status'
    | 'title' | 'company' | 'companyWebsite' | 'companyLogoUrl' | 'description'
    | 'jobFunction' | 'employmentTypes' | 'tags'
    | 'allowedDegrees' | 'allowedCourses' | 'allowedSpecializations'
    | 'allowedPassoutYears' | 'requiredSkills' | 'experienceMin' | 'experienceMax'
    | 'locations' | 'workMode'
    | 'salaryMin' | 'salaryMax' | 'salaryRange' | 'salaryPeriod' | 'stipend' | 'incentives'
    | 'applyLink' | 'sourceLink' | 'applicationDetails'
    | 'postedAt' | 'publishedAt' | 'expiresAt' | 'expiredAt'
    | 'registrationDeadline' | 'applicationDeadline' | 'updatedAt' | 'nextDriveAt' | 'driveCity' | 'endsAt'
>;

/**
 * Input accepted by `mapFeedOpportunities`. Its callers supply three shapes:
 *  - full `FeedOpportunityRow` payloads from the generators below,
 *  - full scalar `Opportunity` rows (the worker's `uploadSingleJob` path),
 *  - partial literals (tests, single-job uploads).
 * So the selected fields are optional here, and the enum-typed fields are
 * widened to `string`: Prisma enum members are assignable to `string`, and
 * legacy callers pass plain strings (e.g. `category: 'WALKIN'`) which the
 * mapper forwards opaquely. The trailing extras are fields the mapper reads
 * when present even though the feed select does not fetch them, so they are
 * `undefined` on DB-generated rows.
 */
export type FeedOpportunityInput = Omit<
    Partial<FeedOpportunityRow>,
    'category' | 'recruitmentMethod' | 'sector' | 'status' | 'workMode' | 'salaryPeriod' | 'employmentTypes' | 'allowedDegrees'
> & {
    category?: string;
    recruitmentMethod?: string | null;
    sector?: string;
    status?: string;
    workMode?: string | null;
    salaryPeriod?: string;
    employmentTypes?: readonly string[];
    allowedDegrees?: readonly string[];
    driveDetails?: unknown;
    governmentJobDetails?: unknown;
    events?: unknown;
    user?: { role?: string } | null;
    rawIngestions?: Array<{ reasonFlags?: string[]; createdBy?: unknown } & Record<string, unknown>>;
    trendingScore?: number;
    sharesCount?: number;
    savesCount?: number;
    clicksCount?: number;
    commentsCount?: number;
    notesHighlights?: string | null;
    selectionProcess?: string | null;
    companyStage?: string | null;
    companySize?: string | null;
    companyIndustry?: readonly string[] | null;
    companyTopics?: readonly string[] | null;
    userUsername?: string;
    passoutYearMin?: number | null;
    passoutYearMax?: number | null;
};

/**
 * Public allowlist for DriveDetails on the bulk CDN feeds: venue logistics
 * only. contactPerson/contactPhone are personal data and requiredDocuments
 * is not needed by card/map consumers, so all three are stripped here even
 * though the relation is selected whole. The pincode field is read off the
 * row at runtime rather than from the Prisma type, so this stays correct
 * whether or not the column exists yet.
 */
const FEED_DRIVE_DETAIL_FIELDS = [
    'dates', 'dateRange', 'timeRange', 'reportingTime',
    'venueAddress', 'venueLink', 'city', 'clusterName', 'pincode',
    'latitude', 'longitude', 'landmark',
] as const;

function trimFeedDriveDetails(driveDetails: unknown): Record<string, unknown> | undefined {
    if (driveDetails === undefined || driveDetails === null || typeof driveDetails !== 'object') {
        return undefined;
    }
    const source = driveDetails as Record<string, unknown>;
    const trimmed: Record<string, unknown> = {};
    for (const field of FEED_DRIVE_DETAIL_FIELDS) {
        const value = source[field];
        if (value !== undefined && value !== null) trimmed[field] = value;
    }
    // Returned even when empty: presence is load-bearing. isWalkinRow /
    // hasLiveDrive read the mapped row, so dropping the key would change
    // walk-in membership for a drive whose logistics fields are all unset.
    return trimmed;
}

export class FeedGeneratorService {
    private static readonly companySlugMap = new Map<string, string>();
    /** Company name -> website, so a company missing from companies.json can
     *  still be slugged from its domain word instead of its legal name. */
    private static readonly companyUrlMap = new Map<string, string>();

    public static getCompanySlugMap(): Map<string, string> {
        return this.companySlugMap;
    }

    public static slugify(text: string): string {
        return text
            .toString()
            .toLowerCase()
            .trim()
            .replace(/\s+/g, '-')
            .replace(/[^\w-]+/g, '')
            .replace(/--+/g, '-');
    }

    /**
     * The canonical slug for a company: `/companies/{slug}` must match
     * companies.json, which is what the shard upload and the sitemap write.
     *
     * The fallback used to be a raw `slugify(companyName)`, which turned
     * "LLT India Pvt Ltd" into `llt-india-pvt-ltd`. `deriveCompanySlug` reads
     * the domain word first (`llt.com` -> `llt`) and only strips legal
     * suffixes from the name when there is no usable URL, so a company always
     * lands on its brand word rather than its registration string.
     */
    public static getCompanySlug(companyName: string, url?: string | null): string {
        if (!companyName) return '';
        const key = companyName.toLowerCase().trim();
        const mapped = this.companySlugMap.get(key);
        if (mapped) return mapped;
        const resolvedUrl = url || this.companyUrlMap.get(key) || null;
        return deriveCompanySlug(companyName, resolvedUrl);
    }

    public static async loadCompanySlugMap(): Promise<void> {
        const companiesContent = await StorageService.fetchFromR2('companies.json');
        this.companySlugMap.clear();
        this.companyUrlMap.clear();
        if (companiesContent) {
            try {
                const companiesList = JSON.parse(companiesContent);
                for (const c of companiesList) {
                    if (c && c.name && c.slug) {
                        this.companySlugMap.set(c.name.toLowerCase().trim(), c.slug);
                    }
                    if (c && c.name && c.url) {
                        this.companyUrlMap.set(c.name.toLowerCase().trim(), c.url);
                    }
                }
            } catch (e) {
                logger.error('[FeedGeneratorService] Failed to parse companies.json', e);
            }
        }
    }

    public static async withDbRetry<T>(operation: () => Promise<T>, retries = 3, delay = 2000): Promise<T> {
        try {
            return await operation();
        } catch (error) {
            const errorMsg = error instanceof Error ? error.message : String(error);
            const isConnError = 
                errorMsg.includes("Can't reach database server") ||
                errorMsg.includes("PrismaClientInitializationError") ||
                errorMsg.includes("connection limit") ||
                errorMsg.includes("ETIMEDOUT") ||
                errorMsg.includes("ECONNREFUSED") ||
                errorMsg.includes("NeonDbError") ||
                errorMsg.includes("suspended") ||
                errorMsg.includes("pooler");

            if (isConnError && retries > 0) {
                logger.warn(`[FeedGeneratorService] Database connection issue or cold-start detected. Retrying in ${delay}ms... (${retries} retries left)`, { error: errorMsg });
                await new Promise(resolve => setTimeout(resolve, delay));
                return this.withDbRetry(operation, retries - 1, delay * 2);
            }
            throw error;
        }
    }

    public static getFeedSelectFields() {
        return {
            // Identity
            id: true,
            slug: true,
            category: true,
            recruitmentMethod: true,
            // Needed by every government predicate. Without it the CDN snapshot
            // had no way to tell a govt listing from a private one, so
            // sitemap-govt.xml and the /govt/ URL prefix could not be built.
            sector: true,
            status: true,

            // Display
            title: true,
            company: true,
            companyWebsite: true,
            companyLogoUrl: true,
            // `companyId` used to be selected here but the column does not
            // exist on Opportunity - the company is a plain string, and the
            // relation is `organizationId`. The stale select made Prisma
            // reject the whole query, so every feed route that used this
            // select returned 500.
            description: true,
            jobFunction: true,
            employmentTypes: true,
            tags: true,

            // Eligibility (mobile match scoring)
            allowedDegrees: true,
            allowedCourses: true,
            allowedSpecializations: true,
            allowedPassoutYears: true,
            requiredSkills: true,
            experienceMin: true,
            experienceMax: true,

            // Location
            locations: true,
            workMode: true,

            // Compensation
            salaryMin: true,
            salaryMax: true,
            salaryRange: true,
            salaryPeriod: true,
            stipend: true,
            incentives: true,

            // Application
            applyLink: true,
            sourceLink: true,
            applicationDetails: true,

            // Timestamps
            postedAt: true,
            publishedAt: true,
            expiresAt: true,
            expiredAt: true,
            registrationDeadline: true,
            applicationDeadline: true,
            updatedAt: true,
            // Drive-date mirror + event end, needed by the shared live filter.
            // Without them the CDN snapshot path cannot apply the same rule
            // as the DB generators (see baseLiveWhere / liveDriveWhere).
            nextDriveAt: true,
            driveCity: true,
            endsAt: true,

            // Engagement stats (public)
            // trendingScore/sharesCount/savesCount/clicksCount/commentsCount - often 0/placeholder

            // Relations
            // Selected so walk-in venue logistics reach the public feeds;
            // mapFeedOpportunities trims it to a public allowlist (no contact
            // PII). governmentJobDetails/events stay unselected.
            driveDetails: true,

            // Referrals and Contributors
            // user - often username null; keeping role only for admin contexts
            // rawIngestions - parser metadata, not needed in final JSON
        };
    }

    /**
     * Single live-row predicate. Every live feed (bootstrap, index, govt,
     * walkin, companies, skills, links, stats) must spread this instead of
     * hand-rolling its own date checks, so the CDN snapshot and the
     * FEED_SOURCE=db route cannot disagree about what counts as live.
     *
     * Covers: soft-delete, the sweeper's expiredAt stamp, the main deadline,
     * and the three secondary deadline axes the old date cron used to own.
     * Shape of the returned rows is unchanged — only membership tightens,
     * and every consumer already hides rows past their deadline.
     */
    public static baseLiveWhere(now: Date = new Date()): Prisma.OpportunityWhereInput {
        return {
            status: OpportunityStatus.PUBLISHED,
            deletedAt: null,
            expiredAt: null,
            OR: [
                { expiresAt: null },
                { expiresAt: { gt: now } },
            ],
            AND: [
                { OR: [{ registrationDeadline: null }, { registrationDeadline: { gt: now } }] },
                { OR: [{ applicationDeadline: null }, { applicationDeadline: { gt: now } }] },
                { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
            ],
        };
    }

    /**
     * Drive-date rule. `nextDriveAt` is null both for listings with no
     * DriveDetails and for drives whose last date has passed, so `null` on
     * its own cannot mean "no drive". Only a row without DriveDetails passes
     * on null. Applied to the index and walk-in feeds only — the bootstrap,
     * govt, and metadata feeds keep their current membership.
     */
    public static liveDriveWhere(now: Date = new Date()): Prisma.OpportunityWhereInput {
        return {
            OR: [
                { nextDriveAt: { gte: now } },
                { AND: [{ nextDriveAt: null }, { driveDetails: null }] },
            ],
        };
    }

    public static mapFeedOpportunities(opportunities: FeedOpportunityInput[]) {
        return opportunities.map((opp: FeedOpportunityInput) => {
            let isReferral = false;
            let referredByUsername: string | undefined = undefined;
            const { rawIngestions, user, driveDetails, governmentJobDetails, tags, salaryMin, salaryMax, salaryRange, stipend, incentives, sourceLink, registrationDeadline, applicationDeadline, ...rest } = opp;
            // Keep only essential fields - remove null/empty placeholder data            // Build clean object, explicitly checking for null/undefined values            const cleanObject: Record<string, unknown> = {
                id: rest.id,
                slug: rest.slug,
                category: rest.category,
                recruitmentMethod: rest.recruitmentMethod,
                sector: rest.sector,
                status: rest.status,
                title: rest.title,
                company: rest.company,
                companyWebsite: rest.companyWebsite,
                companyLogoUrl: rest.companyLogoUrl,
                description: rest.description,
                jobFunction: rest.jobFunction,
                employmentTypes: rest.employmentTypes,
                allowedDegrees: rest.allowedDegrees,
                allowedCourses: rest.allowedCourses,
                allowedSpecializations: rest.allowedSpecializations,
                allowedPassoutYears: rest.allowedPassoutYears,
                requiredSkills: rest.requiredSkills,
                experienceMin: rest.experienceMin,
                experienceMax: rest.experienceMax,
                locations: rest.locations,
                workMode: rest.workMode,
                salaryPeriod: rest.salaryPeriod,
                applyLink: rest.applyLink,
            };
            // Fields the lightweight index and the public detail payload advertise.
            // They are destructured above so the full feed can drop placeholders,
            // but dropping them unconditionally left every card without a salary,
            // every walk-in without a venue, and every government listing without
            // its details — while `FEED_INDEX_FIELDS` still listed them.
            if (salaryMin !== undefined && salaryMin !== null) cleanObject.salaryMin = salaryMin;
            if (salaryMax !== undefined && salaryMax !== null) cleanObject.salaryMax = salaryMax;
            if (salaryRange !== undefined && salaryRange !== null && salaryRange !== '') cleanObject.salaryRange = salaryRange;
            if (stipend !== undefined && stipend !== null && stipend !== '') cleanObject.stipend = stipend;
            if (incentives !== undefined && incentives !== null && incentives !== '') cleanObject.incentives = incentives;
            if (sourceLink !== undefined && sourceLink !== null && sourceLink !== '') cleanObject.sourceLink = sourceLink;
            if (tags !== undefined && tags !== null && Array.isArray(tags) && tags.length > 0) cleanObject.tags = tags;
            const trimmedDriveDetails = trimFeedDriveDetails(driveDetails);
            if (trimmedDriveDetails !== undefined) cleanObject.driveDetails = trimmedDriveDetails;
            if (governmentJobDetails !== undefined && governmentJobDetails !== null) cleanObject.governmentJobDetails = governmentJobDetails;
            if (registrationDeadline !== undefined && registrationDeadline !== null) cleanObject.registrationDeadline = registrationDeadline;
            if (applicationDeadline !== undefined && applicationDeadline !== null) cleanObject.applicationDeadline = applicationDeadline;
            if (rest.passoutYearMin !== undefined && rest.passoutYearMin !== null) cleanObject.passoutYearMin = rest.passoutYearMin;
            if (rest.passoutYearMax !== undefined && rest.passoutYearMax !== null) cleanObject.passoutYearMax = rest.passoutYearMax;
            // Conditionally add optional fields only if they have non-null values            if (rest.postedAt !== undefined && rest.postedAt !== null) cleanObject.postedAt = rest.postedAt;
            if (rest.publishedAt !== undefined && rest.publishedAt !== null) cleanObject.publishedAt = rest.publishedAt;
            if (rest.expiresAt !== undefined && rest.expiresAt !== null) cleanObject.expiresAt = rest.expiresAt;
            if (rest.updatedAt !== undefined && rest.updatedAt !== null) cleanObject.updatedAt = rest.updatedAt;
            // Drive mirrors: emitted so the index (and the snapshot
            // predicates that read mapped rows) can apply the drive-date
            // rule and filter by the drive's own city.
            if (rest.nextDriveAt !== undefined && rest.nextDriveAt !== null) cleanObject.nextDriveAt = rest.nextDriveAt;
            if (rest.driveCity !== undefined && rest.driveCity !== null) cleanObject.driveCity = rest.driveCity;
            // applicationDetails - use Prisma.DbNull for null, otherwise include if present            if (rest.applicationDetails !== undefined && rest.applicationDetails !== null) {
                cleanObject.applicationDetails = rest.applicationDetails;
            }
            // Trim user to role only (username often null) - only include if role exists            if (user && user.role) cleanObject.user = { role: user.role };
            // Process referrals from raw ingestions if present            if (rawIngestions && Array.isArray(rawIngestions) && rawIngestions.length > 0) {
                const referralIngestion = rawIngestions.find((ri: { reasonFlags?: string[] }) => ri.reasonFlags?.includes('USER_REFERRAL'));
                if (referralIngestion) {
                    isReferral = true;
                    referredByUsername = (referralIngestion as { createdBy?: { username?: string } }).createdBy?.username || undefined;
                }
            }
            // Build result object with only non-null values            const result: Record<string, unknown> = { ...cleanObject };
            if (isReferral) result.isReferral = isReferral;
            if (referredByUsername) result.referredByUsername = referredByUsername;
            // Only include rawIngestions if there are referral entries            if (!rawIngestions || !Array.isArray(rawIngestions) || rawIngestions.length === 0) {
                return result;
            }
            result.rawIngestions = rawIngestions.map((ri: { createdBy?: unknown }) => ({
                ...ri,
                creator: ri.createdBy
            }));
            return result;
        });
    }

    public static async generateBootstrapFeed() {
        return this.withDbRetry(async () => {
            const opportunities = await prisma.opportunity.findMany({
                where: this.baseLiveWhere(),
                orderBy: { postedAt: 'desc' },
                select: this.getFeedSelectFields(),
            });

            const mappedOpportunities = this.mapFeedOpportunities(opportunities);
            return { opportunities: mappedOpportunities, timestamp: Date.now(), generatedAt: new Date().toISOString(), count: opportunities.length };
        });
    }

    public static async generateGovernmentFeed() {
        return this.withDbRetry(async () => {
            const opportunities = await prisma.opportunity.findMany({
                where: {
                    AND: [
                        this.baseLiveWhere(),
                        {
                            OR: [
                                { sector: Sector.GOVERNMENT },
                                { governmentJobDetails: { isNot: null } }
                            ],
                        },
                    ],
                },
                orderBy: { postedAt: 'desc' },
                select: this.getFeedSelectFields(),
            });

            const mappedOpportunities = this.mapFeedOpportunities(opportunities);
            return { opportunities: mappedOpportunities, timestamp: Date.now(), generatedAt: new Date().toISOString(), count: opportunities.length };
        });
    }

    public static async generateWalkinFeed() {
        return this.withDbRetry(async () => {
            const opportunities = await prisma.opportunity.findMany({
                where: {
                    AND: [
                        this.baseLiveWhere(),
                        {
                            OR: [
                                { recruitmentMethod: RecruitmentMethod.WALK_IN },
                                { driveDetails: { isNot: null } }
                            ],
                        },
                        // Same rule as the feed index: a drive with
                        // DriveDetails must still have a future date. `null`
                        // alone is not enough to pass, because a drive whose
                        // last date has passed also has `nextDriveAt = null` -
                        // that is the case this rule exists to catch. Only a
                        // listing with no DriveDetails at all passes.
                        this.liveDriveWhere(),
                    ]
                },
                orderBy: { postedAt: 'desc' },
                select: this.getFeedSelectFields(),
            });

            const mappedOpportunities = this.mapFeedOpportunities(opportunities);
            return { opportunities: mappedOpportunities, timestamp: Date.now(), generatedAt: new Date().toISOString(), count: opportunities.length };
        });
    }

    public static async generateExpiredFeed() {
        return this.withDbRetry(async () => {
            const opportunities = await prisma.opportunity.findMany({
                where: {
                    status: OpportunityStatus.PUBLISHED,
                    deletedAt: null,
                    expiresAt: { 
                        lte: new Date(),
                        gt: new Date(Date.now() - 45 * 24 * 60 * 60 * 1000)
                    }
                },
                orderBy: { postedAt: 'desc' },
                select: this.getFeedSelectFields(),
            });

            const mappedOpportunities = this.mapFeedOpportunities(opportunities);
            return { opportunities: mappedOpportunities, timestamp: Date.now(), generatedAt: new Date().toISOString(), count: opportunities.length };
        });
    }

    /**
     * Lightweight feed-index fields — card-rendering only (~700 bytes/job).
     * Shared with StaticFeedService so the CDN snapshot and the FEED_SOURCE=db
     * route project identical fields and cannot drift.
     */
    public static readonly FEED_INDEX_FIELDS: readonly string[] = [
        'id', 'slug', 'type', 'recruitmentMethod', 'sector', 'status', 'title', 'company', 'companyWebsite', 'companyLogoUrl',
        'companyStage', 'companySize', 'companyIndustry', 'companyTopics',
        'locations', 'workMode', 'salaryMin', 'salaryMax', 'salaryRange', 'salaryPeriod',
        'stipend', 'incentives', 'employmentTypes', 'jobFunction',
        'requiredSkills', 'tags',
        'allowedDegrees', 'allowedCourses', 'allowedSpecializations',
        'allowedPassoutYears', 'passoutYearMin', 'passoutYearMax',
        'experienceMin', 'experienceMax',
        'postedAt', 'publishedAt', 'expiresAt', 'updatedAt',
        'applyLink', 'sourceLink',
        'driveDetails', 'governmentJobDetails', 'nextDriveAt', 'driveCity',
        'isReferral', 'referredByUsername'
    ];

    public static projectFeedIndex(opportunities: Record<string, unknown>[]): Record<string, unknown>[] {
        return opportunities.map((opp) => {
            const light: Record<string, unknown> = {};
            for (const key of this.FEED_INDEX_FIELDS) {
                // The full listing contract calls this field `category`, while
                // the stable CDN index contract exposes the same enum as
                // `type`. Preserve the CDN shape without requiring MCP and web
                // clients to fetch the larger detail payload.
                const val = key === 'type' ? (opp.type ?? opp.category) : opp[key];
                if (val !== undefined && val !== null) {
                    if (Array.isArray(val) && val.length === 0) continue;
                    light[key] = val;
                }
            }
            return light;
        });
    }

    public static async generateFeedIndex() {
        return this.withDbRetry(async () => {
            const opportunities = await prisma.opportunity.findMany({
                where: {
                    // A drive is only worth listing while it still has a date
                    // to attend. `nextDriveAt` is null both for listings with
                    // no DriveDetails and for drives whose last date has
                    // passed, so `null` on its own cannot mean "no drive" -
                    // that is exactly the row being filtered out here. A row
                    // without DriveDetails is the only safe pass.
                    AND: [
                        this.baseLiveWhere(),
                        this.liveDriveWhere(),
                    ]
                },
                orderBy: { postedAt: 'desc' },
                select: this.getFeedSelectFields(),
            });

            const mapped = this.mapFeedOpportunities(opportunities);
            const indexOpps = this.projectFeedIndex(mapped);
            return { opportunities: indexOpps, timestamp: Date.now(), generatedAt: new Date().toISOString(), count: indexOpps.length };
        });
    }

    /**
     * A single opportunity JSON, matching the CDN's jobs/{id}.json shard.
     * Accepts a uuid or a slug. Published-but-expired rows are included so a
     * recently expired detail page still resolves, exactly like the CDN shard.
     */
    public static async generateOpportunityDetail(idOrSlug: string) {
        return this.withDbRetry(async () => {
            const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrSlug);
            const opportunity = await prisma.opportunity.findFirst({
                where: {
                    ...(isUuid ? { id: idOrSlug } : { slug: idOrSlug }),
                    status: OpportunityStatus.PUBLISHED,
                    deletedAt: null,
                },
                select: this.getFeedSelectFields(),
            });

            if (!opportunity) return null;
            return this.mapFeedOpportunities([opportunity])[0] ?? null;
        });
    }

    /**
     * companies.json — the company directory the web filters read.
     * Derived from live opportunities so db mode needs no CDN artifact.
     * Shape: [{ name, url, logo_url, slug }] (matches CompanyMetadata in web).
     *
     * The slug comes from the company's domain, never from the row's name
     * string, and name variants that resolve to the same domain collapse into
     * one entry. This used to call `getCompanySlug(name)` with no URL, so every
     * full regeneration rewrote the directory with name-derived slugs.
     */
    public static async generateCompaniesMetadata() {
        return this.withDbRetry(async () => {
            const rows = await prisma.opportunity.findMany({
                where: this.baseLiveWhere(),
                select: { company: true, companyWebsite: true, companyLogoUrl: true },
            });

            const previous = await CompanyDirectoryService.load();
            return CompanyDirectoryService.build(rows, previous).entries;
        });
    }

    /**
     * skills.json — distinct skills across live opportunities (admin uses it).
     */
    public static async generateSkillsMetadata() {
        return this.withDbRetry(async () => {
            const rows = await prisma.opportunity.findMany({
                where: this.baseLiveWhere(),
                select: { requiredSkills: true },
            });

            const byKey = new Map<string, string>();
            for (const row of rows) {
                for (const raw of row.requiredSkills ?? []) {
                    const skill = raw?.trim();
                    if (!skill) continue;
                    const key = skill.toLowerCase();
                    if (!byKey.has(key)) byKey.set(key, skill);
                }
            }

            return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b));
        });
    }

    public static async generateCompanyShards() {
        return this.withDbRetry(async () => {
            const opportunities = await prisma.opportunity.findMany({
                where: this.baseLiveWhere(),
                orderBy: { postedAt: 'desc' },
                select: this.getFeedSelectFields(),
            });

            const mappedOpportunities = this.mapFeedOpportunities(opportunities);

            interface MappedFeedOpportunity {
                [key: string]: unknown;
                company?: string | null;
                companyWebsite?: string | null;
                companyLogoUrl?: string | null;
                isReferral: boolean;
                referredByUsername?: string;
            }

            const rows = (mappedOpportunities as MappedFeedOpportunity[]).map((opp) => ({
                company: opp.company,
                companyWebsite: opp.companyWebsite,
                companyLogoUrl: opp.companyLogoUrl,
            }));
            const directory = CompanyDirectoryService.build(rows, await CompanyDirectoryService.load());

            // Group by canonical slug, not by the raw name: one company page per
            // domain, holding every spelling variant's listings.
            const grouped = new Map<string, { entry: CompanyDirectoryEntry | null; jobs: MappedFeedOpportunity[] }>();
            for (const opp of mappedOpportunities as MappedFeedOpportunity[]) {
                if (!opp.company) continue;
                const entry = directory.byName.get(normalizeCompanyName(opp.company)) ?? null;
                const slug = entry?.slug ?? this.getCompanySlug(opp.company, opp.companyWebsite ?? null);
                if (!slug) continue;
                const group: { entry: CompanyDirectoryEntry | null; jobs: MappedFeedOpportunity[] } =
                    grouped.get(slug) ?? { entry, jobs: [] };
                if (!group.entry && entry) group.entry = entry;
                group.jobs.push(opp);
                grouped.set(slug, group);
            }

            const shards: Array<{ slug: string; data: Record<string, unknown> }> = [];
            for (const [slug, group] of grouped.entries()) {
                const company = group.entry?.name ?? (group.jobs[0]?.company as string);
                shards.push({
                    slug,
                    data: {
                        company,
                        slug,
                        opportunities: group.jobs,
                        count: group.jobs.length,
                        timestamp: Date.now()
                    }
                });
            }
            return shards;
        });
    }

    public static async generateCategoryShards() {
        return this.withDbRetry(async () => {
            const categories: Array<{
                id: string;
                where: Prisma.OpportunityWhereInput;
                orderBy?: Prisma.OpportunityOrderByWithRelationInput;
                walkInsOnly?: boolean;
            }> = [
                { id: 'remote', where: { workMode: 'REMOTE' } },
                { id: 'internships', where: { employmentTypes: { has: EmploymentType.INTERNSHIP } } },
                {
                    id: 'walkins',
                    where: { OR: [{ recruitmentMethod: RecruitmentMethod.WALK_IN }, { driveDetails: { isNot: null } }] },
                    walkInsOnly: true,
                },
                { id: 'freshers', where: { experienceMin: { lte: 0 } } },
                { id: '2026', where: { allowedPassoutYears: { has: 2026 } } },
                { id: 'trending', where: {}, orderBy: { trendingScore: 'desc' } },
            ];

            const shards: Array<{ id: string; data: Record<string, unknown> }> = [];
            for (const cat of categories) {
                const opportunities = await prisma.opportunity.findMany({
                    where: {
                        AND: [
                            this.baseLiveWhere(),
                            cat.where,
                            ...(cat.walkInsOnly ? [this.liveDriveWhere()] : []),
                        ],
                    },
                    orderBy: cat.orderBy || { postedAt: 'desc' },
                    take: 100,
                    select: {
                        id: true,
                        slug: true,
                        title: true,
                        company: true,
                        companyLogoUrl: true,
                        locations: true,
                        category: true,
                        postedAt: true,
                        tags: true,
                        trendingScore: true,
                        allowedPassoutYears: true,
                        workMode: true
                    }
                });
                shards.push({ id: cat.id, data: { category: cat.id, opportunities, count: opportunities.length, timestamp: Date.now() } });
            }
            return shards;
        });
    }

    public static async generateSitemap() {
        return this.withDbRetry(async () => {
            const baseUrl = getPublicSiteUrl();
            assertSitemapBaseUrl(baseUrl);
            const staticDate = new Date().toISOString().split('T')[0];

            const sitemaps = [
                'sitemap-jobs.xml',
                'sitemap-walkins.xml',
                'sitemap-govt.xml',
                'sitemap-companies.xml',
                'sitemap-skills.xml',
                'sitemap-roles.xml',
                'sitemap-locations.xml',
                'sitemap-batches.xml',
                'sitemap-profiles.xml',
            ];
            let indexXml = '<?xml version="1.0" encoding="UTF-8"?>\n';
            indexXml += '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
            sitemaps.forEach(s => {
                indexXml += `  <sitemap>\n    <loc>${baseUrl}/${s}</loc>\n    <lastmod>${staticDate}</lastmod>\n  </sitemap>\n`;
            });
            indexXml += '</sitemapindex>';
            return indexXml;
        });
    }

    public static async generateSitemapData() {
        return this.withDbRetry(async () => {
            // One row per company *domain*, not per company name string: the
            // sitemap must list `/companies/{slug}` once even when the listings
            // spell the employer three different ways.
            const companyRows = await prisma.opportunity.findMany({
                where: { status: OpportunityStatus.PUBLISHED, deletedAt: null },
                select: { company: true, companyWebsite: true, companyLogoUrl: true }
            });
            const companyDirectory = CompanyDirectoryService.build(
                companyRows,
                await CompanyDirectoryService.load(),
            );
            const companies = companyDirectory.entries;

            // Paginate rather than `take: 1000`. A hard cap silently dropped every
            // listing older than the newest 1000 from the sitemap, so those pages
            // were never submitted to search engines and drifted out of the index.
            // Sitemaps are capped at 50,000 URLs per file upstream, so batching on
            // the stable (postedAt, id) ordering keeps this correct and resumable.
            const SITEMAP_PAGE_SIZE = 1000;
            const sitemapOpportunities: Array<{
                id: string;
                slug: string | null;
                category: unknown;
                postedAt: Date | null;
                updatedAt: Date;
            }> = [];
            let cursor: { id: string; postedAt: Date | null } | undefined;
            const seenIds = new Set<string>();

            // Hard stop so a bug in the loop cannot spin forever.
            for (let page = 0; page < 50; page++) {
                const batch = await prisma.opportunity.findMany({
                    where: { status: OpportunityStatus.PUBLISHED, deletedAt: null },
                    orderBy: [{ postedAt: 'desc' }, { id: 'desc' }],
                    take: SITEMAP_PAGE_SIZE,
                    ...(cursor ? { cursor: { id: cursor.id }, skip: 1 } : {}),
                    select: {
                        id: true,
                        slug: true,
                        category: true,
                        postedAt: true,
                        updatedAt: true
                    }
                });

                if (batch.length === 0) break;

                for (const row of batch) {
                    if (seenIds.has(row.id)) continue;
                    seenIds.add(row.id);
                    sitemapOpportunities.push(row);
                }

                if (batch.length < SITEMAP_PAGE_SIZE) break;
                cursor = { id: batch[batch.length - 1].id, postedAt: batch[batch.length - 1].postedAt };
            }

            const opportunities = sitemapOpportunities;

            if (this.companySlugMap.size === 0) {
                await this.loadCompanySlugMap();
            }

            return {
                companies: companies.map(c => ({
                    name: c.name,
                    slug: c.slug
                })),
                opportunities: opportunities.map(opp => ({
                    id: opp.id,
                    slug: opp.slug,
                    category: opp.category,
                    postedAt: opp.postedAt,
                    updatedAt: opp.updatedAt
                })),
                timestamp: Date.now()
            };
        });
    }

    public static async generateLinksFeed() {
        return this.withDbRetry(async () => {
            const opportunities = await prisma.opportunity.findMany({
                where: this.baseLiveWhere(),
                orderBy: { postedAt: 'desc' },
                select: {
                    id: true,
                    slug: true,
                    title: true,
                    company: true,
                    category: true,
                    status: true,
                    locations: true,
                    expiresAt: true,
                    companyLogoUrl: true,
                    events: {
                        select: {
                            eventType: true,
                            eventDate: true
                        }
                    }
                }
            });
            return { opportunities, timestamp: Date.now(), count: opportunities.length };
        });
    }

    /**
     * Feed counts manifest. `opportunities` is the live total (consumed by the
     * landing stats); the breakdown powers the sidebar nav badges. Each filter
     * mirrors the matching feed generator so the number equals what that link shows.
     */
    public static readonly GOVT_CATEGORY_LABELS = [
        'UPSC', 'SSC', 'Banking', 'Railways', 'State PSC',
        'Defence', 'Teaching', 'Police', 'Engineering', 'Nursing',
    ] as const;

    public static async generateStats() {
        return this.withDbRetry(async () => {
            const isLive: Prisma.OpportunityWhereInput = this.baseLiveWhere();
            const withFilter = (extra: Prisma.OpportunityWhereInput): Prisma.OpportunityWhereInput => ({
                AND: [isLive, extra],
            });

            const [opportunities, internships, remote, walkins, government, companyRows] = await Promise.all([
                prisma.opportunity.count({ where: isLive }),
                prisma.opportunity.count({ where: withFilter({ employmentTypes: { has: EmploymentType.INTERNSHIP } }) }),
                prisma.opportunity.count({ where: withFilter({ workMode: 'REMOTE' } as Prisma.OpportunityWhereInput) }),
                prisma.opportunity.count({ where: withFilter({ OR: [{ recruitmentMethod: RecruitmentMethod.WALK_IN }, { driveDetails: { isNot: null } }] }) }),
                prisma.opportunity.count({ where: withFilter({ OR: [{ sector: Sector.GOVERNMENT }, { governmentJobDetails: { isNot: null } }] }) }),
                prisma.opportunity.findMany({ where: isLive, distinct: ['company'], select: { company: true } }),
            ]);

            const companies = companyRows.filter((row) => row.company && row.company.trim() !== '').length;

            // Government sub-categories. Labels are identical to the
            // GOVT_CATEGORIES labels the sidebar links use, so the count and the
            // link it decorates can never disagree on naming.
            const govtCategoryCounts = Object.fromEntries(
                await Promise.all(
                    FeedGeneratorService.GOVT_CATEGORY_LABELS.map(async (label) => [
                        label,
                        await prisma.opportunity.count({
                            where: withFilter({ governmentJobDetails: { govtCategory: label } }),
                        }),
                    ] as const)
                )
            );

            return { opportunities, internships, remote, walkins, government, companies, govtCategories: govtCategoryCounts, timestamp: Date.now() };
        });
    }

    /**
     * Enumerate every public profile username for the profile sitemap.
     *
     * Membership mirrors the public profile page: active user, public or
     * unlisted visibility, and a published profile (profilePublishedAt set).
     * Usernames are unique on User, so each row yields exactly one `/u/{username}` URL.
     *
     * Cursor-paginated like `generateSitemapData()`: a hard cap of 50 pages x 1000
     * keeps the loop bounded, and the stable (profilePublishedAt, id) ordering
     * makes it correct and resumable.
     */
    public static async generateProfileSitemapData(): Promise<Array<{
        username: string;
        profilePublishedAt: Date | null;
    }>> {
        return this.withDbRetry(async () => {
            const profiles: Array<{ username: string; profilePublishedAt: Date | null }> = [];
            let cursor: { id: string } | undefined;
            const seenIds = new Set<string>();

            for (let page = 0; page < 50; page++) {
                const batch = await prisma.profile.findMany({
                    where: {
                        visibility: { in: [ProfileVisibility.PUBLIC, ProfileVisibility.UNLISTED] },
                        profilePublishedAt: { not: null },
                        user: {
                            status: 'ACTIVE',
                            username: { not: null },
                        },
                    },
                    select: {
                        id: true,
                        profilePublishedAt: true,
                        user: {
                            select: {
                                username: true,
                            },
                        },
                    },
                    orderBy: [{ profilePublishedAt: 'desc' }, { id: 'desc' }],
                    take: 1000,
                    ...(cursor ? { cursor: { id: cursor.id }, skip: 1 } : {}),
                });

                if (batch.length === 0) break;

                for (const row of batch) {
                    if (seenIds.has(row.id)) continue;
                    seenIds.add(row.id);
                    const username = row.user?.username;
                    if (username) {
                        profiles.push({ username, profilePublishedAt: row.profilePublishedAt });
                    }
                }

                if (batch.length < 1000) break;
                cursor = { id: batch[batch.length - 1].id };
            }

            return profiles;
        });
    }

    public static async generateTakenUsernames(): Promise<string[]> {
        return this.withDbRetry(async () => {
            const users = await prisma.user.findMany({
                where: {
                    username: { not: null }
                },
                select: {
                    username: true
                }
            });
            return users.map(u => u.username).filter((u): u is string => u !== null);
        });
    }

    public static async generateResourcesFeed() {
        return this.withDbRetry(async () => {
            const collections = await prisma.resourceCollection.findMany({
                where: {
                    status: 'APPROVED'
                },
                include: {
                    items: true
                },
                orderBy: {
                    createdAt: 'desc'
                },
                take: 500
            });

            const companyNames = Array.from(
                new Set<string>(
                    collections
                        .map(c => c.company)
                        .filter((c): c is string => typeof c === 'string' && c.trim() !== '')
                )
            );

            const companyMetadata: Record<string, { logoUrl: string | null; website: string | null }> = {};

            if (companyNames.length > 0) {
                const opportunities = await prisma.opportunity.findMany({
                    where: {
                        company: {
                            in: companyNames
                        },
                        status: 'PUBLISHED',
                        deletedAt: null
                    },
                    select: {
                        company: true,
                        companyLogoUrl: true,
                        companyWebsite: true
                    },
                    orderBy: {
                        postedAt: 'desc'
                    }
                });

                for (const name of companyNames) {
                    const match = opportunities.find(
                        o => o.company.toLowerCase() === name.toLowerCase() && o.companyLogoUrl
                    );
                    const fallback = opportunities.find(
                        o => o.company.toLowerCase() === name.toLowerCase()
                    );
                    companyMetadata[name] = {
                        logoUrl: match?.companyLogoUrl || fallback?.companyLogoUrl || null,
                        website: match?.companyWebsite || fallback?.companyWebsite || null
                    };
                }
            }

            return {
                metadata: {
                    version: '1.0',
                    updatedAt: Date.now()
                },
                resources: collections,
                companyMetadata
            };
        });
    }
}
