/**
 * Walk-in browse contract and ranking, shared by the internal MCP route and the
 * rate-limited public route. No Express types live here.
 */
import { z } from 'zod';
import type { WalkinDriveSummary } from '@fresherflow/types';
import { canonicalWalkinCity, matchTechCluster, normalizeLocationLabels, rankWalkins, type WalkinProfileInput } from '@fresherflow/utils';
import { prisma } from '@fresherflow/database';
import { liveDriveOpportunityWhere, liveOpportunityWhere } from '../../utils/liveWhere';
import { LISTING_INCLUDE, type ListingRecord } from './listingWrite';

const hasBothOrNeither = <T extends { latitude?: number; longitude?: number }>(value: T): boolean =>
    (value.latitude === undefined) === (value.longitude === undefined);

export const walkinsQuerySchema = z.object({
    city: z.string().trim().min(1).max(80).optional(),
    area: z.string().trim().min(1).max(80).optional(),
    pincode: z.string().trim().regex(/^[1-9][0-9]{5}$/, 'pincode must be a 6-digit Indian PIN').optional(),
    q: z.string().trim().min(1).max(100).optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    radiusKm: z.number().min(0.5).max(500).optional(),
    withinDays: z.number().int().min(1).max(90).optional(),
    skills: z.string().trim().max(200).optional(),
    page: z.number().int().min(1).max(50).default(1),
    limit: z.number().int().min(1).max(50).default(20),
}).refine(hasBothOrNeither, {
    message: 'latitude and longitude must be supplied together',
    path: ['latitude'],
});

export type WalkinsQuery = z.infer<typeof walkinsQuerySchema>;
export type BrowseWalkinsInput = Omit<WalkinsQuery, 'page' | 'limit'> & {
    page?: number;
    limit?: number;
    profile?: WalkinProfileInput;
    /** Signed-in caller (internal MCP surface); loads profile ranking inputs when profile is absent. */
    userId?: string;
};

export interface WalkinBrowseResult {
    walkins: WalkinDriveSummary[];
    total: number;
    page: number;
    limit: number;
    hasMore: boolean;
}

/**
 * The drive fields browseWalkins reads, picked from the Prisma row loaded
 * with LISTING_INCLUDE so their types track the schema. techCluster is not
 * a Prisma column: older rows may carry it as an alias of clusterName, and
 * toSummary still falls back to it.
 */
export type WalkinDriveDetailsRow = Pick<
    NonNullable<ListingRecord['driveDetails']>,
    | 'dates'
    | 'dateRange'
    | 'timeRange'
    | 'reportingTime'
    | 'venueAddress'
    | 'venueLink'
    | 'city'
    | 'landmark'
    | 'clusterName'
    | 'latitude'
    | 'longitude'
    | 'transitInfo'
    | 'requiredDocuments'
    | 'contactPerson'
    | 'contactPhone'
    | 'selectionProcess'
> & {
    techCluster?: string | null;
    /**
     * DriveDetails.pincode, added by the concurrent schema change. Declared
     * here instead of Pick<> so this file typechecks before that column lands
     * in the Prisma client; absent at runtime reads as null.
     */
    pincode?: string | null;
};

/**
 * A walk-in row as read by toSummary/selectWalkins: the ListingRecord fields
 * those functions use. The ranking inputs (allowedDegrees,
 * allowedPassoutYears, requiredSkills) stay optional because selectWalkins
 * substitutes null when a row does not carry them.
 */
export interface WalkinBrowseRow {
    id: ListingRecord['id'];
    slug: ListingRecord['slug'];
    title: ListingRecord['title'];
    company: ListingRecord['company'];
    locations: ListingRecord['locations'];
    recruitmentMethod: ListingRecord['recruitmentMethod'];
    allowedDegrees?: ListingRecord['allowedDegrees'] | null;
    allowedPassoutYears?: ListingRecord['allowedPassoutYears'] | null;
    requiredSkills?: ListingRecord['requiredSkills'] | null;
    nextDriveAt?: Date | string | null;
    driveDetails: WalkinDriveDetailsRow | null;
}

interface BrowseDeps {
    findMany: (args: {
        where: Record<string, unknown>;
        include: typeof LISTING_INCLUDE;
        skip: number;
        take: number;
        orderBy: Record<string, string>;
    }) => Promise<WalkinBrowseRow[]>;
    count?: (args: { where: Record<string, unknown> }) => Promise<number>;
}

