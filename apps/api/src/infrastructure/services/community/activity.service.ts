import prisma from '../../database/prisma';
import { AppError } from '../../../middleware/errorHandler';
import { NotificationType } from '@fresherflow/database';
import { mapCommentUser } from './shared';

// ========================================
// Public activity (P1 contribution identity)
// ========================================

export async function getUserActivity(username: string, options: { limit?: number } = {}) {
    const limit = Math.min(Math.max(options.limit ?? 20, 1), 50);

    const user = await prisma.user.findUnique({
        where: { username },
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

export async function expireJobNotifyEngagedUsers(opportunityId: string) {
    const engagedUserIds = await prisma.$queryRaw<{ userId: string }[]>`
        SELECT DISTINCT "userId" FROM "Notification"
        WHERE "opportunityId" = ${opportunityId} AND "readAt" IS NULL
        UNION
        SELECT DISTINCT "userId" FROM "UserAction"
        WHERE "opportunityId" = ${opportunityId}
        UNION
        SELECT DISTINCT "userId" FROM "SavedOpportunity"
        WHERE "opportunityId" = ${opportunityId}
        UNION
        SELECT DISTINCT "userId" FROM "JobSignal"
        WHERE "opportunityId" = ${opportunityId}
    `;

    const userIds = [...new Set(engagedUserIds.map((u) => u.userId))];

    for (const userId of userIds) {
        await prisma.notification.create({
            data: {
                userId,
                type: NotificationType.EXPIRED_JOB,
                opportunityId,
                payload: { message: 'A job you engaged with has expired. Discussion is still available.' },
            },
        });
    }

    return { notifiedCount: userIds.length, opportunityId };
}

