import prisma from '../../database/prisma';
import { OpportunityStatus, RecruitmentMethod } from '@fresherflow/database';
import type { Prisma } from '@prisma/client';

// ============================================================================
// WALK-INS TODAY
// ============================================================================

const walkInHubSelect = {
    id: true,
    slug: true,
    title: true,
    company: true,
    companyLogoUrl: true,
    locations: true,
    salaryRange: true,
    applyLink: true,
    allowedPassoutYears: true,
    postedAt: true,
    expiresAt: true,
    driveDetails: {
        select: {
            dates: true,
            dateRange: true,
            timeRange: true,
            venueAddress: true,
            venueLink: true,
            city: true,
            clusterName: true,
            reportingTime: true,
            requiredDocuments: true,
            landmark: true,
        },
    },
} satisfies Prisma.OpportunitySelect;

type WalkInHubRow = Prisma.OpportunityGetPayload<{ select: typeof walkInHubSelect }>;

function toWalkInTodayItem(o: WalkInHubRow) {
    const w = o.driveDetails;
    return {
        id: o.id,
        slug: o.slug,
        title: o.title,
        company: o.company,
        companyLogoUrl: o.companyLogoUrl,
        locations: o.locations,
        salaryRange: o.salaryRange,
        applyLink: o.applyLink,
        allowedPassoutYears: o.allowedPassoutYears,
        postedAt: o.postedAt.toISOString(),
        expiresAt: o.expiresAt?.toISOString() ?? null,
        walkIn: w
            ? {
                  dates: w.dates.map((d: Date) => d.toISOString()),
                  dateRange: w.dateRange,
                  timeRange: w.timeRange,
                  venueAddress: w.venueAddress,
                  venueLink: w.venueLink,
                  city: w.city,
                  clusterName: w.clusterName,
                  reportingTime: w.reportingTime,
                  requiredDocuments: w.requiredDocuments,
                  landmark: w.landmark,
              }
            : null,
    };
}

/** Split a walk-in into drive-date buckets: today, tomorrow, or later. */
function bucketForDrive(dates: Date[]): 'today' | 'tomorrow' | 'upcoming' | 'undated' {
    if (dates.length === 0) return 'undated';
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayEnd = new Date(startOfToday);
    todayEnd.setDate(todayEnd.getDate() + 1);
    const tomorrowEnd = new Date(todayEnd);
    tomorrowEnd.setDate(tomorrowEnd.getDate() + 1);

    // Drive runs today if any of its dates falls in today's window
    if (dates.some((d) => d >= startOfToday && d < todayEnd)) return 'today';
    // Drive runs tomorrow if any date falls in tomorrow's window
    if (dates.some((d) => d >= todayEnd && d < tomorrowEnd)) return 'tomorrow';
    // Otherwise upcoming (any future date) — undated rows fall through
    if (dates.some((d) => d >= todayEnd)) return 'upcoming';
    return 'undated';
}

export async function listWalkInsToday(params: { city?: string; batch?: number; limit?: number }) {
    const limit = Math.min(params.limit ?? 100, 200);
    const now = new Date();

    // Prisma ANDs top-level where keys but allows each key only once, so a
    // second top-level OR (the city branch) overwrote the expiry OR and let
    // expired walk-ins through. When a city is given, keep the city OR at the
    // top level and wrap the expiry OR in AND so both apply conjunctively;
    // without a city the expiry OR stays top-level as before. The batch
    // filter is its own top-level key, so it never collides with either OR.
    const where: Prisma.OpportunityWhereInput = {
        recruitmentMethod: RecruitmentMethod.WALK_IN,
        status: OpportunityStatus.PUBLISHED,
        deletedAt: null,
        ...(params.city
            ? {
                  AND: [{ OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }],
                  OR: [
                      { driveDetails: { city: { equals: params.city, mode: 'insensitive' } } },
                      { locations: { has: params.city } },
                  ],
              }
            : { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }),
        ...(params.batch ? { allowedPassoutYears: { has: params.batch } } : {}),
    };

    const rows = await prisma.opportunity.findMany({
        where,
        orderBy: { postedAt: 'desc' },
        take: limit,
        select: walkInHubSelect,
    });

    const items = rows.map(toWalkInTodayItem);
    const today: typeof items = [];
    const tomorrow: typeof items = [];
    const upcoming: typeof items = [];
    const undated: typeof items = [];

    for (const item of items) {
        const dates = (item.walkIn?.dates ?? []).map((d) => new Date(d));
        switch (bucketForDrive(dates)) {
            case 'today':
                today.push(item);
                break;
            case 'tomorrow':
                tomorrow.push(item);
                break;
            case 'upcoming':
                upcoming.push(item);
                break;
            default:
                undated.push(item);
        }
    }

    return {
        today,
        tomorrow,
        upcoming,
        undated,
        total: items.length,
        updatedAt: now.toISOString(),
    };
}
