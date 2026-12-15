import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Direct-service slice of fresherNeedsSalaryReports.service.ts, complementing
 * the HTTP-level coverage in fresherNeeds.test.ts.
 *
 * Before this suite (serial coverage run, --no-file-parallelism):
 *   fresherNeedsSalaryReports.service.ts  lines 86.2% (25/29).
 * The route suite only exercises company-filtered listing, create without an
 * opportunity link, and helpful toggle on/off. Uncovered here: the
 * opportunityId resolution + 404 in createSalaryReport, role/city/batch
 * filters, the currentUserId helpfulMarks probe and markedHelpful tri-state,
 * empty-set stats nulls, the salary-report not-found 404, self-helpful
 * (no notification), and the toggle-off count floor at 0.
 *
 * Seam: the public exports observed at the mocked Prisma boundary
 * (infrastructure/database/prisma), exactly as in
 * fresherNeedsReferrals.test.ts. Expected values are independent literals.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        salaryReport: {
            count: vi.fn(),
            findMany: vi.fn(),
            create: vi.fn(),
            findUnique: vi.fn(),
            update: vi.fn(),
            updateMany: vi.fn(),
        },
        salaryReportHelpful: {
            findUnique: vi.fn(),
            create: vi.fn(),
            delete: vi.fn(),
        },
        opportunity: {
            findFirst: vi.fn(),
        },
        notification: {
            create: vi.fn(),
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        $transaction: vi.fn() as any,
    };
    prismaMock.$transaction.mockImplementation(async (arg: unknown) =>
        Array.isArray(arg) ? Promise.all(arg as Array<unknown>) : Promise.resolve(arg),
    );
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
    createSalaryReport,
    listSalaryReports,
    markSalaryReportHelpful,
} from '../infrastructure/services/community/fresherNeedsSalaryReports.service';

const { prismaMock } = h;

const REPORT_ID = 'sr-1';
const AUTHOR_ID = 'user-2';
const USER_ID = 'user-1';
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

function mappedAuthor(id: string, avatarUrl: string | null = null) {
    return { id, fullName: 'Name ' + id, username: 'user_' + id, avatarUrl };
}

function reportRow(overrides: Record<string, unknown> = {}) {
    return {
        id: REPORT_ID,
        opportunityId: 'opp-9',
        company: 'TCS',
        role: 'Ninja',
        batch: 2026,
        city: 'Chennai',
        reportType: 'OFFER',
        ctcFixed: 350,
        ctcVariable: 50,
        ctcTotal: 400,
        inHandMonthly: 25000,
        joinBonus: null,
        bondMonths: 12,
        notes: 'total comp',
        helpfulCount: 3,
        createdAt: CREATED,
        author: authorRow(AUTHOR_ID, 'https://example.com/a.png'),
        opportunity: { id: 'opp-9', slug: 'tcs-ninja', title: 'TCS Ninja' },
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.$transaction.mockImplementation(async (arg: unknown) =>
        Array.isArray(arg) ? Promise.all(arg as Array<unknown>) : Promise.resolve(arg),
    );
    prismaMock.salaryReport.count.mockResolvedValue(0);
    prismaMock.salaryReport.findMany.mockResolvedValue([]);
    prismaMock.salaryReport.create.mockResolvedValue(reportRow());
    prismaMock.salaryReport.findUnique.mockResolvedValue(null);
    prismaMock.salaryReport.update.mockResolvedValue({});
    prismaMock.salaryReport.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.salaryReportHelpful.findUnique.mockResolvedValue(null);
    prismaMock.salaryReportHelpful.create.mockResolvedValue({ id: 'h-new' });
    prismaMock.salaryReportHelpful.delete.mockResolvedValue({ id: 'h-1' });
    prismaMock.opportunity.findFirst.mockResolvedValue(null);
    prismaMock.notification.create.mockResolvedValue({ id: 'notif-1' });
});

