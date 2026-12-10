import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * listWalkInsToday slice of fresherNeedsWalkIns.service.ts (2.85% lines,
 * 0% branches before this suite).
 *
 * Seam: the public service export observed at the mocked Prisma boundary
 * (infrastructure/database/prisma), same seam as rooms-membership.test.ts.
 * Highest-risk branches: the today/tomorrow/upcoming/undated bucketing
 * (local-midnight boundaries, any-date-in-window semantics), the where-clause
 * assembly (expiry window, city, batch, limit cap), and row serialization.
 * Expected values are independent literals; local-time Date construction
 * keeps bucket assertions timezone-independent under a frozen system clock.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        opportunity: {
            findMany: vi.fn(),
        },
    };
    return { prismaMock };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
    prisma: h.prismaMock,
}));

vi.mock('@fresherflow/database', async () => ({
    ...(await import('./helpers/dbEnums')),
    prisma: h.prismaMock,
    redis: {},
}));

import { listWalkInsToday } from '../infrastructure/services/community/fresherNeedsWalkIns.service';

const { prismaMock } = h;

// Frozen clock: local 2026-06-15 10:00. Bucket boundaries are local midnights.
const NOW = new Date(2026, 5, 15, 10, 0, 0);
const at = (day: number, hour = 9, minute = 0) => new Date(2026, 5, day, hour, minute, 0);

function driveDetails(dates: Date[] | null) {
    if (dates === null) return null;
    return {
        dates,
        dateRange: '15 Jun 2026',
        timeRange: '09:00 - 17:00',
        venueAddress: '1 Expo Road',
        venueLink: 'https://maps.example.com/venue',
        city: 'Chennai',
        clusterName: 'OMR Cluster',
        reportingTime: '08:30',
        requiredDocuments: ['Resume', 'ID Proof'],
        landmark: 'Near Toll Plaza',
    };
}

function walkInRow(id: string, dates: Date[] | null, overrides: Record<string, unknown> = {}) {
    return {
        id,
        slug: `walkin-${id}`,
        title: `Walk-in drive ${id}`,
        company: 'Zoho',
        companyLogoUrl: null,
        locations: ['Chennai'],
        salaryRange: '4-6 LPA',
        applyLink: 'https://example.com/apply',
        allowedPassoutYears: [2026],
        postedAt: new Date(2026, 5, 14, 8, 0, 0),
        expiresAt: new Date(2026, 5, 20, 8, 0, 0),
        driveDetails: driveDetails(dates),
        ...overrides,
    };
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.clearAllMocks();
    prismaMock.opportunity.findMany.mockResolvedValue([]);
});

afterEach(() => {
    vi.useRealTimers();
});

describe('listWalkInsToday query shape', () => {
    it('queries published walk-ins with the expiry window, default limit 100, newest first', async () => {
        await listWalkInsToday({});

        expect(prismaMock.opportunity.findMany).toHaveBeenCalledTimes(1);
        expect(prismaMock.opportunity.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: {
                    recruitmentMethod: 'WALK_IN',
                    status: 'PUBLISHED',
                    deletedAt: null,
                    OR: [{ expiresAt: null }, { expiresAt: { gt: NOW } }],
                },
                orderBy: { postedAt: 'desc' },
                take: 100,
                select: expect.objectContaining({ id: true, slug: true, driveDetails: expect.anything() }),
            })
        );
    });

    it('caps the limit at 200', async () => {
        await listWalkInsToday({ limit: 500 });

        expect(prismaMock.opportunity.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ take: 200 })
        );
    });

    it('honours an explicit limit below the cap', async () => {
        await listWalkInsToday({ limit: 25 });

        expect(prismaMock.opportunity.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ take: 25 })
        );
    });

    it('adds the batch constraint when batch is given', async () => {
        await listWalkInsToday({ batch: 2026 });

        expect(prismaMock.opportunity.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ allowedPassoutYears: { has: 2026 } }),
            })
        );
    });

    it('adds the city constraint on drive city (insensitive) or listing locations', async () => {
        await listWalkInsToday({ city: 'Chennai' });

        expect(prismaMock.opportunity.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    OR: expect.arrayContaining([
                        { driveDetails: { city: { equals: 'Chennai', mode: 'insensitive' } } },
                        { locations: { has: 'Chennai' } },
                    ]),
                }),
            })
        );
    });

    // Regression: the city branch previously spread a second OR over the
    // expiry OR (fresherNeedsWalkIns.service.ts), overwriting it, so with a
    // city filter expired walk-ins were no longer excluded. The expiry OR
    // must survive alongside the city OR, combined conjunctively (the
    // expiry OR is wrapped in AND because a where key can appear only once).
    it('keeps the expiry window alongside the city filter so expired walk-ins stay excluded', async () => {
        await listWalkInsToday({ city: 'Chennai' });

        const where = prismaMock.opportunity.findMany.mock.calls[0][0].where;
        expect(where).toEqual({
            recruitmentMethod: 'WALK_IN',
            status: 'PUBLISHED',
            deletedAt: null,
            AND: [{ OR: [{ expiresAt: null }, { expiresAt: { gt: NOW } }] }],
            OR: [
                { driveDetails: { city: { equals: 'Chennai', mode: 'insensitive' } } },
                { locations: { has: 'Chennai' } },
            ],
        });
    });

    it('keeps expiry, city and batch constraints together when all three are given', async () => {
        await listWalkInsToday({ city: 'Chennai', batch: 2026 });

        const where = prismaMock.opportunity.findMany.mock.calls[0][0].where;
        expect(where).toEqual({
            recruitmentMethod: 'WALK_IN',
            status: 'PUBLISHED',
            deletedAt: null,
            AND: [{ OR: [{ expiresAt: null }, { expiresAt: { gt: NOW } }] }],
            OR: [
                { driveDetails: { city: { equals: 'Chennai', mode: 'insensitive' } } },
                { locations: { has: 'Chennai' } },
            ],
            allowedPassoutYears: { has: 2026 },
        });
    });
});

