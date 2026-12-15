import crypto from 'crypto';
import prisma from '../../database/prisma';
import { AppError } from '../../../middleware/errorHandler';
import { deriveWalkInVenue, parseDateRangeToDates, parseTimeRangeStart, slugify, env } from '@fresherflow/utils';
import { logger } from '@fresherflow/utils';
import { extractDegreesFromQualifications } from '@fresherflow/constants';
import { buildDriveDiscoveryColumns } from '../../../application/opportunity/listingPayload';
import {
    EducationLevel as DbEducationLevel,
    type OpportunityCategory,
    type RecruitmentMethod,
    EmploymentType,
    SalaryPeriod,
    WorkMode,
} from '@fresherflow/database';
import type { Prisma } from '@prisma/client';

// ========================================
// Submission (P0.5)
// ========================================

const VALID_EMPLOYMENT_TYPES = new Set<string>(Object.values(EmploymentType));

/**
 * Normalise user-supplied employment types into `EmploymentType[]`.
 *
 * Accepts the legacy comma-separated free-text form ("Full Time, Internship")
 * as well as an already-parsed array, and silently drops values that are not
 * real enum members. A community submission should not fail wholesale because
 * one of its tags was misspelled.
 */
export function normaliseEmploymentTypes(input: string | string[] | null | undefined): EmploymentType[] {
    const raw = Array.isArray(input) ? input : (input ?? '').split(/[,/|]/);
    const seen = new Set<EmploymentType>();
    for (const piece of raw) {
        // "Full Time" / "full-time" / "FULL_TIME" all normalise to FULL_TIME.
        const normalised = piece.trim().toUpperCase().replace(/[\s-]+/g, '_');
        if (!normalised) continue;
        if (VALID_EMPLOYMENT_TYPES.has(normalised)) {
            seen.add(normalised as EmploymentType);
        } else {
            logger.warn('[community] Dropped unrecognised employmentType', { value: normalised });
        }
    }
    return [...seen];
}

/** Shape accepted by submitJob for applicationDetails (mirrors ApplicationDetails in @fresherflow/types). */
type ApplicationDetailsInput = {
    method?: 'DIRECT' | 'FORM' | 'ASSESSMENT';
    platform?: string;
    estimatedMinutes?: number;
    requiredItems?: string[];
};

const TRACKING_PARAMS = [
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_term',
    'utm_content',
    'gclid',
    'fbclid',
    'ref',
];

function normalizeUrl(raw: string): string {
    let url: URL;
    try {
        url = new URL(raw.trim());
    } catch {
        throw new AppError('A valid URL is required', 400);
    }

    const isLocalDev =
        env.NODE_ENV !== 'production' &&
        (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalDev)) {
        throw new AppError('Only https links are supported', 400);
    }

    url.hash = '';
    for (const param of TRACKING_PARAMS) url.searchParams.delete(param);

    let normalized = url.toString();
    if (normalized.endsWith('/')) normalized = normalized.slice(0, -1);
    return normalized;
}

function urlVariants(url: string): string[] {
    return [...new Set([url, `${url}/`])];
}

/**
 * Map free-text eligibility onto EducationLevel.
 *
 * Reuses the shared qualification patterns from `@fresherflow/constants` so a
 * community or MCP submission cannot drift from the taxonomy the admin form and
 * the feed filters already use. Unknown wording yields no degrees rather than a
 * guessed one.
 */
function degreesFromEligibilityText(text: string | null): DbEducationLevel[] {
    if (!text) return [];
    // The shared extractor stops at the first match within a value (most specific
    // wins), which is correct for a single qualification field and wrong for one
    // sentence naming several levels — "B.E/B.Tech and MCA" would report PG alone
    // and lose the degree. Split on the separators postings actually use, then
    // union, so every level the source names is kept. Bounded before matching.
    const segments = text
        .slice(0, 2000)
        .split(/[,;|/\n]|\band\b|\bor\b/i)
        .map((segment) => segment.trim())
        .filter(Boolean)
        .slice(0, 20);

    const degrees = new Set<DbEducationLevel>();
    for (const segment of segments) {
        for (const degree of extractDegreesFromQualifications([{ qualification: segment }])) {
            degrees.add(degree as unknown as DbEducationLevel);
        }
    }
    return [...degrees];
}