describe('listSalaryReports filters and paging', () => {
    it('builds the full where from company/role/city/batch and pages by skip/take', async () => {
        prismaMock.salaryReport.count.mockResolvedValue(25);
        prismaMock.salaryReport.findMany.mockResolvedValue([reportRow()]);

        const result = await listSalaryReports({
            page: 2,
            limit: 10,
            company: 'TCS',
            role: 'Ninja',
            city: 'Chennai',
            batch: 2026,
        });

        const expectedWhere = {
            status: 'ACTIVE',
            company: { equals: 'TCS', mode: 'insensitive' },
            role: { contains: 'Ninja', mode: 'insensitive' },
            city: { equals: 'Chennai', mode: 'insensitive' },
            batch: 2026,
        };
        expect(prismaMock.salaryReport.count).toHaveBeenCalledWith({ where: expectedWhere });
        const arg = prismaMock.salaryReport.findMany.mock.calls[0][0];
        expect(arg.where).toEqual(expectedWhere);
        expect(arg.orderBy).toEqual({ createdAt: 'desc' });
        expect(arg.skip).toBe(10);
        expect(arg.take).toBe(10);
        expect(arg.include.author).toEqual({ select: POST_USER_SELECT });
        expect(arg.include.opportunity).toEqual({ select: { id: true, slug: true, title: true } });
        expect(arg.include).not.toHaveProperty('helpfulMarks');
        expect(result).toMatchObject({ total: 25, page: 2, limit: 10, hasMore: true });
    });

    it('omits every optional filter when none are supplied', async () => {
        await listSalaryReports({ page: 1, limit: 20 });

        expect(prismaMock.salaryReport.count).toHaveBeenCalledWith({ where: { status: 'ACTIVE' } });
        const arg = prismaMock.salaryReport.findMany.mock.calls[0][0];
        expect(arg.skip).toBe(0);
        expect(arg.take).toBe(20);
    });

    it('hasMore is false when page*limit exactly reaches total', async () => {
        prismaMock.salaryReport.count.mockResolvedValue(20);
        prismaMock.salaryReport.findMany.mockResolvedValue([reportRow()]);

        const result = await listSalaryReports({ page: 2, limit: 10 });

        expect(result.hasMore).toBe(false);
    });
});

describe('listSalaryReports item mapping and markedHelpful', () => {
    it('maps a row to the item shape with ISO createdAt, mapped author, and opportunity', async () => {
        prismaMock.salaryReport.findMany.mockResolvedValue([
            reportRow({
                author: { ...authorRow('user-7'), profile: null },
                opportunity: null,
            }),
        ]);

        const result = await listSalaryReports({ page: 1, limit: 20 });

        expect(result.reports[0]).toEqual({
            id: REPORT_ID,
            opportunityId: 'opp-9',
            company: 'TCS',
            role: 'Ninja',
            batch: 2026,
            city: 'Chennai',
            reportType: 'OFFER',
            ctcFixed: 350,
            ctcVariable: 50,
            ctcTotal: 400,
            inHandMonthly: 25000,
            joinBonus: null,
            bondMonths: 12,
            notes: 'total comp',
            helpfulCount: 3,
            createdAt: '2026-01-02T03:04:05.000Z',
            author: mappedAuthor('user-7'),
            opportunity: null,
            markedHelpful: undefined,
        });
    });

    it('scopes the helpfulMarks probe to the viewer and marks rows they marked helpful', async () => {
        prismaMock.salaryReport.findMany.mockResolvedValue([
            reportRow({ helpfulMarks: [{ userId: USER_ID }] }),
            reportRow({ id: 'sr-2', helpfulMarks: [] }),
            // Row predates the probe field: absent helpfulMarks reads as not marked.
            reportRow({ id: 'sr-3' }),
        ]);

        const result = await listSalaryReports({ page: 1, limit: 20, currentUserId: USER_ID });

        const arg = prismaMock.salaryReport.findMany.mock.calls[0][0];
        expect(arg.include.helpfulMarks).toEqual({ where: { userId: USER_ID }, select: { userId: true } });
        expect(result.reports.map((r) => r.markedHelpful)).toEqual([true, false, false]);
    });

    it('leaves markedHelpful undefined for guests (no probe)', async () => {
        prismaMock.salaryReport.findMany.mockResolvedValue([reportRow({ helpfulMarks: [{ userId: 'user-9' }] })]);

        const result = await listSalaryReports({ page: 1, limit: 20, currentUserId: undefined });

        const arg = prismaMock.salaryReport.findMany.mock.calls[0][0];
        expect(arg.include).not.toHaveProperty('helpfulMarks');
        expect(result.reports[0].markedHelpful).toBeUndefined();
    });
});

