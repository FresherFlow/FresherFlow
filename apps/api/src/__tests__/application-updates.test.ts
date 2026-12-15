import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Direct-service slice of applicationUpdates.service.ts (+ the
 * validateEvidenceUrl helper it delegates to), previously at 0% lines
 * (isolated probe via community.test.ts, which never loads this module:
 * 0/19 lines, 0/9 branches, 0/5 functions).
 *
 * Seam: the public exports observed at the mocked Prisma boundary, with
 * the real resolveOpportunity / author-mapping helpers from ./shared and
 * the real validateEvidenceUrl. Expected values are independent literals.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        opportunity: {
            findFirst: vi.fn(),
        },
        applicationUpdate: {
            findMany: vi.fn(),
            count: vi.fn(),
            groupBy: vi.fn(),
            create: vi.fn(),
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

import {
    createApplicationUpdate,
    getApplicationUpdateSummary,
    listApplicationUpdates,
} from '../infrastructure/services/community/applicationUpdates.service';
import { validateEvidenceUrl } from '../infrastructure/services/community/evidence';

const { prismaMock } = h;

const OPP_ID = 'opp-canonical-1';
const CREATED = new Date('2026-01-02T03:04:05.000Z');

const POST_USER_SELECT = {
    id: true,
    fullName: true,
    username: true,
    profile: { select: { avatarUrl: true } },
};

function authorRow(id: string, avatarUrl: string | null = null) {
    return { id, fullName: 'Name ' + id, username: 'user_' + id, profile: { avatarUrl } };
}

function updateRow(overrides: Record<string, unknown> = {}) {
    return {
        id: 'upd-1',
        opportunityId: OPP_ID,
        authorId: 'user-2',
        status: 'APPLIED',
        description: 'Applied via portal',
        evidenceUrl: null,
        createdAt: CREATED,
        author: authorRow('user-2', 'https://example.com/a.png'),
        ...overrides,
    };
}

function resolveOpp() {
    prismaMock.opportunity.findFirst.mockResolvedValue({ id: OPP_ID, slug: 'acme-backend' });
}

beforeEach(() => {
    vi.clearAllMocks();
    resolveOpp();
    prismaMock.applicationUpdate.findMany.mockResolvedValue([]);
    prismaMock.applicationUpdate.count.mockResolvedValue(0);
    prismaMock.applicationUpdate.groupBy.mockResolvedValue([]);
    prismaMock.applicationUpdate.create.mockResolvedValue({
        ...updateRow(),
        author: authorRow('user-2', 'https://example.com/a.png'),
        opportunity: { id: OPP_ID, slug: 'acme-backend', title: 'Backend Intern', company: 'Acme' },
    });
});

describe('listApplicationUpdates', () => {
    it('resolves a slug to the canonical id, pages newest-first, and maps authors', async () => {
        prismaMock.applicationUpdate.findMany.mockResolvedValue([
            updateRow(),
            updateRow({ id: 'upd-2', author: { ...authorRow('user-7'), profile: null } }),
        ]);
        prismaMock.applicationUpdate.count.mockResolvedValue(25);

        const result = await listApplicationUpdates('acme-backend', { page: 2, limit: 10 });

        expect(prismaMock.opportunity.findFirst).toHaveBeenCalledWith({
            where: { OR: [{ slug: 'acme-backend' }, { id: 'acme-backend' }], deletedAt: null },
            select: { id: true, slug: true, title: true, company: true, postedByUserId: true },
        });
        const arg = prismaMock.applicationUpdate.findMany.mock.calls[0][0];
        expect(arg.where).toEqual({ opportunityId: OPP_ID });
        expect(arg.orderBy).toEqual({ createdAt: 'desc' });
        expect(arg.skip).toBe(10);
        expect(arg.take).toBe(10);
        expect(arg.include.author).toEqual({ select: POST_USER_SELECT });
        expect(prismaMock.applicationUpdate.count).toHaveBeenCalledWith({ where: { opportunityId: OPP_ID } });

        expect(result).toMatchObject({ total: 25, page: 2, limit: 10, hasMore: true });
        expect(result.updates[0].author).toEqual({
            id: 'user-2',
            fullName: 'Name user-2',
            username: 'user_user-2',
            avatarUrl: 'https://example.com/a.png',
        });
        expect(result.updates[1].author.avatarUrl).toBeNull();
    });

    it('defaults page 1 / limit 20 and clamps limit into [1, 50]', async () => {
        await listApplicationUpdates(OPP_ID);
        let arg = prismaMock.applicationUpdate.findMany.mock.calls[0][0];
        expect(arg.skip).toBe(0);
        expect(arg.take).toBe(20);

        vi.clearAllMocks();
        resolveOpp();
        prismaMock.applicationUpdate.findMany.mockResolvedValue([]);
        prismaMock.applicationUpdate.count.mockResolvedValue(0);

        await listApplicationUpdates(OPP_ID, { page: 1, limit: 500 });
        arg = prismaMock.applicationUpdate.findMany.mock.calls[0][0];
        expect(arg.take).toBe(50);

        vi.clearAllMocks();
        resolveOpp();
        prismaMock.applicationUpdate.findMany.mockResolvedValue([]);
        prismaMock.applicationUpdate.count.mockResolvedValue(0);

        await listApplicationUpdates(OPP_ID, { page: 1, limit: 0 });
        arg = prismaMock.applicationUpdate.findMany.mock.calls[0][0];
        expect(arg.take).toBe(1);
    });

    it('Fix: clamps page to at least 1 so skip is never negative', async () => {
        await listApplicationUpdates(OPP_ID, { page: 0, limit: 20 });
        expect(prismaMock.applicationUpdate.findMany.mock.calls[0][0].skip).toBe(0);

        vi.clearAllMocks();
        resolveOpp();
        prismaMock.applicationUpdate.findMany.mockResolvedValue([]);
        prismaMock.applicationUpdate.count.mockResolvedValue(0);

        await listApplicationUpdates(OPP_ID, { page: -3, limit: 20 });
        expect(prismaMock.applicationUpdate.findMany.mock.calls[0][0].skip).toBe(0);
    });

    it('hasMore is false at the exact page*limit === total boundary', async () => {
        prismaMock.applicationUpdate.count.mockResolvedValue(20);

        const result = await listApplicationUpdates(OPP_ID, { page: 1, limit: 20 });

        expect(result.hasMore).toBe(false);
        expect(result.total).toBe(20);
    });

    it('propagates the 404 when the opportunity slug-or-id does not resolve', async () => {
        prismaMock.opportunity.findFirst.mockResolvedValue(null);

        await expect(listApplicationUpdates('no-such-job')).rejects.toMatchObject({
            message: 'Opportunity not found',
            statusCode: 404,
        });
        expect(prismaMock.applicationUpdate.findMany).not.toHaveBeenCalled();
    });

    it('rescues a drifted slug by its UUID-head suffix', async () => {
        prismaMock.opportunity.findFirst
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce({ id: OPP_ID, slug: 'acme-backend' });

        await listApplicationUpdates('acme-backend-a1b2c3');

        expect(prismaMock.opportunity.findFirst).toHaveBeenCalledTimes(2);
        expect(prismaMock.opportunity.findFirst.mock.calls[1][0].where).toEqual({
            id: { startsWith: 'a1b2c3' },
            deletedAt: null,
        });
        expect(prismaMock.applicationUpdate.findMany.mock.calls[0][0].where).toEqual({ opportunityId: OPP_ID });
    });
});

describe('getApplicationUpdateSummary', () => {
    it('sums groupBy counts into total and byStatus', async () => {
        prismaMock.applicationUpdate.groupBy.mockResolvedValue([
            { status: 'APPLIED', _count: { _all: 12 } },
            { status: 'SELECTED', _count: { _all: 2 } },
        ]);

        const result = await getApplicationUpdateSummary(OPP_ID);

        expect(prismaMock.applicationUpdate.groupBy).toHaveBeenCalledWith({
            by: ['status'],
            where: { opportunityId: OPP_ID },
            _count: { _all: true },
        });
        expect(result).toEqual({ total: 14, byStatus: { APPLIED: 12, SELECTED: 2 } });
    });

    it('returns total 0 and an empty byStatus when there are no updates', async () => {
        prismaMock.applicationUpdate.groupBy.mockResolvedValue([]);

        await expect(getApplicationUpdateSummary(OPP_ID)).resolves.toEqual({ total: 0, byStatus: {} });
    });
});

describe('createApplicationUpdate', () => {
    it('creates with canonical opportunity id, trimmed description, and mapped author', async () => {
        const result = await createApplicationUpdate({
            authorId: 'user-2',
            opportunityId: 'acme-backend',
            status: 'INTERVIEW_SCHEDULED',
            description: '  Interview on Friday  ',
            evidenceUrl: 'https://example.com/email.pdf',
        });

        expect(prismaMock.applicationUpdate.create).toHaveBeenCalledWith({
            data: {
                opportunityId: OPP_ID,
                authorId: 'user-2',
                status: 'INTERVIEW_SCHEDULED',
                description: 'Interview on Friday',
                evidenceUrl: 'https://example.com/email.pdf',
            },
            include: {
                author: { select: POST_USER_SELECT },
                opportunity: { select: { id: true, slug: true, title: true, company: true } },
            },
        });
        expect(result.author).toEqual({
            id: 'user-2',
            fullName: 'Name user-2',
            username: 'user_user-2',
            avatarUrl: 'https://example.com/a.png',
        });
        expect(result.opportunity).toEqual({
            id: OPP_ID,
            slug: 'acme-backend',
            title: 'Backend Intern',
            company: 'Acme',
        });
    });

    it('stores null description/evidenceUrl when omitted or whitespace-only', async () => {
        await createApplicationUpdate({
            authorId: 'user-2',
            opportunityId: OPP_ID,
            status: 'APPLIED',
            description: '   ',
            evidenceUrl: '   ',
        });

        const data = prismaMock.applicationUpdate.create.mock.calls[0][0].data;
        expect(data.description).toBeNull();
        expect(data.evidenceUrl).toBeNull();
        expect(prismaMock.opportunity.findFirst).toHaveBeenCalledTimes(1);
    });

    it('rejects a non-https evidence URL with 400 and creates nothing', async () => {
        await expect(
            createApplicationUpdate({
                authorId: 'user-2',
                opportunityId: OPP_ID,
                status: 'APPLIED',
                evidenceUrl: 'http://example.com/email.pdf',
            }),
        ).rejects.toMatchObject({ message: 'Evidence URL must use https', statusCode: 400 });
        expect(prismaMock.applicationUpdate.create).not.toHaveBeenCalled();
    });

    it('rejects an unknown opportunity with 404 before validating evidence', async () => {
        prismaMock.opportunity.findFirst.mockResolvedValue(null);

        await expect(
            createApplicationUpdate({
                authorId: 'user-2',
                opportunityId: 'no-such-job',
                status: 'APPLIED',
                evidenceUrl: 'http://example.com/email.pdf',
            }),
        ).rejects.toMatchObject({ message: 'Opportunity not found', statusCode: 404 });
        expect(prismaMock.applicationUpdate.create).not.toHaveBeenCalled();
    });
});

describe('validateEvidenceUrl (via createApplicationUpdate and direct)', () => {
    it('normalizes scheme/host casing and surrounding whitespace', () => {
        expect(validateEvidenceUrl('  HTTPS://EXAMPLE.com/Path/File.PDF  ')).toBe('https://example.com/Path/File.PDF');
    });

    it('rejects empty and whitespace-only input as required', () => {
        expect(() => validateEvidenceUrl('')).toThrow(
            expect.objectContaining({ message: 'Evidence URL is required', statusCode: 400 }),
        );
        expect(() => validateEvidenceUrl('   ')).toThrow(
            expect.objectContaining({ message: 'Evidence URL is required', statusCode: 400 }),
        );
    });

    it('rejects a non-URL string', () => {
        expect(() => validateEvidenceUrl('not a url')).toThrow(
            expect.objectContaining({ message: 'Evidence URL must be a valid URL', statusCode: 400 }),
        );
    });

    it('rejects hosts without a dot', () => {
        expect(() => validateEvidenceUrl('https://localhost/email.pdf')).toThrow(
            expect.objectContaining({ message: 'Evidence URL has an invalid host', statusCode: 400 }),
        );
    });

    it('accepts exactly 2000 characters and rejects 2001', () => {
        const prefix = 'https://example.com/';
        const atLimit = prefix + 'a'.repeat(2000 - prefix.length);
        expect(atLimit).toHaveLength(2000);
        expect(validateEvidenceUrl(atLimit)).toBe(atLimit);

        const overLimit = prefix + 'a'.repeat(2001 - prefix.length);
        expect(() => validateEvidenceUrl(overLimit)).toThrow(
            expect.objectContaining({ message: 'Evidence URL too long', statusCode: 400 }),
        );
    });
});