/**
 * Batches a posting names as eligible, e.g. "2024-2026 passouts" -> [2024, 2025, 2026].
 *
 * Bounded before matching (the column's own cap), and a range is only expanded when it
 * is plausible, so a stray multi-decade span cannot mint an eligibility list. Years
 * outside the accepted window are dropped.
 */
function passoutYearsFromEligibilityText(text: string | null): number[] {
    if (!text) return [];
    const bounded = text.slice(0, 2000);
    const years = new Set<number>();
    for (const match of bounded.matchAll(/\b(19\d{2}|20\d{2})\s*(?:-|–|to)\s*(19\d{2}|20\d{2})\b/gi)) {
        const start = Number(match[1]);
        const end = Number(match[2]);
        if (end >= start && end - start <= 12) {
            for (let year = start; year <= end; year++) years.add(year);
        }
    }
    for (const match of bounded.matchAll(/\b(19\d{2}|20\d{2})\b/g)) {
        years.add(Number(match[1]));
    }
    return [...years].filter((year) => year >= 1990 && year <= 2100).slice(0, 15);
}

export interface SubmitJobInput {
    userId?: string | null;
    sourceUrl: string;
    applyUrl?: string | null;
    title: string;
    company?: string | null;
    description?: string | null;
    companyWebsite?: string | null;
    companyLogoUrl?: string | null;
    category?: string;
    locations?: string[];
    workMode?: WorkMode | null;
    salaryRange?: string | null;
    salaryMin?: number | null;
    salaryMax?: number | null;
    salaryPeriod?: SalaryPeriod;
    stipend?: string | null;
    employmentTypes?: string | string[] | null;
    experienceMin?: number | null;
    experienceMax?: number | null;
    requiredSkills?: string[];
    tags?: string[];
    allowedDegrees?: string[];
    allowedCourses?: string[];
    allowedSpecializations?: string[];
    allowedPassoutYears?: number[];
    jobFunction?: string | null;
    incentives?: string | null;
    selectionProcess?: string | null;
    notesHighlights?: string | null;
    expiresAt?: string | null;
    applicationDetails?: ApplicationDetailsInput | null;
    dates?: string[];
    dateRange?: string | null;
    timeRange?: string | null;
    venueCity?: string | null;
    venueArea?: string | null;
    pincode?: string | null;
    landmark?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    venueAddress?: string | null;
    venueLink?: string | null;
    reportingTime?: string | null;
    contact?: string | null;
    submitterName?: string | null;
    submittedVia?: string | null;
    /** Sector for government-style postings (e.g. 'GOVERNMENT'). Unset otherwise. */
    sector?: string | null;
    /** Free-text eligibility as the source states it ("B.E/B.Tech, 2024-2026 passouts").
     *  Parsed into allowedDegrees/allowedPassoutYears when those are not given, and
     *  kept verbatim on the submission so a moderator reads what the source said. */
    eligibility?: string | null;
    /** When false, the opportunity is created as DRAFT and the submission as
     *  PENDING_REVIEW (anonymous MCP / guest submissions). Default true. */
    published?: boolean;
}

let cachedCommunityUserId: string | null = null;

/** Resolve attribution for guest + member submits without a schema migration. */
export async function resolveSubmitAttributionUserId(userId?: string | null): Promise<string> {
    if (userId) {
        const existing = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
        if (existing) return existing.id;
    }
    if (cachedCommunityUserId) return cachedCommunityUserId;
    const bot = await prisma.user.findFirst({
        where: { OR: [{ email: 'community@fresherflow.app' }, { username: 'fresherflow_community' }] },
        select: { id: true },
    });
    if (bot) {
        cachedCommunityUserId = bot.id;
        return bot.id;
    }
    // Anonymous submissions belong to the Community identity, never to a
    // real admin account: showing "admin" as the submitter is wrong and
    // misleading. Admin is the last resort (creation failure), not the default.
    try {
        const created = await prisma.user.create({
            data: {
                email: 'community@fresherflow.app',
                username: 'fresherflow_community',
                fullName: 'FresherFlow Community',
                role: 'USER',
            },
            select: { id: true },
        });
        cachedCommunityUserId = created.id;
        return created.id;
    } catch {
        const admin = await prisma.user.findFirst({ where: { role: 'ADMIN' }, select: { id: true } });
        if (admin) {
            cachedCommunityUserId = admin.id;
            return admin.id;
        }
        const created = await prisma.user.create({
            data: {
                email: 'community@fresherflow.app',
                username: 'fresherflow_community',
                fullName: 'FresherFlow Community',
                role: 'USER',
            },
            select: { id: true },
        });
        cachedCommunityUserId = created.id;
        return created.id;
    }
}

