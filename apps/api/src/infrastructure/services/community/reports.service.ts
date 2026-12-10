import prisma from '../../database/prisma';
import { AppError } from '../../../middleware/errorHandler';
import { ReportReason } from '@fresherflow/database';

// ========================================
// Reports (P0.6)
// ========================================

export async function createReport(input: {
    reporterId: string;
    opportunityId?: string | null;
    commentId?: string | null;
    reason: ReportReason;
    message?: string | null;
}) {
    let { opportunityId, commentId } = input;
    const { reporterId, reason } = input;

    if ((opportunityId && commentId) || (!opportunityId && !commentId)) {
        throw new AppError('Provide exactly one report target', 400);
    }

    if (opportunityId) {
        const opportunity = await prisma.opportunity.findFirst({
            where: { OR: [{ id: opportunityId }, { slug: opportunityId }], deletedAt: null },
            select: { id: true },
        });
        if (!opportunity) {
            throw new AppError('Opportunity not found', 404);
        }
        opportunityId = opportunity.id;
    } else if (commentId) {
        const comment = await prisma.opportunityComment.findFirst({
            where: { id: commentId, deletedAt: null },
            select: { id: true },
        });
        if (!comment) {
            throw new AppError('Comment not found', 404);
        }
        commentId = comment.id;
    }

    const existing = await prisma.report.findFirst({
        where: {
            reporterId,
            status: 'OPEN',
            reason,
            ...(opportunityId ? { opportunityId } : { commentId }),
        },
        select: { id: true },
    });
    if (existing) {
        return { id: existing.id, deduped: true };
    }

    const created = await prisma.report.create({
        data: {
            reporterId,
            opportunityId: opportunityId ?? null,
            commentId: commentId ?? null,
            reason,
            message: input.message?.trim() || null,
            status: 'OPEN',
        },
        select: { id: true },
    });

    return { id: created.id, deduped: false };
}

// ========================================
// PHASE 9: community post / comment reports
// ========================================
// Report.communityPosts / communityPostComments are implicit many-to-many
// relations, so a report on a post connects the new Report row to the post
// instead of filling opportunityId/commentId. Dedupe: one OPEN report per
// (reporter, target, reason).

export async function createCommunityReport(input: {
    reporterId: string;
    postId?: string | null;
    communityCommentId?: string | null;
    reason: ReportReason;
    message?: string | null;
}) {
    const targets = [input.postId, input.communityCommentId].filter(Boolean);
    if (targets.length !== 1) {
        throw new AppError('Provide exactly one report target', 400);
    }

    if (input.postId) {
        const post = await prisma.communityPost.findUnique({
            where: { id: input.postId },
            select: { id: true },
        });
        if (!post) throw new AppError('Community post not found', 404);
        const existing = await prisma.report.findFirst({
            where: {
                reporterId: input.reporterId,
                status: 'OPEN',
                reason: input.reason,
                communityPosts: { some: { id: input.postId } },
            },
            select: { id: true },
        });
        if (existing) return { id: existing.id, deduped: true };
        // Auto-hide at ≥3 open reports (09c §14): count first, hide after create.
        const created = await prisma.report.create({
            data: {
                reporterId: input.reporterId,
                reason: input.reason,
                message: input.message?.trim() || null,
                status: 'OPEN',
                communityPosts: { connect: { id: input.postId } },
            },
            select: { id: true },
        });
        const openCount = await prisma.report.count({
            where: { status: 'OPEN', communityPosts: { some: { id: input.postId } } },
        });
        if (openCount >= 3) {
            await prisma.communityPost.update({
                where: { id: input.postId },
                data: { status: 'ARCHIVED' },
            });
        }
        return { id: created.id, deduped: false };
    }

    const comment = await prisma.communityPostComment.findUnique({
        where: { id: input.communityCommentId as string },
        select: { id: true },
    });
    if (!comment) throw new AppError('Comment not found', 404);
    const existing = await prisma.report.findFirst({
        where: {
            reporterId: input.reporterId,
            status: 'OPEN',
            reason: input.reason,
            communityPostComments: { some: { id: input.communityCommentId as string } },
        },
        select: { id: true },
    });
    if (existing) return { id: existing.id, deduped: true };
    const created = await prisma.report.create({
        data: {
            reporterId: input.reporterId,
            reason: input.reason,
            message: input.message?.trim() || null,
            status: 'OPEN',
            communityPostComments: { connect: { id: input.communityCommentId as string } },
        },
        select: { id: true },
    });
    return { id: created.id, deduped: false };
}

