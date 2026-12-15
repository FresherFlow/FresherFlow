import prisma from '../../database/prisma';
import { AppError } from '../../../middleware/errorHandler';
import { mapCommentUser } from './shared';

// ========================================
// Public activity (P1 contribution identity)
// ========================================

export async function getUserActivity(username: string, options: { limit?: number } = {}) {
    const limit = Math.min(Math.max(options.limit ?? 20, 1), 50);

    // Fix: usernames are stored lowercase and every sibling public read
    // normalizes input (trim + lowercase); the exact-match lookup 404ed on
    // case/whitespace variants.
    const normalizedUsername = username.trim().toLowerCase();
    const user = await prisma.user.findUnique({
        where: { username: normalizedUsername },
        select: {
            id: true,
            username: true,
            fullName: true,
            profile: { select: { avatarUrl: true } },
        },
    });
    if (!user) {
        throw new AppError('User not found', 404);
    }

    const [comments, commentCount, signalCount, submissionCount] = await Promise.all([
        prisma.opportunityComment.findMany({
            where: { userId: user.id, deletedAt: null },
            orderBy: { createdAt: 'desc' },
            take: limit,
            select: {
                id: true,
                text: true,
                commentType: true,
                opportunityId: true,
                createdAt: true,
                opportunity: { select: { id: true, slug: true, title: true } },
            },
        }),
        prisma.opportunityComment.count({ where: { userId: user.id, deletedAt: null } }),
        prisma.jobSignal.count({ where: { userId: user.id } }),
        prisma.jobSubmission.count({ where: { submittedById: user.id } }),
    ]);

    return {
        user: mapCommentUser(user),
        counts: {
            comments: commentCount,
            signals: signalCount,
            submissions: submissionCount,
        },
        comments,
    };
}