export async function submitJob(input: SubmitJobInput) {
    // The quick-share path (`POST /api/jobs/submit`) intentionally allows a
    // sparse DRAFT: a person pasting a link is not expected to write the
    // description. Content rules are enforced where a listing can go live —
    // `listingWrite` on publish — and on the MCP submit route below.
    const sourceUrl = normalizeUrl(input.sourceUrl);
    const applyUrl = input.applyUrl ? normalizeUrl(input.applyUrl) : undefined;

    const sourceVariants = urlVariants(sourceUrl);
    const applyVariants = applyUrl ? urlVariants(applyUrl) : [];
    const allVariants = [...new Set([...sourceVariants, ...applyVariants])];

    const existingOpp = await prisma.opportunity.findFirst({
        where: {
            deletedAt: null,
            OR: [{ sourceLink: { in: allVariants } }, { applyLink: { in: allVariants } }],
        },
        select: { id: true, slug: true },
    });
    if (existingOpp) {
        return { existing: true, id: existingOpp.id, slug: existingOpp.slug, status: 'PUBLISHED' };
    }

    const existingSubmission = await prisma.jobSubmission.findFirst({
        where: {
            OR: [
                { sourceUrl: { in: sourceVariants } },
                ...(applyUrl ? [{ applyUrl: { in: applyVariants } }] : []),
            ],
        },
        select: { opportunityId: true, opportunity: { select: { id: true, slug: true } } },
    });
    if (existingSubmission?.opportunity) {
        // Record a MERGED history row so the contributor sees "your find, already
        // here" in their submissions. The attribution user owns guest rows; real
        // users own their own. The previous link's submission stays untouched.
        const attributionUserId = await resolveSubmitAttributionUserId(input.userId);
        await prisma.jobSubmission.create({
            data: {
                sourceUrl,
                applyUrl: applyUrl ?? null,
                title: input.title.trim(),
                company: (input.company?.trim() || 'Community').slice(0, 200),
                status: 'MERGED',
                submittedById: attributionUserId,
                opportunityId: existingSubmission.opportunity.id,
                extractedData: {
                    mergedIntoOpportunityId: existingSubmission.opportunity.id,
                    submittedVia: input.submittedVia || (!input.userId ? 'community_guest' : 'community_web'),
                    submittedById: input.userId ?? null,
                    guest: !input.userId,
                },
            },
            select: { id: true },
        });
        return {
            existing: true,
            id: existingSubmission.opportunity.id,
            slug: existingSubmission.opportunity.slug,
        };
    }

    const company = (input.company?.trim() || 'Community').slice(0, 200);
    let slug = slugify(`${company} ${input.title}`) || `job-${crypto.randomInt(100000, 999999)}`;
    const slugTaken = await prisma.opportunity.findFirst({ where: { slug }, select: { id: true } });
    if (slugTaken) {
        slug = `${slug}-${crypto.randomInt(0, 0xffffff).toString(16).padStart(6, '0')}`;
    }

    const attributionUserId = await resolveSubmitAttributionUserId(input.userId);
    const isGuest = !input.userId;
    const publish = input.published !== false;
    const workMode = input.workMode ?? null;
    const salaryPeriod = input.salaryPeriod ?? 'YEARLY';
    const salaryRange = input.salaryRange?.trim() || null;
    const salaryMin = input.salaryMin ?? null;
    const salaryMax = input.salaryMax ?? null;
    const cleanList = (values: string[] | undefined, max: number) =>
        (values ?? [])
            .map((v) => v.trim())
            .filter(Boolean)
            .slice(0, max);
    const locations = cleanList(input.locations, 15);
    const requiredSkills = cleanList(input.requiredSkills, 30);
    const tags = cleanList(input.tags, 20);
    const allowedCourses = cleanList(input.allowedCourses, 20);
    const allowedSpecializations = cleanList(input.allowedSpecializations, 20);
    // Structured eligibility wins when the caller sent it; otherwise the free-text
    // eligibility is parsed so the listing is still filterable and the moderator
    // queue shows real degrees/batches rather than "Not specified".
    const eligibilityText = input.eligibility?.trim() || null;
    const explicitDegrees = (input.allowedDegrees ?? []) as unknown as DbEducationLevel[];
    const allowedDegrees = (explicitDegrees.length > 0
        ? explicitDegrees
        : degreesFromEligibilityText(eligibilityText)
    ).slice(0, 10);
    const explicitPassoutYears = (input.allowedPassoutYears ?? []).filter(
        (y) => Number.isInteger(y) && y >= 1990 && y <= 2100
    ).slice(0, 15);
    const allowedPassoutYears = explicitPassoutYears.length > 0
        ? explicitPassoutYears
        : passoutYearsFromEligibilityText(eligibilityText);
    const applicationDetails = input.applicationDetails ?? null;
    const companyWebsite = input.companyWebsite?.trim() || null;
    const companyLogoUrl = input.companyLogoUrl?.trim() || null;
    const stipend = input.stipend?.trim() || null;
    // Employment types are a first-class enum array now. Accept the legacy
    // comma-separated free-text form and normalise to valid enum members,
    // dropping unknown values rather than failing the whole submission.
    const employmentTypes = normaliseEmploymentTypes(input.employmentTypes);
    const experienceMin = input.experienceMin ?? null;
    const experienceMax = input.experienceMax ?? null;
    const jobFunction = input.jobFunction?.trim() || null;
    const incentives = input.incentives?.trim() || null;
    const selectionProcess = input.selectionProcess?.trim() || null;
    const notesHighlights = input.notesHighlights?.trim() || null;
    // Legacy clients still send the mixed `type` values (JOB/INTERNSHIP/WALKIN/...).
    // Map them onto the independent dimensions rather than rejecting the submission.
    const rawType = ((input.category as string | undefined) ?? 'job').toUpperCase();
    const opportunityCategory: OpportunityCategory =
        rawType === 'SCHOLARSHIP'
            ? 'SCHOLARSHIP'
            : rawType === 'COMPETITION'
              ? 'COMPETITION'
              : rawType === 'EVENT'
                ? 'EVENT'
                : 'EMPLOYMENT';
    // WALKIN is now a recruitment method (a dated drive), not a category.
    const isWalkIn = rawType === 'WALKIN' || rawType === 'WALK_IN';
    const recruitmentMethod: RecruitmentMethod = isWalkIn ? 'WALK_IN' : 'REGULAR';
    // Internships are an employment type, so seed the array from the legacy value too.
    if (rawType === 'INTERNSHIP' && !employmentTypes.includes('INTERNSHIP')) {
        employmentTypes.push('INTERNSHIP');
    }
    let expiresAt: Date | null = null;
    if (input.expiresAt?.trim()) {
        const parsed = new Date(input.expiresAt.trim());
        if (!Number.isNaN(parsed.getTime()) && parsed.getTime() > Date.now()) expiresAt = parsed;
    }
    const parsedWalkInDates = (input.dates ?? [])
        .map((d) => d.trim())
        .filter(Boolean)
        .slice(0, 10)
        .map((d) => new Date(d))
        .filter((d) => !Number.isNaN(d.getTime()));
    const dateRange = input.dateRange?.trim() || null;
    const timeRange = input.timeRange?.trim() || null;
    // Expand a stated range ("4th - 6th Dec 2026") when no explicit dates
    // were sent, instead of falling back to today at create time.
    const walkinDates = parseDateRangeToDates(dateRange, parsedWalkInDates);
    const venueAddress = input.venueAddress?.trim() || null;
    const venueLink = input.venueLink?.trim() || null;
    const venueCity = input.venueCity?.trim() || null;
    const venueArea = input.venueArea?.trim() || null;
    const landmark = input.landmark?.trim() || null;
    // Never copy the whole timeRange into reportingTime, and never invent
    // "09:30 AM": derive the range's start when it parses like HH:mm.
    const reportingTime = input.reportingTime?.trim() || parseTimeRangeStart(timeRange);
    const derivedVenue = deriveWalkInVenue({
        city: venueCity,
        locations,
        venueAddress,
        venueArea,
        landmark,
        venueLink,
        latitude: input.latitude,
        longitude: input.longitude,
        pincode: input.pincode?.trim() || null,
    });
    const hasDetailFields =
        Boolean(
            companyWebsite ||
                companyLogoUrl ||
                salaryRange ||
                stipend ||
                employmentTypes ||
                jobFunction ||
                incentives ||
                selectionProcess ||
                notesHighlights ||
                expiresAt ||
                locations.length > 0 ||
                requiredSkills.length > 0 ||
                tags.length > 0 ||
                allowedCourses.length > 0 ||
                allowedSpecializations.length > 0 ||
                allowedPassoutYears.length > 0 ||
                allowedDegrees.length > 0 ||
                applicationDetails
        ) ||
        workMode !== null ||
        salaryMin !== null ||
        salaryMax !== null ||
        experienceMin !== null ||
        experienceMax !== null;

    const opportunity = await prisma.$transaction(async (tx) => {
        const created = await tx.opportunity.create({
            data: {
                slug,
                title: input.title.trim(),
                company,
                description: input.description?.trim() || null,
                category: opportunityCategory,
                recruitmentMethod,
                status: publish ? 'PUBLISHED' : 'DRAFT',
                allowedDegrees,
                allowedCourses,
                allowedSpecializations,
                allowedPassoutYears,
                allowedAvailability: [],
                requiredSkills,
                tags,
                locations,
                sourceLink: sourceUrl,
                applyLink: applyUrl ?? sourceUrl,
                postedByUserId: attributionUserId,
                publishedAt: publish ? new Date() : null,
                expiresAt,
                // Community-submitted rows are human finds, never scrapes.
                // (DB default is SCRAPED, which mislabels them.)
                sourceKind: 'USER_SUBMITTED',
                ...(input.sector === 'GOVERNMENT' ? { sector: 'GOVERNMENT' as const } : {}),
                // Community detail fields (all optional, progressive disclosure)
                companyWebsite,
                companyLogoUrl,
                workMode,
                salaryRange,
                salaryMin,
                salaryMax,
                salaryPeriod,
                stipend,
                employmentTypes,
                experienceMin,
                experienceMax,
                jobFunction,
                incentives,
                selectionProcess,
                notesHighlights,
                applicationDetails: applicationDetails
                    ? (applicationDetails as unknown as Prisma.InputJsonValue)
                    : undefined,
                ...(isWalkIn
                    ? {
                          // Denormalised discovery columns, same helper the
                          // admin/listing write path uses, so an MCP drive is
                          // findable by city and upcoming date like any other.
                          ...buildDriveDiscoveryColumns(
                              {
                                  city: derivedVenue.city ?? undefined,
                                  venueAddress: venueAddress || undefined,
                                  venueLink: venueLink || undefined,
                                  dateRange: dateRange || undefined,
                                  pincode: derivedVenue.pincode ?? undefined,
                              },
                              walkinDates,
                              locations,
                          ),
                          driveDetails: {
                              create: {
                                  dates: walkinDates,
                                  dateRange,
                                  timeRange,
                                  // NOT NULL column: sparse community submits may
                                  // state neither; the MCP gate requires a real
                                  // venueAddress, so this is unreachable there.
                                  venueAddress: venueAddress || locations[0] || 'Venue shared after apply',
                                  venueLink,
                                  city: derivedVenue.city,
                                  clusterName: derivedVenue.clusterName,
                                  latitude: derivedVenue.latitude,
                                  longitude: derivedVenue.longitude,
                                  pincode: derivedVenue.pincode,
                                  landmark,
                                  // DriveDetails.reportingTime is NOT NULL, so a
                                  // genuinely absent time needs this honest
                                  // fallback rather than an invented clock time.
                                  reportingTime: reportingTime || 'Contact for timing',
                                  requiredDocuments: [],
                              },
                          },
                      }
                    : {}),
            },
            select: { id: true, slug: true },
        });

        await tx.jobSubmission.create({
            data: {
                sourceUrl,
                applyUrl: applyUrl ?? null,
                title: input.title.trim(),
                company,
                description: input.description?.trim() || null,
                status: publish ? 'PUBLISHED' : 'PENDING_REVIEW',
                submittedById: attributionUserId,
                opportunityId: created.id,
                extractedData: {
                    submittedVia: input.submittedVia || (isGuest ? 'community_guest' : 'community_web'),
                    submittedById: input.userId ?? null,
                    guest: isGuest,
                    ...(eligibilityText ? { eligibility: eligibilityText.slice(0, 2000) } : {}),
                    ...(input.contact?.trim() ? { guestContact: input.contact.trim().slice(0, 200) } : {}),
                    ...(input.submitterName?.trim() ? { guestName: input.submitterName.trim().slice(0, 120) } : {}),
                    ...(hasDetailFields ? { withDetails: true } : {}),
                },
            },
            select: { id: true },
        });

        return created;
    });

    return {
        existing: false,
        id: opportunity.id,
        slug: opportunity.slug,
        status: publish ? 'PUBLISHED' : 'PENDING_REVIEW',
    };
}

