import prisma from '../../database/prisma';
import { COMMENT_AUTHOR_SELECT, mapCommentUser } from './shared';

// ========================================
// Notifications (P0.6 / P0.11)
// ========================================

function mapNotification(notification: {
    id: string;
    type: string;
    commentId: string | null;
    payload: unknown;
    readAt: Date | null;
    createdAt: Date;
    actor: {
        id: string;
        fullName: string | null;
        username: string | null;
        profile: { avatarUrl: string | null } | null;
    } | null;
    opportunity: { id: string; slug: string; title: string } | null;
}) {
    return {
        id: notification.id,
        type: notification.type,
        commentId: notification.commentId,
        payload: notification.payload ?? null,
        readAt: notification.readAt,
        createdAt: notification.createdAt,
        actor: notification.actor ? mapCommentUser(notification.actor) : null,
        opportunity: notification.opportunity,
    };
}

export async function listNotifications(
    userId: string,
    options: { unreadOnly?: boolean; limit?: number } = {}
) {
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 50);

    const notifications = await prisma.notification.findMany({
        where: { userId, ...(options.unreadOnly ? { readAt: null } : {}) },
        orderBy: { createdAt: 'desc' },
        take: limit,
        select: {
            id: true,
            type: true,
            commentId: true,
            payload: true,
            readAt: true,
            createdAt: true,
            actor: { select: COMMENT_AUTHOR_SELECT },
            opportunity: { select: { id: true, slug: true, title: true } },
        },
    });

    const unreadCount = await prisma.notification.count({ where: { userId, readAt: null } });

    return {
        notifications: notifications.map(mapNotification),
        unreadCount,
    };
}

export async function markNotificationsRead(userId: string, ids?: string[]) {
    const where =
        ids && ids.length > 0
            ? { userId, id: { in: ids } }
            : { userId, readAt: null };
    const result = await prisma.notification.updateMany({
        where,
        data: { readAt: new Date() },
    });
    return { updated: result.count };
}