describe('listWalkInsToday bucketing', () => {
    it('splits rows into today / tomorrow / upcoming / undated with a total', async () => {
        prismaMock.opportunity.findMany.mockResolvedValue([
            walkInRow('today-1', [at(15, 9)]),
            walkInRow('tomorrow-1', [at(16, 9)]),
            walkInRow('upcoming-1', [at(20, 9)]),
            walkInRow('undated-1', null),
            walkInRow('today-2', [at(15, 18)]),
        ]);

        const result = await listWalkInsToday({});

        expect(result.today.map((i) => i.id)).toEqual(['today-1', 'today-2']);
        expect(result.tomorrow.map((i) => i.id)).toEqual(['tomorrow-1']);
        expect(result.upcoming.map((i) => i.id)).toEqual(['upcoming-1']);
        expect(result.undated.map((i) => i.id)).toEqual(['undated-1']);
        expect(result.total).toBe(5);
        expect(result.updatedAt).toBe(NOW.toISOString());
    });

    it('treats local midnight as the bucket boundary on both sides', async () => {
        prismaMock.opportunity.findMany.mockResolvedValue([
            walkInRow('day-start', [at(15, 0, 0)]),
            walkInRow('next-day-start', [at(16, 0, 0)]),
        ]);

        const result = await listWalkInsToday({});

        expect(result.today.map((i) => i.id)).toEqual(['day-start']);
        expect(result.tomorrow.map((i) => i.id)).toEqual(['next-day-start']);
    });

    it('buckets a multi-date drive by its earliest future window', async () => {
        prismaMock.opportunity.findMany.mockResolvedValue([
            walkInRow('spans', [at(14, 9), at(16, 9)]),
            walkInRow('long-running', [at(15, 9), at(20, 9)]),
        ]);

        const result = await listWalkInsToday({});

        expect(result.tomorrow.map((i) => i.id)).toEqual(['spans']);
        expect(result.today.map((i) => i.id)).toEqual(['long-running']);
    });

    it('puts drives whose dates are all in the past in undated', async () => {
        prismaMock.opportunity.findMany.mockResolvedValue([walkInRow('past-1', [at(14, 9)])]);

        const result = await listWalkInsToday({});

        expect(result.today).toEqual([]);
        expect(result.tomorrow).toEqual([]);
        expect(result.upcoming).toEqual([]);
        expect(result.undated.map((i) => i.id)).toEqual(['past-1']);
    });

    it('puts an empty drive-dates list in undated', async () => {
        prismaMock.opportunity.findMany.mockResolvedValue([walkInRow('empty-1', [])]);

        const result = await listWalkInsToday({});

        expect(result.undated.map((i) => i.id)).toEqual(['empty-1']);
    });
});

describe('listWalkInsToday serialization', () => {
    it('maps row fields and ISO drive dates verbatim', async () => {
        const driveDate = at(15, 9);
        prismaMock.opportunity.findMany.mockResolvedValue([walkInRow('one-1', [driveDate])]);

        const result = await listWalkInsToday({});

        expect(result.today[0]).toEqual({
            id: 'one-1',
            slug: 'walkin-one-1',
            title: 'Walk-in drive one-1',
            company: 'Zoho',
            companyLogoUrl: null,
            locations: ['Chennai'],
            salaryRange: '4-6 LPA',
            applyLink: 'https://example.com/apply',
            allowedPassoutYears: [2026],
            postedAt: new Date(2026, 5, 14, 8, 0, 0).toISOString(),
            expiresAt: new Date(2026, 5, 20, 8, 0, 0).toISOString(),
            walkIn: {
                dates: [driveDate.toISOString()],
                dateRange: '15 Jun 2026',
                timeRange: '09:00 - 17:00',
                venueAddress: '1 Expo Road',
                venueLink: 'https://maps.example.com/venue',
                city: 'Chennai',
                clusterName: 'OMR Cluster',
                reportingTime: '08:30',
                requiredDocuments: ['Resume', 'ID Proof'],
                landmark: 'Near Toll Plaza',
            },
        });
    });

    it('serializes a missing driveDetails as walkIn null and a missing expiry as null', async () => {
        prismaMock.opportunity.findMany.mockResolvedValue([
            walkInRow('bare-1', null, { expiresAt: null }),
        ]);

        const result = await listWalkInsToday({});

        expect(result.undated[0].walkIn).toBeNull();
        expect(result.undated[0].expiresAt).toBeNull();
    });
});

describe('listWalkInsToday empty and error outcomes', () => {
    it('returns empty buckets with total 0 when no rows match', async () => {
        const result = await listWalkInsToday({ city: 'Nowhere' });

        expect(result).toEqual({
            today: [],
            tomorrow: [],
            upcoming: [],
            undated: [],
            total: 0,
            updatedAt: NOW.toISOString(),
        });
    });

    it('propagates a findMany failure unchanged', async () => {
        const boom = new Error('connection reset');
        prismaMock.opportunity.findMany.mockRejectedValue(boom);

        await expect(listWalkInsToday({})).rejects.toBe(boom);
    });
});
