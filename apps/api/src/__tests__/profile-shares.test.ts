
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Crowdsourced shares slice of profileShares.service.ts
 * (getShares / createShare).
 *
 * Before this suite the file sat at 0% line coverage (0/51 lines in
 * coverage-summary.json), tied lowest feasible non-route module with
 * profileUsername.service.ts; this file is the larger, dedupe-critical
 * one. The highest-risk branches are the createShare duplicate guards
 * (a live opportunity or an in-review raw submission must 409 before
 * any write, matched after URL normalisation / alias + LinkedIn /
 * Naukri id search), the get-or-create of the 'Crowdsourced Links'
 * ingestion source (including the lost-race re-read and the 500 when
 * the source still cannot be resolved), the referral path that
 * synchronously creates a DRAFT opportunity and links the raw row to
 * it, and the getShares approval-rate / hasMore arithmetic.
 *
 * Seam: the public exports observed at the mocked Prisma boundary
 * (infrastructure/database/prisma) and the mocked TelegramService
 * boundary, exactly as in profile-core.test.ts. The URL helpers from
 * @fresherflow/utils run for real; every expected normalised URL /
 * alias list / slug / rate below is an independent literal worked out
 * from their documented contracts (tracking params stripped, LinkedIn
 * and Naukri canonicalised to their job id, trailing-slash removed).
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        rawOpportunity: {
            findMany: vi.fn(),
            count: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
        },
        resourceCollection: {
            findMany: vi.fn(),
            count: vi.fn(),
        },
        opportunity: {
            findMany: vi.fn(),
            count: vi.fn(),
            create: vi.fn(),
        },
        ingestionSource: {
            findFirst: vi.fn(),
            create: vi.fn(),
        },
        $transaction: vi.fn(),
    };
    // Fix: Bug 2 — the tx client is a distinct spy set (ingestion-retry /
    // listing-write pattern) so referral tests can prove the raw create,
    // DRAFT create and DRAFT_CREATED update run inside $transaction on tx,
    // never on the outer client.
    const txMock = {
        rawOpportunity: {
            create: vi.fn(),
            update: vi.fn(),
        },
        opportunity: {
            create: vi.fn(),
        },
    };
    const notifyJobSubmission = vi.fn();
    return { prismaMock, txMock, notifyJobSubmission };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
    prisma: h.prismaMock,
}));

vi.mock('../infrastructure/services/alerts/telegram.service', () => ({
    default: {
        notifyJobSubmission: h.notifyJobSubmission,
    },
}));

import { createShare, getShares } from '../infrastructure/services/platform/profileShares.service';

const { prismaMock, txMock } = h;

const USER_ID = 'user-1';
const FIXED_NOW = new Date('2026-12-09T10:20:30.000Z');

function shareRow(id: string) {
    return { id, sourceLink: `https://example.com/jobs/${id}` };
}

function createArgs() {
    return prismaMock.rawOpportunity.create.mock.calls[0]?.[0];
}

function txCreateArgs() {
    return txMock.rawOpportunity.create.mock.calls[0]?.[0];
}

interface CandidateFixture {
    id: string;
    sourceLink: string | null;
    applyLink: string | null;
    deletedAt?: string | null;
    firstSeenAt: Date;
    createdAt: Date;
}

function matchesWhereCondition(row: CandidateFixture, condition: Record<string, unknown>): boolean {
    return Object.entries(condition).every(([field, value]) => {
        if (field === 'OR' && Array.isArray(value)) {
            return value.some((c) => matchesWhereCondition(row, c as Record<string, unknown>));
        }
        if (field === 'AND' && Array.isArray(value)) {
            return value.every((c) => matchesWhereCondition(row, c as Record<string, unknown>));
        }
        if (field === 'deletedAt') return (row.deletedAt ?? null) === value;
        if (field !== 'sourceLink' && field !== 'applyLink') return true;
        const cell = row[field];
        if (cell === null || value === null || typeof value !== 'object') return cell === value;
        const filter = value as { in?: string[]; contains?: string; mode?: string };
        if (filter.in) return filter.in.includes(cell);
        if (filter.contains !== undefined) {
            return filter.mode === 'insensitive'
                ? cell.toLowerCase().includes(filter.contains.toLowerCase())
                : cell.includes(filter.contains);
        }
        return true;
    });
}

// Faithful-enough Prisma stand-in: applies the actual where (in / contains /
// AND / OR) the service passes, then orderBy, then skip/take — so a fixture
// row is only "fetched" if the real query shape would return it.
function mockCandidateTable(rows: CandidateFixture[]) {
    return async (args: {
        where?: Record<string, unknown>;
        skip?: number;
        take?: number;
        orderBy?: Array<Record<string, string>>;
    }) => {
        const filtered = args.where
            ? rows.filter((row) => matchesWhereCondition(row, args.where as Record<string, unknown>))
            : [...rows];
        const orderBy = args.orderBy ?? [];
        const sorted = [...filtered].sort((a, b) => {
            for (const spec of orderBy) {
                const entry = Object.entries(spec)[0];
                if (!entry) continue;
                const [field, dir] = entry;
                const av = (a as unknown as Record<string, unknown>)[field];
                const bv = (b as unknown as Record<string, unknown>)[field];
                const cmp = av instanceof Date && bv instanceof Date
                    ? av.getTime() - bv.getTime()
                    : String(av ?? '').localeCompare(String(bv ?? ''));
                if (cmp !== 0) return dir === 'desc' ? -cmp : cmp;
            }
            return 0;
        });
        const skip = args.skip ?? 0;
        const take = args.take ?? sorted.length;
        return sorted.slice(skip, skip + take);
    };
}