export type SubmissionViewState = 'PENDING' | 'LIVE' | 'REJECTED' | 'MERGED';

export interface MySubmissionItem {
    id: string;
    sourceLink: string;
    title: string;
    company: string | null;
    /** Raw JobSubmissionStatus value. */
    status: string;
    /** Contributor-facing state derived from status + the linked opportunity. */
    viewState: SubmissionViewState;
    createdAt: Date;
    mappedOpportunityId: string | null;
    slug: string | null;
    /** Slug of the listing this submission was folded into (MERGED state). */
    mergedTargetSlug: string | null;
    /** Moderator-provided rejection reason, when the submission was rejected. */
    rejectionReason: string | null;
}

/**
 * Derive what the contributor should see from the raw submission status plus the
 * linked opportunity. A submission whose opportunity went live is LIVE even if the
 * status enum still says PUBLISHED; a REJECTED submission whose opportunity is live
 * has been approved after rejection and reads LIVE too.
 */
function deriveSubmissionViewState(
    status: string,
    opportunity: { deletedAt: Date | null; status: string } | null
): SubmissionViewState {
    if (opportunity && opportunity.status === 'PUBLISHED' && !opportunity.deletedAt) {
        return 'LIVE';
    }
    switch (status) {
        case 'REJECTED':
            return 'REJECTED';
        case 'MERGED':
            return 'MERGED';
        case 'PUBLISHED':
            return 'LIVE';
        case 'PENDING_REVIEW':
        default:
            return 'PENDING';
    }
}

