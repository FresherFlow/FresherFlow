import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Direct-service slice of browseListings.ts (browseLiveListings), complementing
 * the HTTP-level coverage in mcp-jobs.test.ts.
 *
 * Before this suite (isolated probe running mcp-jobs.test.ts with
 * --coverage.include scoped to this file):
 *   browseListings.ts  lines 86.36% (19/22), branches 64.28% (9/14),
 *   uncovered lines 91, 93, 95 — the internship / walk-in / government type
 *   pushes — plus the company-filter and null-slug branches.
 *
 * Seam: browseLiveListings observed at the mocked Prisma boundary, with the
 * real liveWhere membership rules and fake timers pinning `now`. Expected
 * where-shapes and URLs are independent literals taken from the code and from
 * the web canonical-path predicate (getDetailType / getOpportunityPath).
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        opportunity: {
            count: vi.fn(),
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

vi.mock('../utils/runtimeConfig', () => ({
    getPublicSiteUrl: () => 'https://example.test',
}));

import { browseLiveListings } from '../application/opportunity/browseListings';

const { prismaMock } = h;

const NOW = new Date('2026-04-10T02:30:00.000Z');

const LIVE_WHERE = {
    status: 'PUBLISHED',
    deletedAt: null,
    expiredAt: null,
    OR: [{ expiresAt: null }, { expiresAt: { gt: NOW } }],
    AND: [
        { OR: [{ registrationDeadline: null }, { registrationDeadline: { gt: NOW } }] },
        { OR: [{ applicationDeadline: null }, { applicationDeadline: { gt: NOW } }] },
        { OR: [{ endsAt: null }, { endsAt: { gt: NOW } }] },
    ],
};

const LIVE_DRIVE_WHERE = {
    OR: [
        { nextDriveAt: { gte: NOW } },
        { AND: [{ nextDriveAt: null }, { driveDetails: null }] },
    ],
};

function row(overrides: Record<string, unknown> = {}) {
    return {
        id: 'opp-1',
        slug: 'software-engineer-at-acme',
        title: 'Software Engineer',
        company: 'Acme',
        locations: ['Hyderabad'],
        employmentTypes: ['FULL_TIME'],
        workMode: 'ONSITE',
        category: 'EMPLOYMENT',
        recruitmentMethod: 'REGULAR',
        salaryRange: 'INR 6-8 LPA',
        salaryPeriod: 'YEARLY',
        experienceMin: 0,
        experienceMax: 1,
        postedAt: new Date('2026-04-01T00:00:00.000Z'),
        expiresAt: null,
        sector: 'PRIVATE',
        governmentJobDetails: null,
        driveDetails: null,
        ...overrides,
    };
}

function findManyArg() {
    return prismaMock.opportunity.findMany.mock.calls[0][0];
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.clearAllMocks();
    prismaMock.opportunity.count.mockResolvedValue(1);
    prismaMock.opportunity.findMany.mockResolvedValue([row()]);
});

afterEach(() => {
    vi.useRealTimers();
});

describe('browseLiveListings membership and query shape', () => {
    it('always starts AND with the live + live-drive membership rules at the same now', async () => {
        await browseLiveListings({ page: 1, limit: 20 });

        const where = findManyArg().where;
        expect(where).toEqual({ AND: [LIVE_WHERE, LIVE_DRIVE_WHERE] });
        expect(prismaMock.opportunity.count).toHaveBeenCalledWith({ where });
    });

    it('pages with skip=(page-1)*limit, take=limit, newest first', async () => {
        await browseLiveListings({ page: 3, limit: 20 });

        const arg = findManyArg();
        expect(arg.skip).toBe(40);
        expect(arg.take).toBe(20);
        expect(arg.orderBy).toEqual({ postedAt: 'desc' });
    });

    it('selects card-level fields plus the URL-derivation fields, never descriptions', async () => {
        await browseLiveListings({ page: 1, limit: 20 });

        expect(findManyArg().select).toEqual({
            id: true,
            slug: true,
            title: true,
            company: true,
            locations: true,
            employmentTypes: true,
            workMode: true,
            category: true,
            recruitmentMethod: true,
            salaryRange: true,
            salaryPeriod: true,
            experienceMin: true,
            experienceMax: true,
            postedAt: true,
            expiresAt: true,
            // Fix: sector/details presence drives the canonical URL namespace;
            // they are selected for derivation only and stripped from results.
            sector: true,
            governmentJobDetails: { select: { id: true } },
            driveDetails: { select: { id: true } },
        });
    });
});