function candidateRow(index: number, sourceLink: string | null, applyLink: string | null = null): CandidateFixture {
    const when = new Date(Date.UTC(2026, 0, 1, 0, 0, index));
    return {
        id: `cand-${String(index).padStart(3, '0')}`,
        sourceLink,
        applyLink,
        deletedAt: null,
        firstSeenAt: when,
        createdAt: when,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.rawOpportunity.findMany.mockResolvedValue([]);
    prismaMock.rawOpportunity.count.mockResolvedValue(0);
    prismaMock.resourceCollection.findMany.mockResolvedValue([]);
    prismaMock.resourceCollection.count.mockResolvedValue(0);
    prismaMock.opportunity.findMany.mockResolvedValue([]);
    prismaMock.opportunity.count.mockResolvedValue(0);
    prismaMock.opportunity.create.mockResolvedValue({ id: 'opp-draft-1' });
    prismaMock.rawOpportunity.create.mockImplementation(async (args: { data?: Record<string, unknown> }) => ({
        id: 'raw-share-123456',
        ...(args.data ?? {}),
    }));
    prismaMock.rawOpportunity.update.mockResolvedValue({ id: 'raw-share-123456' });
    prismaMock.ingestionSource.findFirst.mockResolvedValue({ id: 'source-crowdsourced' });
    prismaMock.ingestionSource.create.mockResolvedValue({ id: 'source-created' });
    prismaMock.$transaction.mockImplementation(
        async (cb: (tx: typeof txMock) => unknown) => cb(txMock)
    );
    txMock.rawOpportunity.create.mockImplementation(async (args: { data?: Record<string, unknown> }) => ({
        id: 'raw-share-123456',
        ...(args.data ?? {}),
    }));
    txMock.rawOpportunity.update.mockResolvedValue({ id: 'raw-share-123456' });
    txMock.opportunity.create.mockResolvedValue({ id: 'opp-draft-1' });
    h.notifyJobSubmission.mockResolvedValue(undefined);
});

afterEach(() => {
    vi.useRealTimers();
});

describe('getShares', () => {
    it('returns an empty first page with a zero approval rate when the user shared nothing', async () => {
        const result = await getShares(USER_ID, 1, 20);

        expect(result).toEqual({
            shares: [],
            resources: [],
            stats: { totalShared: 0, totalPublished: 0, approvalRate: 0 },
            total: 0,
            totalResources: 0,
            hasMore: false,
        });
        expect(prismaMock.rawOpportunity.findMany).toHaveBeenCalledWith({
            where: { createdByUserId: USER_ID },
            include: {
                mappedOpportunity: {
                    select: {
                        id: true,
                        title: true,
                        company: true,
                        status: true,
                        publishedAt: true,
                        expiredAt: true,
                        deletedAt: true,
                        deletionReason: true,
                        clicksCount: true,
                        savesCount: true,
                    },
                },
            },
            orderBy: { createdAt: 'desc' },
            skip: 0,
            take: 20,
        });
        expect(prismaMock.resourceCollection.findMany).toHaveBeenCalledWith({
            where: { addedByUserId: USER_ID },
            include: { items: true },
            orderBy: { createdAt: 'desc' },
            skip: 0,
            take: 20,
        });
        expect(prismaMock.opportunity.count).toHaveBeenCalledWith({
            where: {
                rawIngestions: { some: { createdByUserId: USER_ID } },
                status: 'PUBLISHED',
            },
        });
    });

    it('reports hasMore from the shares side and rounds the approval rate (2 of 5 published = 40)', async () => {
        const rows = [shareRow('a'), shareRow('b')];
        prismaMock.rawOpportunity.findMany.mockResolvedValue(rows);
        prismaMock.rawOpportunity.count.mockResolvedValue(5);
        prismaMock.resourceCollection.findMany.mockResolvedValue([{ id: 'res-1' }, { id: 'res-2' }]);
        prismaMock.resourceCollection.count.mockResolvedValue(2);
        prismaMock.opportunity.count.mockResolvedValue(2);

        const result = await getShares(USER_ID, 1, 2);

        expect(result.shares).toEqual(rows);
        expect(result.resources).toEqual([{ id: 'res-1' }, { id: 'res-2' }]);
        expect(result.stats).toEqual({ totalShared: 5, totalPublished: 2, approvalRate: 40 });
        expect(result.total).toBe(5);
        expect(result.totalResources).toBe(2);
        // 0 + 2 shares < 5 total, even though resources are exhausted.
        expect(result.hasMore).toBe(true);
    });

    it('reports hasMore from the resources side when shares are exhausted but resources are not', async () => {
        prismaMock.rawOpportunity.findMany.mockResolvedValue([shareRow('a'), shareRow('b')]);
        prismaMock.rawOpportunity.count.mockResolvedValue(2);
        prismaMock.resourceCollection.findMany.mockResolvedValue([{ id: 'res-1' }, { id: 'res-2' }]);
        prismaMock.resourceCollection.count.mockResolvedValue(5);
        prismaMock.opportunity.count.mockResolvedValue(0);

        const result = await getShares(USER_ID, 1, 2);

        expect(result.stats).toEqual({ totalShared: 2, totalPublished: 0, approvalRate: 0 });
        // 0 + 2 shares is NOT < 2 total, but 0 + 2 resources < 5 totalResources.
        expect(result.hasMore).toBe(true);
    });

    it('rounds 2 of 3 published to a 67 approval rate and reports no more pages at the end', async () => {
        prismaMock.rawOpportunity.findMany.mockResolvedValue([shareRow('a'), shareRow('b'), shareRow('c')]);
        prismaMock.rawOpportunity.count.mockResolvedValue(3);
        prismaMock.resourceCollection.count.mockResolvedValue(0);
        prismaMock.opportunity.count.mockResolvedValue(2);

        const result = await getShares(USER_ID, 1, 10);

        expect(result.stats).toEqual({ totalShared: 3, totalPublished: 2, approvalRate: 67 });
        expect(result.hasMore).toBe(false);
    });

    it('offsets both lists by (page - 1) * limit on a later page', async () => {
        await getShares(USER_ID, 3, 10);

        expect(prismaMock.rawOpportunity.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ skip: 20, take: 10 })
        );
        expect(prismaMock.resourceCollection.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ skip: 20, take: 10 })
        );
        expect(prismaMock.rawOpportunity.count).toHaveBeenCalledWith({
            where: { createdByUserId: USER_ID },
        });
        expect(prismaMock.resourceCollection.count).toHaveBeenCalledWith({
            where: { addedByUserId: USER_ID },
        });
    });

    // Fix: Bug 6 — approvalRate was unclamped (published can exceed shared
    // when counts come from different joins), so it could report > 100.
    it('clamps the approval rate to 100 when published exceeds shared', async () => {
        prismaMock.rawOpportunity.count.mockResolvedValue(5);
        prismaMock.opportunity.count.mockResolvedValue(7);

        const result = await getShares(USER_ID, 1, 10);

        expect(result.stats).toEqual({ totalShared: 5, totalPublished: 7, approvalRate: 100 });
    });

    // Fix: Bug 6 — page/limit were used raw, so a negative page produced a
    // negative Prisma skip. Mirror listRoomMembers: page >= 1, limit 1..50.
    it('clamps page to >= 1 and limit to 1..50 before computing skip/take', async () => {
        await getShares(USER_ID, 0, 999);

        expect(prismaMock.rawOpportunity.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ skip: 0, take: 50 })
        );
        expect(prismaMock.resourceCollection.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ skip: 0, take: 50 })
        );

        await getShares(USER_ID, -3, 0);

        expect(prismaMock.rawOpportunity.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ skip: 0, take: 1 })
        );
        expect(prismaMock.resourceCollection.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ skip: 0, take: 1 })
        );
    });
});

