import prisma from '../../database/prisma';
import { AppError } from '../../../middleware/errorHandler';
import { CommunityPostStatus, NotificationType } from '@fresherflow/database';
import type { Prisma } from '@prisma/client';
import type {
    SalaryReportItem,
    SalaryReportListResult,
    SalaryReportType,
} from '@fresherflow/types';
import { postUserSelect, toPostUser } from './fresherNeedsShared';

// ============================================================================
// SALARY REPORTS (Offer transparency)
// ============================================================================

const salaryReportInclude = {
    author: { select: postUserSelect },
    opportunity: { select: { id: true, slug: true, title: true } },
} satisfies Prisma.SalaryReportInclude;

function toSalaryReportItem(
    report: Prisma.SalaryReportGetPayload<{ include: typeof salaryReportInclude }>,
    markedHelpful?: boolean
): SalaryReportItem {
    return {
        id: report.id,
        opportunityId: report.opportunityId,
        company: report.company,
        role: report.role,
        batch: report.batch,
        city: report.city,
        reportType: report.reportType as SalaryReportType,
        ctcFixed: report.ctcFixed,
        ctcVariable: report.ctcVariable,
        ctcTotal: report.ctcTotal,
        inHandMonthly: report.inHandMonthly,
        joinBonus: report.joinBonus,
        bondMonths: report.bondMonths,
        notes: report.notes,
        helpfulCount: report.helpfulCount,
        createdAt: report.createdAt.toISOString(),
        author: toPostUser(report.author),
        opportunity: report.opportunity ?? null,
        markedHelpful,
    };
}

export async function listSalaryReports(params: {
    page: number;
    limit: number;
    company?: string;
    role?: string;
    city?: string;
    batch?: number;
    currentUserId?: string;
}): Promise<SalaryReportListResult> {
    const { page, limit, company, role, city, batch, currentUserId } = params;

    const where: Prisma.SalaryReportWhereInput = {
        status: CommunityPostStatus.ACTIVE,
        ...(company ? { company: { equals: company, mode: 'insensitive' } } : {}),
        ...(role ? { role: { contains: role, mode: 'insensitive' } } : {}),
        ...(city ? { city: { equals: city, mode: 'insensitive' } } : {}),
        ...(batch ? { batch } : {}),
    };

    const [total, reports] = await Promise.all([
        prisma.salaryReport.count({ where }),
        prisma.salaryReport.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            skip: (page - 1) * limit,
            take: limit,
            include: {
                ...salaryReportInclude,
                ...(currentUserId
                    ? { helpfulMarks: { where: { userId: currentUserId }, select: { userId: true } } }
                    : {}),
            },
        }),
    ]);

    const items = reports.map((r) => {
        const helpfulMarks = (r as unknown as { helpfulMarks?: Array<{ userId: string }> }).helpfulMarks ?? [];
        return toSalaryReportItem(
            r,
            currentUserId ? helpfulMarks.length > 0 : undefined
        );
    });

    const withTotals = reports.map((r) => r.ctcTotal).filter((v): v is number => v != null);
    const withInHand = reports.map((r) => r.inHandMonthly).filter((v): v is number => v != null);
    const withBond = reports.map((r) => r.bondMonths).filter((v): v is number => v != null);

    return {
        reports: items,
        total,
        page,
        limit,
        hasMore: page * limit < total,
        stats: {
            count: withTotals.length,
            avgTotal: withTotals.length ? Math.round(withTotals.reduce((a, b) => a + b, 0) / withTotals.length) : null,
            minTotal: withTotals.length ? Math.min(...withTotals) : null,
            maxTotal: withTotals.length ? Math.max(...withTotals) : null,
            avgInHand: withInHand.length ? Math.round(withInHand.reduce((a, b) => a + b, 0) / withInHand.length) : null,
            avgBond: withBond.length ? Math.round(withBond.reduce((a, b) => a + b, 0) / withBond.length) : null,
        },
    };
}

export async function createSalaryReport(
    authorId: string,
    input: {
        opportunityId?: string;
        company: string;
        role: string;
        batch?: number;
        city?: string;
        reportType?: 'OFFER' | 'CURRENT_CTC';
        ctcFixed?: number;
        ctcVariable?: number;
        ctcTotal?: number;
        inHandMonthly?: number;
        joinBonus?: number;
        bondMonths?: number;
        notes?: string;
    }
) {
    // opportunityId is optional context: when supplied (id or slug), it must
    // resolve to a real, visible opportunity so the report points back at the
    // correct Opportunity. Unknown ids are rejected, not stored.
    let canonicalOppId: string | undefined;
    if (input.opportunityId?.trim()) {
        const raw = input.opportunityId.trim();
        const opp = await prisma.opportunity.findFirst({
            where: { OR: [{ id: raw }, { slug: raw }], deletedAt: null },
            select: { id: true },
        });
        if (!opp) throw new AppError('Opportunity not found', 404);
        canonicalOppId = opp.id;
    }
    return prisma.salaryReport.create({
        data: {
            authorId,
            opportunityId: canonicalOppId,
            company: input.company.trim(),
            role: input.role.trim(),
            batch: input.batch,
            city: input.city?.trim() || null,
            reportType: input.reportType ?? 'OFFER',
            ctcFixed: input.ctcFixed,
            ctcVariable: input.ctcVariable,
            ctcTotal: input.ctcTotal,
            inHandMonthly: input.inHandMonthly,
            joinBonus: input.joinBonus,
            bondMonths: input.bondMonths,
            notes: input.notes?.trim() || null,
        },
        include: salaryReportInclude,
    });
}

export async function markSalaryReportHelpful(userId: string, reportId: string) {
    const report = await prisma.salaryReport.findUnique({
        where: { id: reportId },
        select: { id: true, authorId: true, company: true, role: true, helpfulCount: true, opportunityId: true },
    });
    if (!report) throw new AppError('Salary report not found', 404);

    const existing = await prisma.salaryReportHelpful.findUnique({
        where: { salaryReportId_userId: { salaryReportId: reportId, userId } },
    });

    if (existing) {
        await prisma.$transaction([
            prisma.salaryReportHelpful.delete({ where: { id: existing.id } }),
            // Guard the decrement with helpfulCount > 0 (mirror rooms
            // leaveRoom) so a drifted counter floors at 0 instead of going
            // negative — the returned count below is floored the same way.
            prisma.salaryReport.updateMany({
                where: { id: reportId, helpfulCount: { gt: 0 } },
                data: { helpfulCount: { decrement: 1 } },
            }),
        ]);
        return { marked: false, helpfulCount: Math.max(0, report.helpfulCount - 1) };
    }

    await prisma.$transaction([
        prisma.salaryReportHelpful.create({ data: { salaryReportId: reportId, userId } }),
        prisma.salaryReport.update({ where: { id: reportId }, data: { helpfulCount: { increment: 1 } } }),
        // Notify the author on the first helpful mark (not on un-mark), with
        // the Opportunity context attached when the report links one.
        ...(report.authorId !== userId
            ? [
                  prisma.notification.create({
                      data: {
                          userId: report.authorId,
                          type: NotificationType.ROOM_HELPFUL,
                          actorId: userId,
                          opportunityId: report.opportunityId,
                          payload: {
                              kind: 'SALARY_HELPFUL',
                              salaryReportId: reportId,
                              company: report.company,
                              role: report.role,
                          },
                      },
                  }),
              ]
            : []),
    ]);
    return { marked: true, helpfulCount: report.helpfulCount + 1 };
}