export async function listMySubmissions(userId: string) {
    const rows = await prisma.jobSubmission.findMany({
        where: { submittedById: userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
            id: true,
            sourceUrl: true,
            title: true,
            company: true,
            status: true,
            createdAt: true,
            extractedData: true,
            opportunityId: true,
            opportunity: { select: { slug: true, status: true, deletedAt: true } },
        },
    });

    // Resolve merge targets: a MERGED submission's linked opportunity is the
    // listing it was folded into. exposedData.mergedIntoOpportunityId wins when set.
    const mergeTargetIds = rows
        .map((row) => {
            const data = row.extractedData as { mergedIntoOpportunityId?: unknown } | null;
            return typeof data?.mergedIntoOpportunityId === 'string' ? data.mergedIntoOpportunityId : null;
        })
        .filter((id): id is string => Boolean(id) && id !== rows.find((r) => r.id)?.opportunityId);
    const mergeTargets =
        mergeTargetIds.length > 0
            ? await prisma.opportunity.findMany({
                  where: { id: { in: mergeTargetIds }, deletedAt: null },
                  select: { id: true, slug: true },
              })
            : [];
    const mergeTargetByOppId = new Map(mergeTargets.map((opp) => [opp.id, opp.slug]));

    const submissions: MySubmissionItem[] = rows.map((row) => {
        const data = row.extractedData as {
            rejectionReason?: unknown;
            mergedIntoOpportunityId?: unknown;
        } | null;
        const viewState = deriveSubmissionViewState(row.status, row.opportunity);
        const mergedIntoId = typeof data?.mergedIntoOpportunityId === 'string' ? data.mergedIntoOpportunityId : null;
        const mergedTargetSlug =
            (mergedIntoId ? mergeTargetByOppId.get(mergedIntoId) ?? null : null) ?? row.opportunity?.slug ?? null;

        return {
            id: row.id,
            sourceLink: row.sourceUrl,
            title: row.title,
            company: row.company,
            status: row.status,
            viewState,
            createdAt: row.createdAt,
            mappedOpportunityId: row.opportunityId,
            slug: row.opportunity?.slug ?? null,
            mergedTargetSlug: viewState === 'MERGED' ? mergedTargetSlug : null,
            rejectionReason:
                viewState === 'REJECTED' && typeof data?.rejectionReason === 'string'
                    ? data.rejectionReason
                    : null,
        };
    });

    return { submissions };
}