describe('listSalaryReports stats', () => {
    it('returns null aggregates for every measure on an empty page', async () => {
        prismaMock.salaryReport.count.mockResolvedValue(0);
        prismaMock.salaryReport.findMany.mockResolvedValue([]);

        const result = await listSalaryReports({ page: 1, limit: 20 });

        expect(result.stats).toEqual({
            count: 0,
            avgTotal: null,
            minTotal: null,
            maxTotal: null,
            avgInHand: null,
            avgBond: null,
        });
    });

    it('aggregates each measure over only the rows where it is present, with rounding', async () => {
        prismaMock.salaryReport.count.mockResolvedValue(3);
        prismaMock.salaryReport.findMany.mockResolvedValue([
            reportRow({ id: 'sr-1', ctcTotal: 401, inHandMonthly: 30000, bondMonths: null }),
            reportRow({ id: 'sr-2', ctcTotal: 400, inHandMonthly: null, bondMonths: 13 }),
            reportRow({ id: 'sr-3', ctcTotal: null, inHandMonthly: 20000, bondMonths: 12 }),
        ]);

        const result = await listSalaryReports({ page: 1, limit: 20 });

        expect(result.stats).toEqual({
            // count follows ctcTotal presence, not the row count.
            count: 2,
            avgTotal: 401,
            minTotal: 400,
            maxTotal: 401,
            avgInHand: 25000,
            avgBond: 13,
        });
    });
});

describe('createSalaryReport', () => {
    it('resolves a slug opportunityId to the canonical id and trims stored strings', async () => {
        prismaMock.opportunity.findFirst.mockResolvedValue({ id: 'opp-canonical' });
        const created = reportRow({ id: 'sr-new', opportunityId: 'opp-canonical' });
        prismaMock.salaryReport.create.mockResolvedValue(created);

        const result = await createSalaryReport(AUTHOR_ID, {
            opportunityId: '  tcs-ninja  ',
            company: '  TCS ',
            role: ' Ninja ',
            batch: 2026,
            city: ' Chennai ',
            reportType: 'CURRENT_CTC',
            ctcFixed: 350,
            ctcVariable: 50,
            ctcTotal: 400,
            inHandMonthly: 25000,
            joinBonus: 50000,
            bondMonths: 12,
            notes: '  offer letter shared  ',
        });

        expect(prismaMock.opportunity.findFirst).toHaveBeenCalledWith({
            where: { OR: [{ id: 'tcs-ninja' }, { slug: 'tcs-ninja' }], deletedAt: null },
            select: { id: true },
        });
        expect(prismaMock.salaryReport.create).toHaveBeenCalledWith({
            data: {
                authorId: AUTHOR_ID,
                opportunityId: 'opp-canonical',
                company: 'TCS',
                role: 'Ninja',
                batch: 2026,
                city: 'Chennai',
                reportType: 'CURRENT_CTC',
                ctcFixed: 350,
                ctcVariable: 50,
                ctcTotal: 400,
                inHandMonthly: 25000,
                joinBonus: 50000,
                bondMonths: 12,
                notes: 'offer letter shared',
            },
            include: {
                author: { select: POST_USER_SELECT },
                opportunity: { select: { id: true, slug: true, title: true } },
            },
        });
        expect(result).toBe(created);
    });

    it('rejects an unknown opportunityId with 404 and creates nothing', async () => {
        prismaMock.opportunity.findFirst.mockResolvedValue(null);

        await expect(
            createSalaryReport(AUTHOR_ID, { opportunityId: 'no-such-job', company: 'TCS', role: 'Ninja' }),
        ).rejects.toMatchObject({ message: 'Opportunity not found', statusCode: 404 });
        expect(prismaMock.salaryReport.create).not.toHaveBeenCalled();
    });

    it('treats a whitespace-only opportunityId as omitted and defaults the rest', async () => {
        await createSalaryReport(AUTHOR_ID, {
            opportunityId: '   ',
            company: 'TCS',
            role: 'Ninja',
            city: '   ',
            notes: '',
        });

        expect(prismaMock.opportunity.findFirst).not.toHaveBeenCalled();
        const arg = prismaMock.salaryReport.create.mock.calls[0][0];
        expect(arg.data.opportunityId).toBeUndefined();
        expect(arg.data.city).toBeNull();
        expect(arg.data.notes).toBeNull();
        expect(arg.data.reportType).toBe('OFFER');
    });

    it('stores null city/notes when they are omitted entirely', async () => {
        await createSalaryReport(AUTHOR_ID, { company: 'TCS', role: 'Ninja' });

        const arg = prismaMock.salaryReport.create.mock.calls[0][0];
        expect(arg.data.city).toBeNull();
        expect(arg.data.notes).toBeNull();
        expect(arg.data.reportType).toBe('OFFER');
        expect(arg.data.batch).toBeUndefined();
    });
});

