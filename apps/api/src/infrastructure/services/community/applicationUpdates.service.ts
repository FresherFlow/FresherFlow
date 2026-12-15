import prisma from '../../database/prisma';
import { COMMUNITY_POST_AUTHOR_SELECT, mapCommunityPostUser, resolveOpportunity } from './shared';
import { validateEvidenceUrl } from './evidence';

// ========================================
// PHASE 2: APPLICATION UPDATES
// ========================================

export async function listApplicationUpdates(
    opportunityId: string,
    options: { page?: number; limit?: number } = {}
) {
    // Fix: clamp page like limit — page <= 0 produced a negative Prisma
    // skip (500) for ?page=0/-3, which the route's Number(...)||1 passes through.
    const page = Math.max(options.page ?? 1, 1);
    const limit = Math.min(Math.max(options.limit ?? 20, 1), 50);
    const skip = (page - 1) * limit;

    // Slug-or-id in, canonical id out — lists keyed by either form agree.
    const opportunity = await resolveOpportunity(opportunityId);
    const where = { opportunityId: opportunity.id };

    const [updates, total] = await Promise.all([
        prisma.applicationUpdate.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            skip,
            take: limit,
            include: {
                author: { select: COMMUNITY_POST_AUTHOR_SELECT },
            },
        }),
        prisma.applicationUpdate.count({ where }),
    ]);

    return {
        updates: updates.map((u) => ({
            ...u,
            author: mapCommunityPostUser(u.author),
        })),
        total,
        page,
        limit,
        hasMore: page * limit < total,
    };
}

export async function getApplicationUpdateSummary(opportunityId: string) {
    const opportunity = await resolveOpportunity(opportunityId);
    const grouped = await prisma.applicationUpdate.groupBy({
        by: ['status'],
        where: { opportunityId: opportunity.id },
        _count: { _all: true },
    });

    const summary: Record<string, number> = {};
    for (const group of grouped) {
        summary[group.status] = group._count._all;
    }

    return {
        total: Object.values(summary).reduce((a, b) => a + b, 0),
        byStatus: summary,
    };
}

export async function createApplicationUpdate(input: {
    authorId: string;
    opportunityId: string;
    status: 'APPLIED' | 'ASSESSMENT_RECEIVED' | 'ASSESSMENT_COMPLETED' | 'INTERVIEW_SCHEDULED' | 'INTERVIEW_COMPLETED' | 'SELECTED' | 'REJECTED' | 'WAITING' | 'NO_RESPONSE';
    description?: string;
    evidenceUrl?: string;
}) {
    // Accept slug-or-id (and /jobs/<slug> URLs) so updates always point at the
    // correct canonical Opportunity context.
    const opp = await resolveOpportunity(input.opportunityId);
    // Evidence is provenance, not a fetch target: validate shape, store only.
    const evidenceUrl = input.evidenceUrl?.trim() ? validateEvidenceUrl(input.evidenceUrl) : null;

    const update = await prisma.applicationUpdate.create({
        data: {
            opportunityId: opp.id,
            authorId: input.authorId,
            status: input.status,
            description: input.description?.trim() || null,
            evidenceUrl,
        },
        include: {
            author: { select: COMMUNITY_POST_AUTHOR_SELECT },
            opportunity: { select: { id: true, slug: true, title: true, company: true } },
        },
    });

    return {
        ...update,
        author: mapCommunityPostUser(update.author),
    };
}