function toSummary(row: WalkinBrowseRow, ranked: ReturnType<typeof rankWalkins>[number]): WalkinDriveSummary {
    const drive: Partial<WalkinDriveDetailsRow> = row.driveDetails ?? {};
    const dates = (drive.dates ?? []).map((value: unknown) =>
        value instanceof Date ? value.toISOString() : String(value),
    );
    return {
        id: String(row.id),
        slug: String(row.slug),
        title: String(row.title),
        company: String(row.company),
        locations: Array.isArray(row.locations) ? row.locations.map(String) : [],
        recruitmentMethod: row.recruitmentMethod ? String(row.recruitmentMethod) : null,
        dates,
        dateRange: drive.dateRange ?? null,
        timeRange: drive.timeRange ?? null,
        reportingTime: drive.reportingTime ?? null,
        venueAddress: drive.venueAddress ?? null,
        venueLink: drive.venueLink ?? null,
        city: drive.city ?? null,
        landmark: drive.landmark ?? null,
        clusterName: drive.clusterName ?? drive.techCluster ?? null,
        pincode: drive.pincode ?? null,
        coordSource: drive.latitude != null && drive.longitude != null
            ? 'exact'
            : (drive.clusterName ?? drive.techCluster) ? 'cluster' : 'none',
        nextDriveAt: row.nextDriveAt instanceof Date
            ? row.nextDriveAt.toISOString()
            : (row.nextDriveAt ?? null),
        latitude: drive.latitude ?? null,
        longitude: drive.longitude ?? null,
        transitInfo: drive.transitInfo ?? null,
        requiredDocuments: Array.isArray(drive.requiredDocuments) ? drive.requiredDocuments.map(String) : [],
        contactPerson: drive.contactPerson ?? null,
        contactPhone: drive.contactPhone ?? null,
        selectionProcess: drive.selectionProcess ?? null,
        distanceKm: ranked.distanceKm,
        score: ranked.score,
        matchReasons: ranked.matchReasons,
        url: `/drives/walk-in/${row.slug}`,
    };
}

/** Pure ranking + projection. Used by browseWalkins and by its tests. */
export function selectWalkins(
    rows: WalkinBrowseRow[],
    signal: { city?: string; area?: string; pincode?: string; latitude?: number; longitude?: number; radiusKm?: number },
    profile?: WalkinProfileInput,
): WalkinDriveSummary[] {
    const candidates = rows.map((row) => {
        const drive: Partial<WalkinDriveDetailsRow> = row.driveDetails ?? {};
        return {
            source: row,
            latitude: drive.latitude ?? null,
            longitude: drive.longitude ?? null,
            city: drive.city ?? null,
            locations: Array.isArray(row.locations) ? row.locations.map(String) : [],
            venueAddress: drive.venueAddress ?? null,
            clusterName: drive.clusterName ?? drive.techCluster ?? null,
            landmark: drive.landmark ?? null,
            pincode: drive.pincode ?? null,
            dates: drive.dates ?? [],
            allowedDegrees: row.allowedDegrees ?? null,
            allowedPassoutYears: row.allowedPassoutYears ?? null,
            requiredSkills: row.requiredSkills ?? null,
        };
    });
    const ranked = rankWalkins(
        candidates,
        signal,
        profile,
    );
    // rankWalkins returns a new array of spread candidates; keep the original
    // row alongside the ranking result for projection.
    const byId = new Map(rows.map((row) => [String(row.id), row]));
    return ranked.map((item) => {
        const row = byId.get(String((item as { source?: { id?: string } }).source?.id)) ?? item.source;
        return toSummary(row, item);
    });
}

type WhereClause = Record<string, unknown>;

const ciContains = (value: string): WhereClause => ({ contains: value, mode: 'insensitive' });
const ciEquals = (value: string): WhereClause => ({ equals: value, mode: 'insensitive' });