describe('createShare without a referral', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(FIXED_NOW);
    });

    it('stores the normalised URL, searches both links by alias, reuses the existing source and notifies Telegram', async () => {
        const result = await createShare(USER_ID, {
            url: 'https://example.com/jobs/abc?utm_source=news#apply',
        });

        expect(result).toMatchObject({ id: 'raw-share-123456' });
        // '/jobs/abc' carries no digits, so the only alias is the URL itself.
        const conditions = [
            { sourceLink: { in: ['https://example.com/jobs/abc'] } },
            { applyLink: { in: ['https://example.com/jobs/abc'] } },
        ];
        expect(prismaMock.opportunity.findMany).toHaveBeenCalledWith({
            where: { OR: conditions, deletedAt: null },
            orderBy: [{ firstSeenAt: 'asc' }, { id: 'asc' }],
            skip: 0,
            take: 25,
        });
        expect(prismaMock.rawOpportunity.findMany).toHaveBeenCalledWith({
            where: { OR: conditions },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            skip: 0,
            take: 25,
        });
        expect(prismaMock.ingestionSource.findFirst).toHaveBeenCalledWith({
            where: { name: 'Crowdsourced Links' },
        });
        expect(prismaMock.ingestionSource.create).not.toHaveBeenCalled();

        const data = createArgs().data as Record<string, unknown>;
        expect(data).toMatchObject({
            sourceId: 'source-crowdsourced',
            sourceLink: 'https://example.com/jobs/abc',
            status: 'FETCHED',
            reasonFlags: ['USER_CONTRIBUTED'],
            createdByUserId: USER_ID,
        });
        expect(data.rawPayload).toMatchObject({
            url: 'https://example.com/jobs/abc',
            originalUrl: 'https://example.com/jobs/abc?utm_source=news#apply',
            submittedAt: '2026-12-09T10:20:30.000Z',
        });
        expect((data.rawPayload as Record<string, unknown>).referral).toBeUndefined();

        expect(prismaMock.opportunity.create).not.toHaveBeenCalled();
        expect(prismaMock.rawOpportunity.update).not.toHaveBeenCalled();
        expect(h.notifyJobSubmission).toHaveBeenCalledTimes(1);
        expect(h.notifyJobSubmission).toHaveBeenCalledWith('https://example.com/jobs/abc', 'user:user-1');
    });

    // Fix: Bug 1 — data.rawUrl was silently ignored (only data.url was read),
    // so a rawUrl-only caller got a null-link share with no dedupe/Telegram.
    it('treats a rawUrl-only input exactly like url (normalisation, dedupe search, Telegram)', async () => {
        await createShare(USER_ID, {
            rawUrl: 'https://example.com/jobs/abc?utm_source=news#apply',
        });

        const conditions = [
            { sourceLink: { in: ['https://example.com/jobs/abc'] } },
            { applyLink: { in: ['https://example.com/jobs/abc'] } },
        ];
        expect(prismaMock.opportunity.findMany).toHaveBeenCalledWith({
            where: { OR: conditions, deletedAt: null },
            orderBy: [{ firstSeenAt: 'asc' }, { id: 'asc' }],
            skip: 0,
            take: 25,
        });
        expect(prismaMock.rawOpportunity.findMany).toHaveBeenCalledWith({
            where: { OR: conditions },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            skip: 0,
            take: 25,
        });

        const data = createArgs().data as Record<string, unknown>;
        expect(data).toMatchObject({
            sourceLink: 'https://example.com/jobs/abc',
            status: 'FETCHED',
            reasonFlags: ['USER_CONTRIBUTED'],
            createdByUserId: USER_ID,
        });
        expect(data.rawPayload).toMatchObject({
            url: 'https://example.com/jobs/abc',
            originalUrl: 'https://example.com/jobs/abc?utm_source=news#apply',
            submittedAt: '2026-12-09T10:20:30.000Z',
        });
        expect(h.notifyJobSubmission).toHaveBeenCalledTimes(1);
        expect(h.notifyJobSubmission).toHaveBeenCalledWith('https://example.com/jobs/abc', 'user:user-1');
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    // Fix: Bug 1 — precedence: an explicit url wins over rawUrl.
    it('prefers an explicit url over rawUrl when both are given', async () => {
        await createShare(USER_ID, {
            url: 'https://example.com/jobs/from-url',
            rawUrl: 'https://example.com/jobs/from-raw',
        });

        const data = createArgs().data as Record<string, unknown>;
        expect(data.sourceLink).toBe('https://example.com/jobs/from-url');
        expect(data.rawPayload).toMatchObject({
            url: 'https://example.com/jobs/from-url',
            originalUrl: 'https://example.com/jobs/from-url',
        });
        expect(h.notifyJobSubmission).toHaveBeenCalledWith('https://example.com/jobs/from-url', 'user:user-1');
    });

    it('skips duplicate checks, Telegram and the referral flag when neither url nor referral is given', async () => {
        await createShare(USER_ID, {});

        expect(prismaMock.opportunity.findMany).not.toHaveBeenCalled();
        expect(prismaMock.rawOpportunity.findMany).not.toHaveBeenCalled();
        expect(h.notifyJobSubmission).not.toHaveBeenCalled();

        const data = createArgs().data as Record<string, unknown>;
        expect(data.sourceLink).toBeNull();
        expect(data.reasonFlags).toEqual(['USER_CONTRIBUTED']);
        expect(data.rawPayload).toMatchObject({
            url: null,
            submittedAt: '2026-12-09T10:20:30.000Z',
        });
        expect((data.rawPayload as Record<string, unknown>).originalUrl).toBeUndefined();
    });

    it('creates the Crowdsourced Links source when it does not exist yet', async () => {
        prismaMock.ingestionSource.findFirst.mockResolvedValue(null);

        await createShare(USER_ID, { url: 'https://example.com/jobs/abc' });

        expect(prismaMock.ingestionSource.create).toHaveBeenCalledWith({
            data: {
                name: 'Crowdsourced Links',
                sourceType: 'CUSTOM',
                endpoint: 'Internal Submissions',
                defaultCategory: 'EMPLOYMENT',
            },
        });
        expect(createArgs().data).toMatchObject({ sourceId: 'source-created' });
    });
});

