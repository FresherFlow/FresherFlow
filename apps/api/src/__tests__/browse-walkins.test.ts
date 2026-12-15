import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { browseWalkins, selectWalkins, walkinsQuerySchema, type WalkinBrowseRow, type WalkinDriveDetailsRow } from '../application/opportunity/browseWalkins';

type FixtureRow = Omit<WalkinBrowseRow, 'driveDetails'> & { driveDetails: WalkinDriveDetailsRow };

const row = (overrides: Partial<FixtureRow> = {}): FixtureRow => ({
    id: 'id-1',
    slug: 'drive-1',
    title: 'Graduate Engineer',
    company: 'Acme',
    locations: ['Hyderabad'],
    recruitmentMethod: 'WALK_IN',
    driveDetails: {
        dates: [new Date(Date.now() + 86400000)],
        dateRange: null,
        timeRange: '10:00 AM - 1:00 PM',
        reportingTime: '09:30 AM',
        venueAddress: 'HITEC City, Hyderabad',
        venueLink: null,
        city: 'Hyderabad',
        landmark: null,
        clusterName: null,
        latitude: 17.4474,
        longitude: 78.3762,
        transitInfo: null,
        requiredDocuments: ['Resume'],
        contactPerson: null,
        contactPhone: null,
        selectionProcess: null,
    },
    ...overrides,
});