function capitalizeFirst(value: string): string {
    return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

interface ResolvedWalkinLocation {
    /** Display-canonical city for the ranking signal. */
    signalCity?: string;
    cityBranches: WhereClause[];
    areaBranches: WhereClause[];
    pincodeBranch?: WhereClause;
}

/**
 * Resolve city/area/pincode into match branches. City keeps its indexed
 * driveCity fast path as one OR branch (alias-folded, case-insensitive) and
 * fans out to DriveDetails.city, locations[] and — when the city text names
 * a known locality ("city or area" callers) — cluster/venue/landmark text.
 * Area matches locality text, or the city its cluster resolves to. The
 * pincode branch names DriveDetails.pincode directly: until the concurrent
 * schema change lands and the client is generated it only runs when a
 * pincode is supplied, and then fails at the Prisma boundary rather than
 * silently matching nothing.
 */
function resolveWalkinLocation(input: { city?: string; area?: string; pincode?: string }): ResolvedWalkinLocation {
    const cityBranches: WhereClause[] = [];
    const areaBranches: WhereClause[] = [];
    let signalCity: string | undefined;

    const rawCity = input.city?.trim() || undefined;
    if (rawCity) {
        const cluster = matchTechCluster(rawCity);
        const labelledCity = normalizeLocationLabels([rawCity])[0]?.city;
        const candidates = [labelledCity, capitalizeFirst(canonicalWalkinCity(rawCity) ?? rawCity), cluster?.cluster.city, rawCity]
            .filter((value): value is string => Boolean(value));
        const variants = candidates.filter(
            (value, index) => candidates.findIndex((other) => other.toLowerCase() === value.toLowerCase()) === index,
        );
        signalCity = variants[0];
        for (const variant of variants) {
            cityBranches.push(
                { driveCity: ciEquals(variant) },
                { driveDetails: { city: ciContains(variant) } },
                { locations: { has: variant } },
            );
        }
        if (cluster) {
            const head = cluster.cluster.name.split('/')[0].trim();
            cityBranches.push(
                { driveDetails: { clusterName: ciContains(rawCity) } },
                { driveDetails: { venueAddress: ciContains(rawCity) } },
                { driveDetails: { landmark: ciContains(rawCity) } },
            );
            if (head && head.toLowerCase() !== rawCity.toLowerCase()) {
                cityBranches.push({ driveDetails: { clusterName: ciContains(head) } });
            }
        }
    }

    const rawArea = input.area?.trim() || undefined;
    if (rawArea) {
        areaBranches.push(
            { driveDetails: { clusterName: ciContains(rawArea) } },
            { driveDetails: { venueAddress: ciContains(rawArea) } },
            { driveDetails: { landmark: ciContains(rawArea) } },
        );
        const cluster = matchTechCluster(rawArea);
        if (cluster) {
            const head = cluster.cluster.name.split('/')[0].trim();
            areaBranches.push(
                { driveCity: ciEquals(cluster.cluster.city) },
                { driveDetails: { city: ciContains(cluster.cluster.city) } },
                { locations: { has: cluster.cluster.city } },
            );
            if (head && head.toLowerCase() !== rawArea.toLowerCase()) {
                areaBranches.push({ driveDetails: { clusterName: ciContains(head) } });
            }
        }
    }

    return {
        signalCity,
        cityBranches,
        areaBranches,
        pincodeBranch: input.pincode ? { driveDetails: { pincode: { equals: input.pincode } } } : undefined,
    };
}

export async function browseWalkins(
    input: BrowseWalkinsInput,
    deps?: BrowseDeps,
): Promise<WalkinBrowseResult> {
    if (!hasBothOrNeither(input)) {
        return { walkins: [], total: 0, page: input.page ?? 1, limit: input.limit ?? 20, hasMore: false };
    }

    const now = new Date();
    const page = input.page ?? 1;
    const limit = input.limit ?? 20;

    // Signed-in MCP callers: the shared handler forwards req.userId and the
    // profile ranking inputs load here, once. Explicit input.profile wins;
    // test-injected deps never touch the database for this.
    let profile = input.profile;
    if (!profile && input.userId && !deps) {
        const user = await prisma.user.findUnique({
            where: { id: input.userId },
            select: {
                profile: {
                    select: { educationLevel: true, gradYear: true, skills: true },
                },
            },
        });
        const stored = user?.profile;
        if (stored) {
            profile = {
                ...(stored.educationLevel ? { degree: stored.educationLevel } : {}),
                ...(stored.gradYear != null ? { passoutYear: stored.gradYear } : {}),
                ...(stored.skills?.length ? { skills: stored.skills } : {}),
            };
        }
    }

    const conditions: WhereClause[] = [{ recruitmentMethod: 'WALK_IN' }];
    if (input.withinDays) {
        const until = new Date(now.getTime() + input.withinDays * 86400000);
        conditions.push({ nextDriveAt: { gte: now, lte: until } });
    } else {
        // Phase 1 derivation maintains nextDriveAt from dates/dateRange on
        // write. Legacy rows never derived (nextDriveAt null) with a future
        // dates[] entry are rescued by the second branch; rows whose dates
        // all passed are dropped after fetch below. Legacy rows with a stale
        // (past, non-null) nextDriveAt stay excluded until re-derived.
        conditions.push({
            OR: [
                { nextDriveAt: { gte: now } },
                { AND: [{ nextDriveAt: null }, { driveDetails: { dates: { isEmpty: false } } }] },
            ],
        });
    }
    if (input.q) {
        conditions.push({
            OR: [
                { title: { contains: input.q, mode: 'insensitive' } },
                { company: { contains: input.q, mode: 'insensitive' } },
            ],
        });
    }
    if (input.skills) {
        const skills = input.skills.split(',').map((s) => s.trim()).filter(Boolean);
        if (skills.length > 0) conditions.push({ requiredSkills: { hasSome: skills } });
    }

    const location = resolveWalkinLocation(input);
    const textBranches = [
        ...location.cityBranches,
        ...location.areaBranches,
        ...(location.pincodeBranch ? [location.pincodeBranch] : []),
    ];
    if (input.latitude !== undefined && input.longitude !== undefined) {
        // Bounding box first; the exact great-circle check is in rankWalkins.
        // Coord-less rows survive only through a text branch (city/area/
        // pincode), never through the box.
        const radius = input.radiusKm ?? 10;
        const latDelta = radius / 111.32;
        const lngDelta = radius / (111.32 * Math.max(0.01, Math.cos((input.latitude * Math.PI) / 180)));
        const bboxBranch: WhereClause = {
            driveDetails: {
                latitude: { gte: input.latitude - latDelta, lte: input.latitude + latDelta },
                longitude: { gte: input.longitude - lngDelta, lte: input.longitude + lngDelta },
            },
        };
        if (textBranches.length > 0) {
            const coordlessBranches = textBranches.map((branch) => ({
                AND: [branch, { driveDetails: { is: { OR: [{ latitude: null }, { longitude: null }] } } }],
            }));
            conditions.push({ OR: [bboxBranch, ...coordlessBranches] });
        } else {
            conditions.push(bboxBranch);
        }
    } else {
        if (location.cityBranches.length > 0) conditions.push({ OR: location.cityBranches });
        if (location.areaBranches.length > 0) conditions.push({ OR: location.areaBranches });
        if (location.pincodeBranch) conditions.push(location.pincodeBranch);
    }

    const finalWhere = { AND: [liveOpportunityWhere(now), liveDriveOpportunityWhere(now), ...conditions] };
    const findMany = deps?.findMany ?? ((args: Parameters<BrowseDeps['findMany']>[0]) =>
        prisma.opportunity.findMany(args) as Promise<WalkinBrowseRow[]>);

    // With filters, rank a larger candidate pool than one page (the DB
    // orders by nextDriveAt, ranking reorders by score) and slice the
    // requested page out of it. Unfiltered calls keep the old skip/take.
    const hasFilters = Boolean(
        input.city || input.area || input.pincode || input.q || input.skills
        || (input.latitude !== undefined && input.longitude !== undefined),
    );
    const skip = hasFilters ? 0 : (page - 1) * limit;
    const take = hasFilters ? Math.min(200, Math.max(limit, page * limit * 5)) : limit;
    const rows = await findMany({
        where: finalWhere,
        include: LISTING_INCLUDE,
        skip,
        take,
        orderBy: { nextDriveAt: 'asc' },
    });

    const total = deps
        ? (deps.count ? await deps.count({ where: finalWhere }) : rows.length)
        : await prisma.opportunity.count({ where: finalWhere } as never);

    const nowMs = now.getTime();
    const upcomingRows = rows.filter((row) => {
        const dates = row.driveDetails?.dates ?? [];
        if (dates.length === 0) return true;
        return dates.some((value) => {
            const ms = new Date(value as string | Date).getTime();
            return Number.isFinite(ms) && ms >= nowMs;
        });
    });

    const ranked = selectWalkins(
        upcomingRows,
        {
            city: location.signalCity ?? input.city,
            area: input.area,
            pincode: input.pincode,
            latitude: input.latitude,
            longitude: input.longitude,
            radiusKm: input.radiusKm,
        },
        profile,
    );

    return {
        walkins: hasFilters ? ranked.slice((page - 1) * limit, page * limit) : ranked,
        total,
        page,
        limit,
        hasMore: page * limit < total,
    };
}