describe('createShare duplicate guards', () => {
    it('throws 409 when a live opportunity matches on applyLink after normalisation, before any write', async () => {
        prismaMock.opportunity.findMany.mockResolvedValue([
            { sourceLink: 'https://example.com/jobs/other999', applyLink: null },
            { sourceLink: null, applyLink: 'https://example.com/jobs/abc?utm_medium=email' },
        ]);

        await expect(createShare(USER_ID, { url: 'https://example.com/jobs/abc' })).rejects.toMatchObject({
            message: 'This opportunity is already live on FresherFlow',
            statusCode: 409,
        });
        expect(prismaMock.rawOpportunity.findMany).not.toHaveBeenCalled();
        expect(prismaMock.ingestionSource.findFirst).not.toHaveBeenCalled();
        expect(prismaMock.rawOpportunity.create).not.toHaveBeenCalled();
        expect(h.notifyJobSubmission).not.toHaveBeenCalled();
    });

    it('throws 409 when an in-review raw submission matches with a noisy alphanumeric suffix', async () => {
        prismaMock.rawOpportunity.findMany.mockResolvedValue([
            { sourceLink: 'https://example.com/jobs/abcXYZ123', applyLink: null },
        ]);

        await expect(createShare(USER_ID, { url: 'https://example.com/jobs/abc' })).rejects.toMatchObject({
            message: 'This link has already been submitted and is under review',
            statusCode: 409,
        });
        expect(prismaMock.opportunity.findMany).toHaveBeenCalledTimes(1);
        expect(prismaMock.ingestionSource.findFirst).not.toHaveBeenCalled();
        expect(prismaMock.rawOpportunity.create).not.toHaveBeenCalled();
        expect(h.notifyJobSubmission).not.toHaveBeenCalled();
    });

    it('throws 409 when an in-review raw submission matches only on applyLink', async () => {
        prismaMock.rawOpportunity.findMany.mockResolvedValue([
            { sourceLink: null, applyLink: 'https://example.com/jobs/abc?utm_campaign=launch' },
        ]);

        await expect(createShare(USER_ID, { url: 'https://example.com/jobs/abc' })).rejects.toMatchObject({
            message: 'This link has already been submitted and is under review',
            statusCode: 409,
        });
        expect(prismaMock.rawOpportunity.create).not.toHaveBeenCalled();
    });

    it('proceeds when every candidate is a different job', async () => {
        prismaMock.opportunity.findMany.mockResolvedValue([
            { sourceLink: 'https://example.com/jobs/other999', applyLink: 'https://example.com/jobs/zzz111' },
        ]);
        prismaMock.rawOpportunity.findMany.mockResolvedValue([
            { sourceLink: 'https://example.com/jobs/another222', applyLink: null },
        ]);

        await expect(createShare(USER_ID, { url: 'https://example.com/jobs/abc' })).resolves.toMatchObject({
            id: 'raw-share-123456',
        });
        expect(prismaMock.rawOpportunity.create).toHaveBeenCalledTimes(1);
        expect(h.notifyJobSubmission).toHaveBeenCalledTimes(1);
    });

    it('adds LinkedIn job-id contains conditions and stores the canonical LinkedIn URL', async () => {
        await createShare(USER_ID, {
            url: 'https://www.linkedin.com/jobs/view/123456789/?currentJobId=123456789&trackingId=abc',
        });

        const where = prismaMock.opportunity.findMany.mock.calls[0][0].where;
        expect(where.deletedAt).toBeNull();
        expect(where.OR).toHaveLength(6);
        expect(where.OR[0].sourceLink.in).toContain('https://www.linkedin.com/jobs/view/123456789');
        expect(where.OR[1].applyLink.in).toContain('https://www.linkedin.com/jobs/view/123456789');
        // Scoped branches (bare + slug view URLs, and collections/v2), not bare digits.
        expect(where.OR).toContainEqual({
            AND: [
                { sourceLink: { contains: 'linkedin.com/jobs/view/' } },
                { sourceLink: { contains: '123456789' } },
            ],
        });
        expect(where.OR).toContainEqual({
            AND: [
                { applyLink: { contains: 'linkedin.com/jobs/view/' } },
                { applyLink: { contains: '123456789' } },
            ],
        });
        expect(where.OR).toContainEqual({
            AND: [
                { sourceLink: { contains: 'linkedin.com/jobs/collections/v2/' } },
                { sourceLink: { contains: '123456789' } },
            ],
        });
        expect(where.OR).not.toContainEqual({ sourceLink: { contains: '123456789' } });
        expect(where.OR).not.toContainEqual({ applyLink: { contains: '123456789' } });
        expect(createArgs().data).toMatchObject({
            sourceLink: 'https://www.linkedin.com/jobs/view/123456789',
        });
        expect(h.notifyJobSubmission).toHaveBeenCalledWith(
            'https://www.linkedin.com/jobs/view/123456789',
            'user:user-1'
        );
    });

    it('adds Naukri job-id contains conditions and stores the canonical Naukri URL', async () => {
        await createShare(USER_ID, {
            url: 'https://www.naukri.com/job-listings-software-engineer-1234567890123?utm_source=google',
        });

        const where = prismaMock.opportunity.findMany.mock.calls[0][0].where;
        expect(where.OR).toHaveLength(4);
        expect(where.OR[0].sourceLink.in).toContain('https://www.naukri.com/job-listings-1234567890123');
        // Scoped to the naukri host carrying "-<id>" (bare and slug forms), not bare digits.
        expect(where.OR).toContainEqual({
            AND: [
                { sourceLink: { contains: 'naukri.com/' } },
                { sourceLink: { contains: '-1234567890123' } },
            ],
        });
        expect(where.OR).toContainEqual({
            AND: [
                { applyLink: { contains: 'naukri.com/' } },
                { applyLink: { contains: '-1234567890123' } },
            ],
        });
        expect(where.OR).not.toContainEqual({ sourceLink: { contains: '1234567890123' } });
        expect(createArgs().data).toMatchObject({
            sourceLink: 'https://www.naukri.com/job-listings-1234567890123',
        });
    });

    // Fix: Bug 1 — a rawUrl-only submission must hit the dedupe guards too.
    it('throws 409 for a rawUrl-only submission matching a live opportunity, before any write', async () => {
        prismaMock.opportunity.findMany.mockResolvedValue([
            { sourceLink: null, applyLink: 'https://example.com/jobs/abc?utm_medium=email' },
        ]);

        await expect(createShare(USER_ID, { rawUrl: 'https://example.com/jobs/abc' })).rejects.toMatchObject({
            message: 'This opportunity is already live on FresherFlow',
            statusCode: 409,
        });
        expect(prismaMock.rawOpportunity.create).not.toHaveBeenCalled();
        expect(h.notifyJobSubmission).not.toHaveBeenCalled();
    });

    // Fix: Bug 5 — loose contains-id prefilter candidates whose own extracted
    // platform id differs must not count as duplicates; post-filter decides.
    it('does not count unrelated candidates that only contain the LinkedIn id digits in path/query', async () => {
        prismaMock.opportunity.findMany.mockResolvedValue([
            { sourceLink: 'https://www.linkedin.com/jobs/view/987654321?currentJobId=123456789', applyLink: null },
            { sourceLink: 'https://example.com/jobs/123456789', applyLink: 'https://www.linkedin.com/jobs/view/555000111?ref=123456789' },
            { sourceLink: 'https://www.naukri.com/job-listings-9999999999999?ref=123456789', applyLink: null },
        ]);
        prismaMock.rawOpportunity.findMany.mockResolvedValue([
            { sourceLink: 'https://www.linkedin.com/jobs/view/222333444?currentJobId=123456789', applyLink: null },
        ]);

        await expect(
            createShare(USER_ID, { url: 'https://www.linkedin.com/jobs/view/123456789' })
        ).resolves.toMatchObject({ id: 'raw-share-123456' });
        expect(prismaMock.rawOpportunity.create).toHaveBeenCalledTimes(1);
        expect(h.notifyJobSubmission).toHaveBeenCalledTimes(1);
        expect(h.notifyJobSubmission).toHaveBeenCalledWith(
            'https://www.linkedin.com/jobs/view/123456789',
            'user:user-1'
        );
    });

    // Fix: Bug 5 — same extracted LinkedIn id behind different URL decoration
    // (bare host, tracking/currentJobId params) is still a true duplicate.
    it('still throws 409 when a candidate shares the extracted LinkedIn id behind different decoration', async () => {
        prismaMock.opportunity.findMany.mockResolvedValue([
            { sourceLink: 'https://linkedin.com/jobs/view/123456789/?currentJobId=999999&trackingId=xyz', applyLink: null },
        ]);

        await expect(
            createShare(USER_ID, { url: 'https://www.linkedin.com/jobs/view/123456789?utm_source=news' })
        ).rejects.toMatchObject({
            message: 'This opportunity is already live on FresherFlow',
            statusCode: 409,
        });
        expect(prismaMock.rawOpportunity.create).not.toHaveBeenCalled();
        expect(h.notifyJobSubmission).not.toHaveBeenCalled();
    });

    // Fix: Bug 5 — a slug-decorated Naukri candidate has no id immediately
    // after the job-listings prefix, so the extracted-id gate falls back to URL
    // equivalence (canonicalisation extracts the same trailing id).
    it('still throws 409 for a slug-decorated Naukri candidate with the same trailing id', async () => {
        prismaMock.opportunity.findMany.mockResolvedValue([
            { sourceLink: 'https://www.naukri.com/job-listings-software-engineer-1234567890123?utm_source=google', applyLink: null },
        ]);

        await expect(
            createShare(USER_ID, { url: 'https://www.naukri.com/job-listings-1234567890123' })
        ).rejects.toMatchObject({
            message: 'This opportunity is already live on FresherFlow',
            statusCode: 409,
        });
        expect(prismaMock.rawOpportunity.create).not.toHaveBeenCalled();
        expect(h.notifyJobSubmission).not.toHaveBeenCalled();
    });

    // Window-overflow regression: 25 older unrelated rows contain the submitted
    // LinkedIn id digits in their query (currentJobId) under a different job id,
    // filling the first take:25 window; the true duplicate sits at row 26.
    // Pre-fix the single unordered take:25 never fetches it, so a second share
    // is created. The service must page (deterministically) until it finds it.
    it('window-overflow: still throws 409 when 25 unrelated contains-rows fill the first page and the duplicate is beyond them (opportunity)', async () => {
        const unrelated = Array.from({ length: 25 }, (_, i) =>
            candidateRow(i, `https://www.linkedin.com/jobs/view/9000000${100 + i}?currentJobId=123456789`));
        const duplicate = candidateRow(25, 'https://linkedin.com/jobs/view/123456789/?currentJobId=999999');
        prismaMock.opportunity.findMany.mockImplementation(mockCandidateTable([...unrelated, duplicate]));

        await expect(
            createShare(USER_ID, { url: 'https://www.linkedin.com/jobs/view/123456789' })
        ).rejects.toMatchObject({
            message: 'This opportunity is already live on FresherFlow',
            statusCode: 409,
        });
        expect(prismaMock.rawOpportunity.create).not.toHaveBeenCalled();
        expect(h.notifyJobSubmission).not.toHaveBeenCalled();
        const oppCalls = prismaMock.opportunity.findMany.mock.calls.map((c) => c[0]);
        expect(oppCalls.map((c: { skip?: number }) => c.skip)).toEqual([0, 25]);
        expect(oppCalls.every((c: { take?: number }) => c.take === 25)).toBe(true);
        expect(oppCalls.every((c: { orderBy?: unknown }) =>
            JSON.stringify(c.orderBy) === JSON.stringify([{ firstSeenAt: 'asc' }, { id: 'asc' }]))).toBe(true);
    });

    // Same overflow on the raw-contribution side: the duplicate is a raw row
    // beyond a full first window of unrelated contains-rows.
    it('window-overflow: still throws 409 when the true raw duplicate is beyond 25 unrelated contains-rows (raw)', async () => {
        const unrelated = Array.from({ length: 25 }, (_, i) =>
            candidateRow(i, `https://www.linkedin.com/jobs/view/8000000${100 + i}?currentJobId=123456789`));
        const duplicate = candidateRow(25, 'https://www.linkedin.com/jobs/view/123456789?utm_source=news');
        prismaMock.rawOpportunity.findMany.mockImplementation(mockCandidateTable([...unrelated, duplicate]));

        await expect(
            createShare(USER_ID, { url: 'https://www.linkedin.com/jobs/view/123456789' })
        ).rejects.toMatchObject({
            message: 'This link has already been submitted and is under review',
            statusCode: 409,
        });
        expect(prismaMock.rawOpportunity.create).not.toHaveBeenCalled();
        expect(h.notifyJobSubmission).not.toHaveBeenCalled();
        const rawCalls = prismaMock.rawOpportunity.findMany.mock.calls.map((c) => c[0]);
        expect(rawCalls.map((c: { skip?: number }) => c.skip)).toEqual([0, 25]);
        expect(rawCalls.every((c: { orderBy?: unknown }) =>
            JSON.stringify(c.orderBy) === JSON.stringify([{ createdAt: 'asc' }, { id: 'asc' }]))).toBe(true);
    });

    // Bounded paging: with an endless stream of full unrelated pages the
    // opportunity scan must stop at its cap (8 pages x 25 = 200 rows) and the
    // share must still proceed — never fetch unboundedly.
    it('bounds candidate paging at 200 rows per query and proceeds when no duplicate is within the cap', async () => {
        let opportunityRowsFetched = 0;
        prismaMock.opportunity.findMany.mockImplementation(async (args: { skip?: number; take?: number }) => {
            const skip = args.skip ?? 0;
            opportunityRowsFetched += 25;
            return Array.from({ length: 25 }, (_, i) =>
                candidateRow(skip + i, `https://www.linkedin.com/jobs/view/7000000${skip + i}?currentJobId=123456789`));
        });

        await expect(
            createShare(USER_ID, { url: 'https://www.linkedin.com/jobs/view/123456789' })
        ).resolves.toMatchObject({ id: 'raw-share-123456' });

        expect(prismaMock.rawOpportunity.create).toHaveBeenCalledTimes(1);
        expect(opportunityRowsFetched).toBe(200);
        const oppCalls = prismaMock.opportunity.findMany.mock.calls.map((c) => c[0]);
        expect(oppCalls).toHaveLength(8);
        expect(oppCalls.map((c: { skip?: number }) => c.skip)).toEqual([0, 25, 50, 75, 100, 125, 150, 175]);
    });

    // Narrowing preservation guard (filtering DB, not a stubbed page): the
    // scoped branches must still fetch slug-decorated candidates that only
    // match via the URL-equivalence fallback — an exact-segment-only query
    // would miss both of these.
    it('narrowed query still fetches slug-decorated LinkedIn and Naukri duplicates', async () => {
        prismaMock.opportunity.findMany.mockImplementation(mockCandidateTable([
            candidateRow(0, 'https://www.linkedin.com/jobs/view/software-engineer-123456789?trk=public'),
        ]));
        await expect(
            createShare(USER_ID, { url: 'https://www.linkedin.com/jobs/view/123456789' })
        ).rejects.toMatchObject({ statusCode: 409 });

        vi.clearAllMocks();
        prismaMock.opportunity.findMany.mockImplementation(mockCandidateTable([
            candidateRow(0, 'https://www.naukri.com/job-listings-software-engineer-1234567890123?utm_source=google'),
        ]));
        await expect(
            createShare(USER_ID, { url: 'https://www.naukri.com/job-listings-1234567890123' })
        ).rejects.toMatchObject({ statusCode: 409 });
    });
});

