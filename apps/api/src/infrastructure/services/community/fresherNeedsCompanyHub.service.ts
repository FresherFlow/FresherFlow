import prisma from '../../database/prisma';
import { AppError } from '../../../middleware/errorHandler';
import {
    CommunityPostStatus,
    OpportunityStatus,
    ReferralRequestStatus,
} from '@fresherflow/database';
import { postUserSelect, toPostUser } from './fresherNeedsShared';

// ============================================================================
// COMPANY HUB (aggregate: drives + experiences + salary + trust)
// ============================================================================

export async function getCompanyHub(companyName: string) {
    const company = companyName.trim();
    if (!company || company.length > 120) throw new AppError('Invalid company name', 400);

    const companyFilter = { equals: company, mode: 'insensitive' as const };

    const [drives, experiences, salaryReports, referralStats] = await Promise.all([
        prisma.opportunity.findMany({
            where: {
                company: companyFilter,
                status: OpportunityStatus.PUBLISHED,
                deletedAt: null,
                OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
            },
            orderBy: { postedAt: 'desc' },
            take: 20,
            select: {
                id: true,
                slug: true,
                title: true,
                category: true,
                employmentTypes: true,
                locations: true,
                salaryRange: true,
                salaryMin: true,
                salaryMax: true,
                allowedPassoutYears: true,
                postedAt: true,
                expiresAt: true,
                linkHealth: true,
            },
        }),
        prisma.interviewExperience.findMany({
            where: {
                status: CommunityPostStatus.ACTIVE,
                opportunity: { company: companyFilter },
            },
            orderBy: { createdAt: 'desc' },
            take: 10,
            include: { author: { select: postUserSelect } },
        }),
        prisma.salaryReport.findMany({
            where: { status: CommunityPostStatus.ACTIVE, company: companyFilter },
            orderBy: { createdAt: 'desc' },
            take: 10,
            include: { author: { select: postUserSelect } },
        }),
        Promise.all([
            prisma.referralRequest.count({ where: { company: companyFilter, status: ReferralRequestStatus.OPEN } }),
            prisma.opportunity.count({
                where: { company: companyFilter, status: OpportunityStatus.PUBLISHED, deletedAt: null },
            }),
        ]),
    ]);

    // Trust signals
    const reportCount = await prisma.report.count({
        where: { opportunity: { company: companyFilter } },
    });

    const withResults = experiences.map((e) => e.result).filter((r): r is NonNullable<typeof r> => r != null);
    const selected = withResults.filter((r) => r === 'SELECTED').length;

    const salaryWithTotals = salaryReports.map((r) => r.ctcTotal).filter((v): v is number => v != null);

    return {
        company: company,
        drives: drives.map((d) => ({
            ...d,
            postedAt: d.postedAt.toISOString(),
            expiresAt: d.expiresAt?.toISOString() ?? null,
        })),
        driveCount: referralStats[1],
        interviewExperiences: experiences.map((e) => ({
            id: e.id,
            role: e.role,
            batch: e.batch,
            difficulty: e.difficulty,
            result: e.result,
            overallNotes: e.overallNotes,
            upvotes: e.upvotes,
            createdAt: e.createdAt.toISOString(),
            author: toPostUser(e.author),
        })),
        experienceStats: {
            total: experiences.length,
            selected,
            rejected: withResults.filter((r) => r === 'REJECTED').length,
        },
        salaryReports: salaryReports.map((r) => ({
            id: r.id,
            role: r.role,
            ctcTotal: r.ctcTotal,
            inHandMonthly: r.inHandMonthly,
            bondMonths: r.bondMonths,
            reportType: r.reportType,
            createdAt: r.createdAt.toISOString(),
            author: toPostUser(r.author),
        })),
        salaryStats: {
            count: salaryWithTotals.length,
            avgTotal: salaryWithTotals.length
                ? Math.round(salaryWithTotals.reduce((a, b) => a + b, 0) / salaryWithTotals.length)
                : null,
            minTotal: salaryWithTotals.length ? Math.min(...salaryWithTotals) : null,
            maxTotal: salaryWithTotals.length ? Math.max(...salaryWithTotals) : null,
        },
        trust: {
            openReferralRequests: referralStats[0],
            reportCount,
        },
    };
}