describe('markSalaryReportHelpful', () => {
    const foundReport = {
        id: REPORT_ID,
        authorId: AUTHOR_ID,
        company: 'TCS',
        role: 'Ninja',
        helpfulCount: 3,
        opportunityId: 'opp-9',
    };

    it('throws 404 for an unknown report before probing helpful marks', async () => {
        prismaMock.salaryReport.findUnique.mockResolvedValue(null);

        await expect(markSalaryReportHelpful(USER_ID, 'sr-missing')).rejects.toMatchObject({
            message: 'Salary report not found',
            statusCode: 404,
        });
        expect(prismaMock.salaryReportHelpful.findUnique).not.toHaveBeenCalled();
    });

    it('marks helpful for another user: create + increment + ROOM_HELPFUL notification in one transaction', async () => {
        prismaMock.salaryReport.findUnique.mockResolvedValue(foundReport);
        prismaMock.salaryReportHelpful.findUnique.mockResolvedValue(null);

        const result = await markSalaryReportHelpful(USER_ID, REPORT_ID);

        expect(prismaMock.salaryReportHelpful.create).toHaveBeenCalledWith({
            data: { salaryReportId: REPORT_ID, userId: USER_ID },
        });
        expect(prismaMock.salaryReport.update).toHaveBeenCalledWith({
            where: { id: REPORT_ID },
            data: { helpfulCount: { increment: 1 } },
        });
        expect(prismaMock.notification.create).toHaveBeenCalledWith({
            data: {
                userId: AUTHOR_ID,
                type: 'ROOM_HELPFUL',
                actorId: USER_ID,
                opportunityId: 'opp-9',
                payload: { kind: 'SALARY_HELPFUL', salaryReportId: REPORT_ID, company: 'TCS', role: 'Ninja' },
            },
        });
        expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
        expect(prismaMock.$transaction.mock.calls[0][0]).toHaveLength(3);
        expect(result).toEqual({ marked: true, helpfulCount: 4 });
    });

    it('marks helpful for the author without notifying themselves', async () => {
        prismaMock.salaryReport.findUnique.mockResolvedValue(foundReport);
        prismaMock.salaryReportHelpful.findUnique.mockResolvedValue(null);

        const result = await markSalaryReportHelpful(AUTHOR_ID, REPORT_ID);

        expect(prismaMock.notification.create).not.toHaveBeenCalled();
        expect(prismaMock.$transaction.mock.calls[0][0]).toHaveLength(2);
        expect(result).toEqual({ marked: true, helpfulCount: 4 });
    });

    it('toggles off an existing mark: delete + guarded decrement, no notification', async () => {
        prismaMock.salaryReport.findUnique.mockResolvedValue(foundReport);
        prismaMock.salaryReportHelpful.findUnique.mockResolvedValue({ id: 'h-1' });

        const result = await markSalaryReportHelpful(USER_ID, REPORT_ID);

        expect(prismaMock.salaryReportHelpful.delete).toHaveBeenCalledWith({ where: { id: 'h-1' } });
        // Fix: decrement is guarded (helpfulCount > 0) via updateMany, mirroring
        // rooms leaveRoom, instead of an unconditional update decrement.
        expect(prismaMock.salaryReport.updateMany).toHaveBeenCalledWith({
            where: { id: REPORT_ID, helpfulCount: { gt: 0 } },
            data: { helpfulCount: { decrement: 1 } },
        });
        expect(prismaMock.salaryReport.update).not.toHaveBeenCalled();
        expect(prismaMock.notification.create).not.toHaveBeenCalled();
        expect(prismaMock.$transaction.mock.calls[0][0]).toHaveLength(2);
        expect(result).toEqual({ marked: false, helpfulCount: 2 });
    });

    it('floors the toggled-off count at 0 instead of going negative', async () => {
        prismaMock.salaryReport.findUnique.mockResolvedValue({ ...foundReport, helpfulCount: 0 });
        prismaMock.salaryReportHelpful.findUnique.mockResolvedValue({ id: 'h-1' });
        // The guard matches no row at a drifted 0 count.
        prismaMock.salaryReport.updateMany.mockResolvedValue({ count: 0 });

        const result = await markSalaryReportHelpful(USER_ID, REPORT_ID);

        // Fix: the decrement goes through the gt:0-guarded updateMany, so a
        // drifted 0 counter is never written negative; no unconditional
        // update decrement is issued.
        expect(prismaMock.salaryReport.updateMany).toHaveBeenCalledWith({
            where: { id: REPORT_ID, helpfulCount: { gt: 0 } },
            data: { helpfulCount: { decrement: 1 } },
        });
        expect(prismaMock.salaryReport.update).not.toHaveBeenCalled();
        expect(result).toEqual({ marked: false, helpfulCount: 0 });
    });
});