describe('browseLiveListings text filters', () => {
    it('adds a case-insensitive title/company OR for q', async () => {
        await browseLiveListings({ q: 'engineer', page: 1, limit: 20 });

        expect(findManyArg().where.AND[2]).toEqual({
            OR: [
                { title: { contains: 'engineer', mode: 'insensitive' } },
                { company: { contains: 'engineer', mode: 'insensitive' } },
            ],
        });
        expect(findManyArg().where.AND).toHaveLength(3);
    });

    it('adds locations has for city and equals-insensitive for company', async () => {
        await browseLiveListings({ city: 'Hyderabad', company: 'Acme', page: 1, limit: 20 });

        expect(findManyArg().where.AND[2]).toEqual({ locations: { has: 'Hyderabad' } });
        expect(findManyArg().where.AND[3]).toEqual({ company: { equals: 'Acme', mode: 'insensitive' } });
        expect(findManyArg().where.AND).toHaveLength(4);
    });

    it('omits empty-string q/city/company instead of matching on them', async () => {
        await browseLiveListings({ q: '', city: '', company: '', page: 1, limit: 20 });

        expect(findManyArg().where).toEqual({ AND: [LIVE_WHERE, LIVE_DRIVE_WHERE] });
    });
});

describe('browseLiveListings type filters', () => {
    it('internship restricts to INTERNSHIP employment types', async () => {
        await browseLiveListings({ type: 'internship', page: 1, limit: 20 });

        expect(findManyArg().where.AND[2]).toEqual({ employmentTypes: { has: 'INTERNSHIP' } });
        expect(findManyArg().where.AND).toHaveLength(3);
    });

    it('walk-in restricts to WALK_IN recruitment method', async () => {
        await browseLiveListings({ type: 'walk-in', page: 1, limit: 20 });

        expect(findManyArg().where.AND[2]).toEqual({ recruitmentMethod: 'WALK_IN' });
        expect(findManyArg().where.AND).toHaveLength(3);
    });

    it('government restricts to rows with government job details', async () => {
        await browseLiveListings({ type: 'government', page: 1, limit: 20 });

        expect(findManyArg().where.AND[2]).toEqual({ governmentJobDetails: { isNot: null } });
        expect(findManyArg().where.AND).toHaveLength(3);
    });

    it('combines q, city, company and type in that order', async () => {
        await browseLiveListings({
            q: 'engineer',
            city: 'Hyderabad',
            company: 'Acme',
            type: 'internship',
            page: 1,
            limit: 20,
        });

        expect(findManyArg().where.AND.slice(2)).toEqual([
            {
                OR: [
                    { title: { contains: 'engineer', mode: 'insensitive' } },
                    { company: { contains: 'engineer', mode: 'insensitive' } },
                ],
            },
            { locations: { has: 'Hyderabad' } },
            { company: { equals: 'Acme', mode: 'insensitive' } },
            { employmentTypes: { has: 'INTERNSHIP' } },
        ]);
    });
});