describe('browseWalkins', () => {
    it('rejects half-specified coordinates', () => {
        expect(walkinsQuerySchema.safeParse({ latitude: 17.4 }).success).toBe(false);
        expect(walkinsQuerySchema.safeParse({ longitude: 78.4 }).success).toBe(false);
        expect(walkinsQuerySchema.safeParse({ latitude: 17.4, longitude: 78.4 }).success).toBe(true);
    });

    const orBranchesOf = (capturedWhere: Record<string, unknown>) => {
        const clauses = capturedWhere.AND as Array<Record<string, any>>;
        return clauses.flatMap((clause) => (Array.isArray(clause.OR) ? clause.OR : []));
    };

    it('filters city through the driveCity fast path inside the union', async () => {
        let capturedWhere: Record<string, unknown> = {};
        await browseWalkins(
            { city: 'Hyderabad' },
            {
                findMany: async (args: { where: Record<string, unknown> }) => {
                    capturedWhere = args.where;
                    return [];
                },
            },
        );
        const branches = orBranchesOf(capturedWhere);
        expect(branches.some((b) => b.driveCity?.equals === 'Hyderabad' && b.driveCity?.mode === 'insensitive')).toBe(true);
        // The union also reaches DriveDetails.city and locations[].
        expect(branches.some((b) => b.driveDetails?.city?.contains === 'Hyderabad')).toBe(true);
        expect(branches.some((b) => b.locations?.has === 'Hyderabad')).toBe(true);
    });

    it('alias-folds the city before matching (bangalore -> Bengaluru)', async () => {
        let capturedWhere: Record<string, unknown> = {};
        await browseWalkins(
            { city: 'bangalore' },
            {
                findMany: async (args: { where: Record<string, unknown> }) => {
                    capturedWhere = args.where;
                    return [];
                },
            },
        );
        const branches = orBranchesOf(capturedWhere);
        expect(branches.some((b) => b.driveCity?.equals === 'Bengaluru')).toBe(true);
    });

    it('matches area text and resolves its cluster city when only area is given', async () => {
        let capturedWhere: Record<string, unknown> = {};
        await browseWalkins(
            { area: 'HITEC City' },
            {
                findMany: async (args: { where: Record<string, unknown> }) => {
                    capturedWhere = args.where;
                    return [];
                },
            },
        );
        const clauses = capturedWhere.AND as Array<Record<string, any>>;
        const serialized = JSON.stringify(clauses);
        expect(serialized).toContain('"clusterName":{"contains":"HITEC City"');
        // HITEC City resolves to Hyderabad, so the city fast path joins the union.
        expect(orBranchesOf(capturedWhere).some((b) => b.driveCity?.equals === 'Hyderabad')).toBe(true);
    });

    it('adds an exact pincode branch when a pincode is supplied', async () => {
        let capturedWhere: Record<string, unknown> = {};
        await browseWalkins(
            { pincode: '500081' },
            {
                findMany: async (args: { where: Record<string, unknown> }) => {
                    capturedWhere = args.where;
                    return [];
                },
            },
        );
        const clauses = capturedWhere.AND as Array<Record<string, any>>;
        expect(clauses.some((c) => c.driveDetails?.pincode?.equals === '500081')).toBe(true);
    });

    it('accepts area/pincode in the schema and rejects malformed pincodes', () => {
        expect(walkinsQuerySchema.safeParse({ area: 'HITEC City', pincode: '500081' }).success).toBe(true);
        expect(walkinsQuerySchema.safeParse({ pincode: '012345' }).success).toBe(false);
        expect(walkinsQuerySchema.safeParse({ pincode: '50081' }).success).toBe(false);
        expect(walkinsQuerySchema.safeParse({ pincode: '5000811' }).success).toBe(false);
    });

    it('keeps coord-less text matches beside the radius bounding box', async () => {
        let capturedWhere: Record<string, unknown> = {};
        await browseWalkins(
            { latitude: 17.44, longitude: 78.38, radiusKm: 10, area: 'HITEC City' },
            {
                findMany: async (args: { where: Record<string, unknown> }) => {
                    capturedWhere = args.where;
                    return [];
                },
            },
        );
        const serialized = JSON.stringify(capturedWhere);
        // Located rows still go through the bbox...
        expect(serialized).toContain('"latitude":{"gte"');
        // ...and coord-less rows survive only via an area branch gated on null coordinates.
        expect(serialized).toContain('"clusterName":{"contains":"HITEC City"');
        expect(serialized).toContain('"latitude":null');
        expect(serialized).toContain('"longitude":null');
    });

    it('fetches a larger candidate pool under filters, then slices the page', async () => {
        let capturedArgs: { where: Record<string, unknown>; skip: number; take: number } | undefined;
        const result = await browseWalkins(
            { city: 'Hyderabad', page: 1, limit: 2 },
            {
                findMany: async (args: { where: Record<string, unknown>; skip: number; take: number }) => {
                    capturedArgs = args;
                    return [row({ id: 'a' }), row({ id: 'b' }), row({ id: 'c' })];
                },
            },
        );
        expect(capturedArgs?.skip).toBe(0);
        expect(capturedArgs?.take).toBe(10);
        expect(result.walkins.map((w) => w.id)).toEqual(['a', 'b']);
        expect(result.total).toBe(3);
        expect(result.hasMore).toBe(true);
    });

    it('drops rows whose every drive date has passed', async () => {
        const result = await browseWalkins(
            { city: 'Hyderabad' },
            {
                findMany: async () => [
                    row({ driveDetails: { ...row().driveDetails, dates: [new Date(Date.now() - 86400000)] } }),
                ],
            },
        );
        expect(result.walkins).toEqual([]);
    });

    it('ranks an area match above a city-only match and flags missing coordinates', () => {
        const areaRow = row({
            id: 'area',
            driveDetails: { ...row().driveDetails, latitude: null, longitude: null, clusterName: 'HITEC City' },
        });
        const cityRow = row({
            id: 'city',
            driveDetails: { ...row().driveDetails, latitude: null, longitude: null, clusterName: null, venueAddress: 'Somewhere, Hyderabad' },
        });
        const ranked = selectWalkins([cityRow, areaRow], { city: 'Hyderabad', area: 'HITEC City' });
        expect(ranked.map((r) => r.id)).toEqual(['area', 'city']);
        expect(ranked[0].distanceKm).toBeNull();
        expect(ranked[0].matchReasons).toContain('area match: HITEC City');
        expect(ranked[0].matchReasons).toContain('no exact coordinates');
        expect(ranked[1].matchReasons).toContain('city match: Hyderabad');
    });

    it('ranks a co-located drive above a city-fallback drive', () => {
        const ranked = selectWalkins(
            [row({ id: 'fallback', driveDetails: { ...row().driveDetails, latitude: null, longitude: null } }), row({ id: 'exact' })],
            { city: 'Hyderabad', latitude: 17.4475, longitude: 78.3763 },
        );
        expect(ranked.map((r) => r.id)).toEqual(['exact', 'fallback']);
        expect(ranked[1].distanceKm).toBeNull();
    });

    it('public walkins route is rate limited', () => {
        const source = readFileSync(resolve(__dirname, '../routes/public/walkins.ts'), 'utf8');
        expect(source).toContain('createRateLimiter');
    });

    it('internal walkins route is mounted behind mcpSurfaceAuth', () => {
        // Route mounting moved from index.ts to routes/index.ts; assert there.
        const source = readFileSync(resolve(__dirname, '../routes/index.ts'), 'utf8');
        expect(source).toContain("'/api/internal/mcp'");
        expect(source).toContain('mcpSurfaceAuth');
        expect(source).toContain('internalMcpWalkinsRoutes');
    });

    it('desktop walk-in date filter offers next30Days', () => {
        const source = readFileSync(
            // JobFilterBar.tsx was deleted in the filter-bar dedup; the live
            // component is JobsFilterBar.tsx.
            resolve(__dirname, '../../../../apps/web/src/features/jobs/components/JobsFilterBar.tsx'),
            'utf8',
        );
        expect(source).toContain("value: 'next30Days'");
    });
});