describe('createShare ingestion source resolution', () => {
    it('re-reads the source when create loses a race to a concurrent creator', async () => {
        prismaMock.ingestionSource.findFirst
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce({ id: 'source-after-race' });
        prismaMock.ingestionSource.create.mockRejectedValue(new Error('Unique constraint failed'));

        await expect(createShare(USER_ID, { url: 'https://example.com/jobs/abc' })).resolves.toMatchObject({
            id: 'raw-share-123456',
        });
        expect(prismaMock.ingestionSource.findFirst).toHaveBeenCalledTimes(2);
        expect(prismaMock.ingestionSource.create).toHaveBeenCalledTimes(1);
        expect(createArgs().data).toMatchObject({ sourceId: 'source-after-race' });
    });

    it('throws 500 and writes nothing when the source still cannot be resolved after a failed create', async () => {
        prismaMock.ingestionSource.findFirst.mockResolvedValue(null);
        prismaMock.ingestionSource.create.mockRejectedValue(new Error('database unavailable'));

        await expect(createShare(USER_ID, { url: 'https://example.com/jobs/abc' })).rejects.toMatchObject({
            message: 'Could not resolve ingestion source',
            statusCode: 500,
        });
        expect(prismaMock.ingestionSource.findFirst).toHaveBeenCalledTimes(2);
        expect(prismaMock.rawOpportunity.create).not.toHaveBeenCalled();
        expect(h.notifyJobSubmission).not.toHaveBeenCalled();
    });
});