describe('browseLiveListings canonical URLs', () => {
    it('returns /jobs/<slug> for a regular listing and strips derivation fields', async () => {
        const result = await browseLiveListings({ page: 1, limit: 20 });

        expect(result.jobs[0].url).toBe('https://example.test/jobs/software-engineer-at-acme');
        expect(result.jobs[0]).not.toHaveProperty('sector');
        expect(result.jobs[0]).not.toHaveProperty('governmentJobDetails');
        expect(result.jobs[0]).not.toHaveProperty('driveDetails');
    });

    it('Fix: returns /govt/<slug> for a GOVERNMENT-sector listing', async () => {
        prismaMock.opportunity.findMany.mockResolvedValue([row({ sector: 'GOVERNMENT', slug: 'ssc-cgl-2026' })]);

        const result = await browseLiveListings({ type: 'government', page: 1, limit: 20 });

        expect(result.jobs[0].url).toBe('https://example.test/govt/ssc-cgl-2026');
    });

    it('Fix: returns /govt/<slug> when government details exist even without the GOVERNMENT sector', async () => {
        prismaMock.opportunity.findMany.mockResolvedValue([
            row({ governmentJobDetails: { id: 'gd-1' }, slug: 'upsc-cse-2026' }),
        ]);

        const result = await browseLiveListings({ page: 1, limit: 20 });

        expect(result.jobs[0].url).toBe('https://example.test/govt/upsc-cse-2026');
    });

    it('Fix: returns /drives/walk-in/<slug> for a WALK_IN listing', async () => {
        prismaMock.opportunity.findMany.mockResolvedValue([
            row({ recruitmentMethod: 'WALK_IN', slug: 'acme-drive-hyderabad' }),
        ]);

        const result = await browseLiveListings({ type: 'walk-in', page: 1, limit: 20 });

        expect(result.jobs[0].url).toBe('https://example.test/drives/walk-in/acme-drive-hyderabad');
    });

    it('Fix: returns /drives/walk-in/<slug> when drive details exist without WALK_IN method', async () => {
        prismaMock.opportunity.findMany.mockResolvedValue([
            row({ driveDetails: { id: 'dd-1' }, slug: 'acme-drive-pune' }),
        ]);

        const result = await browseLiveListings({ page: 1, limit: 20 });

        expect(result.jobs[0].url).toBe('https://example.test/drives/walk-in/acme-drive-pune');
    });

    it('Fix: government wins over walk-in when both predicates hold (web getDetailType precedence)', async () => {
        prismaMock.opportunity.findMany.mockResolvedValue([
            row({ sector: 'GOVERNMENT', recruitmentMethod: 'WALK_IN', slug: 'govt-walkin-2026' }),
        ]);

        const result = await browseLiveListings({ page: 1, limit: 20 });

        expect(result.jobs[0].url).toBe('https://example.test/govt/govt-walkin-2026');
    });

    it('returns url null when the row has no slug', async () => {
        prismaMock.opportunity.findMany.mockResolvedValue([row({ slug: null })]);

        const result = await browseLiveListings({ page: 1, limit: 20 });

        expect(result.jobs[0].url).toBeNull();
    });
});

describe('browseLiveListings paging result', () => {
    it('hasMore is true when skip + returned rows is still below total', async () => {
        prismaMock.opportunity.count.mockResolvedValue(25);

        const result = await browseLiveListings({ page: 1, limit: 20 });

        expect(result).toMatchObject({ total: 25, page: 1, limit: 20, hasMore: true });
        expect(result.jobs).toHaveLength(1);
    });

    it('hasMore is false at the exact boundary skip + rows === total', async () => {
        prismaMock.opportunity.count.mockResolvedValue(20);
        prismaMock.opportunity.findMany.mockResolvedValue(Array.from({ length: 20 }, () => row()));

        const result = await browseLiveListings({ page: 1, limit: 20 });

        expect(result.hasMore).toBe(false);
    });

    it('returns an empty page with hasMore false when nothing is live', async () => {
        prismaMock.opportunity.count.mockResolvedValue(0);
        prismaMock.opportunity.findMany.mockResolvedValue([]);

        const result = await browseLiveListings({ page: 1, limit: 20 });

        expect(result).toEqual({ jobs: [], total: 0, page: 1, limit: 20, hasMore: false });
    });
});