describe('createShare with a referral', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(FIXED_NOW);
    });

    it('creates a DRAFT opportunity, links the raw row to it, and notifies Telegram with the company', async () => {
        const referral = {
            title: 'Senior Backend Engineer',
            company: 'Acme Corp',
            description: 'Build APIs with Node',
            contact: 'hr@acme.example',
            companyUrl: 'https://acme.example/careers',
            eligibleBatches: '2026, 2027',
        };

        const result = await createShare(USER_ID, { referral });

        // The return value is the raw share, not the DRAFT opportunity.
        expect(result).toMatchObject({ id: 'raw-share-123456', sourceLink: null });

        // Fix: Bug 2 — all three referral writes run inside one $transaction
        // on the tx client, in raw-create -> DRAFT-create -> link-back order;
        // nothing is written through the outer client.
        expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
        expect(prismaMock.rawOpportunity.create).not.toHaveBeenCalled();
        expect(prismaMock.opportunity.create).not.toHaveBeenCalled();
        expect(prismaMock.rawOpportunity.update).not.toHaveBeenCalled();
        expect(txMock.rawOpportunity.create.mock.invocationCallOrder[0])
            .toBeLessThan(txMock.opportunity.create.mock.invocationCallOrder[0]);
        expect(txMock.opportunity.create.mock.invocationCallOrder[0])
            .toBeLessThan(txMock.rawOpportunity.update.mock.invocationCallOrder[0]);

        const data = txCreateArgs().data as Record<string, unknown>;
        expect(data).toMatchObject({ sourceLink: null, reasonFlags: ['USER_REFERRAL'] });
        expect(data.rawPayload).toMatchObject({ url: null, referral });
        expect(prismaMock.opportunity.findMany).not.toHaveBeenCalled();
        expect(prismaMock.rawOpportunity.findMany).not.toHaveBeenCalled();

        expect(txMock.opportunity.create).toHaveBeenCalledWith({
            data: {
                slug: 'senior-backend-engineer-at-acme-corp-123456',
                title: 'Senior Backend Engineer',
                company: 'Acme Corp',
                category: 'EMPLOYMENT',
                status: 'DRAFT',
                description: 'Build APIs with Node',
                applyLink: 'hr@acme.example',
                sourceLink: 'https://acme.example/careers',
                postedByUserId: USER_ID,
                sharesCount: 1,
                notesHighlights: 'Eligible Batches: 2026, 2027',
            },
        });
        expect(txMock.rawOpportunity.update).toHaveBeenCalledWith({
            where: { id: 'raw-share-123456' },
            data: { status: 'DRAFT_CREATED', mappedOpportunityId: 'opp-draft-1' },
        });
        expect(h.notifyJobSubmission).toHaveBeenCalledTimes(1);
        expect(h.notifyJobSubmission).toHaveBeenCalledWith('REFERRAL: Acme Corp', 'user:user-1');
    });

    it('falls back to New Referral / Unknown Company and nulls when the referral is empty', async () => {
        // Fix: Bug 3 — empty company must resolve to Unknown Company in the
        // DRAFT and in the Telegram text (was 'REFERRAL: undefined').
        await createShare(USER_ID, { referral: { company: '' } });

        expect(txMock.opportunity.create).toHaveBeenCalledWith({
            data: {
                slug: 'new-referral-at-unknown-company-123456',
                title: 'New Referral',
                company: 'Unknown Company',
                category: 'EMPLOYMENT',
                status: 'DRAFT',
                description: null,
                applyLink: null,
                sourceLink: null,
                postedByUserId: USER_ID,
                sharesCount: 1,
                notesHighlights: null,
            },
        });
        expect(txMock.rawOpportunity.update).toHaveBeenCalledWith({
            where: { id: 'raw-share-123456' },
            data: { status: 'DRAFT_CREATED', mappedOpportunityId: 'opp-draft-1' },
        });
        expect(h.notifyJobSubmission).toHaveBeenCalledTimes(1);
        expect(h.notifyJobSubmission).toHaveBeenCalledWith('REFERRAL: Unknown Company', 'user:user-1');
    });

    it('notifies with the URL, not the referral company, when both are given', async () => {
        await createShare(USER_ID, {
            url: 'https://example.com/jobs/abc',
            referral: { company: 'Acme Corp', title: 'Engineer' },
        });

        expect(txMock.opportunity.create).toHaveBeenCalledTimes(1);
        expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
        expect(h.notifyJobSubmission).toHaveBeenCalledTimes(1);
        expect(h.notifyJobSubmission).toHaveBeenCalledWith('https://example.com/jobs/abc', 'user:user-1');
    });

    // Fix: Bug 2 — a mid-chain failure inside the transaction must leave no
    // persisted raw row (no outer writes at all), propagate the error, and
    // send no Telegram notification.
    it('propagates a DRAFT-create failure from inside the transaction with no outer writes and no Telegram', async () => {
        txMock.opportunity.create.mockRejectedValue(new Error('slug conflict'));

        await expect(createShare(USER_ID, {
            referral: { title: 'Senior Backend Engineer', company: 'Acme Corp' },
        })).rejects.toThrow('slug conflict');

        expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
        expect(txMock.rawOpportunity.create).toHaveBeenCalledTimes(1);
        expect(txMock.rawOpportunity.create.mock.invocationCallOrder[0])
            .toBeLessThan(txMock.opportunity.create.mock.invocationCallOrder[0]);
        expect(txMock.rawOpportunity.update).not.toHaveBeenCalled();
        expect(prismaMock.rawOpportunity.create).not.toHaveBeenCalled();
        expect(prismaMock.opportunity.create).not.toHaveBeenCalled();
        expect(prismaMock.rawOpportunity.update).not.toHaveBeenCalled();
        expect(h.notifyJobSubmission).not.toHaveBeenCalled();
    });

    // Fix: Bug 4 — punctuation in title/company must not survive into the
    // slug (parentheses) nor create a trailing hyphen / double hyphen.
    it('builds a clean single-hyphen slug from punctuated title and company', async () => {
        await createShare(USER_ID, {
            referral: { title: 'Senior Backend Engineer (Backend)', company: 'Acme Corp.' },
        });

        expect(txMock.opportunity.create).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({
                slug: 'senior-backend-engineer-backend-at-acme-corp-123456',
            }),
        }));
    });
});
