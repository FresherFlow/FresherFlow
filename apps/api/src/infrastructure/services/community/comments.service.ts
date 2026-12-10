import prisma from '../../database/prisma';
import { AppError } from '../../../middleware/errorHandler';
import { logger } from '@fresherflow/utils';
import { CommentType, CommentVoteValue, NotificationType } from '@fresherflow/database';
import {
    COMMENT_AUTHOR_SELECT,
    MAX_ID_LENGTH,
    mapCommentUser,
    type CommunityCommentUser,
    type CommunityViewer,
} from './shared';

export interface CommunityCommentNode {
    id: string;
    text: string;
    commentType: string;
    upvotes: number;
    downvotes: number;
    createdAt: Date;
    editedAt: Date | null;
    userId: string;
    user: CommunityCommentUser;
    myVote: string | null;
    replies: CommunityCommentNode[];
}

// ========================================
// Comments (P0.3)
// ========================================

/**
 * Upper bound on comments loaded for one opportunity. This is a hard cap, not
 * pagination: replies are threaded in memory, so the result is a prefix of the
 * thread rather than a page of it.
 */
const COMMENTS_PAGE_CAP = 300;

export async function listComments(opportunityId: string, viewer: CommunityViewer = {}) {
    const rows = await prisma.opportunityComment.findMany({
        where: { opportunityId, deletedAt: null },
        orderBy: { createdAt: 'asc' },
        take: COMMENTS_PAGE_CAP,
        select: {
            id: true,
            text: true,
            commentType: true,
            upvotes: true,
            downvotes: true,
            createdAt: true,
            editedAt: true,
            parentCommentId: true,
            userId: true,
            user: { select: COMMENT_AUTHOR_SELECT },
        },
    });

    const ids = rows.map((row) => row.id);
    const myVotes = new Map<string, string>();
    if (viewer.userId && ids.length > 0) {
        const votes = await prisma.commentVote.findMany({
            where: { commentId: { in: ids }, userId: viewer.userId },
            select: { commentId: true, value: true },
        });
        for (const vote of votes) myVotes.set(vote.commentId, vote.value);
    }

    const nodes = new Map<string, CommunityCommentNode>();
    for (const row of rows) {
        nodes.set(row.id, {
            id: row.id,
            text: row.text,
            commentType: row.commentType,
            upvotes: row.upvotes,
            downvotes: row.downvotes,
            createdAt: row.createdAt,
            editedAt: row.editedAt,
            userId: row.userId,
            user: mapCommentUser(row.user),
            myVote: myVotes.get(row.id) ?? null,
            replies: [],
        });
    }

    const roots: CommunityCommentNode[] = [];
    for (const row of rows) {
        const node = nodes.get(row.id);
        if (!node) continue;
        if (row.parentCommentId) {
            const parent = nodes.get(row.parentCommentId);
            // D4: replies under a deleted root are hidden with the whole subtree.
            if (!parent) continue;
            parent.replies.push(node);
        } else {
            roots.push(node);
        }
    }

    // Return { comments, total, truncated }. `total` is the number of visible
    // comments actually loaded, not the true thread length, so callers can tell
    // an empty thread from a capped one. Without `truncated` a busy thread
    // silently looks like a complete one.
    return { comments: roots, total: rows.length, truncated: rows.length >= COMMENTS_PAGE_CAP };
}

/**
 * Batched comment counts for feed cards.
 * Two queries total (resolve ids, then one groupBy) — no per-card requests.
 * Feed ids may be slugs or DB ids, so resolve them to canonical rows first.
 * Returns { opportunityId: count } only for ids that have ≥1 visible comment.
 */
export async function getCommentCounts(opportunityIds: string[]): Promise<Record<string, number>> {
    const uniqueIds = Array.from(new Set(opportunityIds.filter((id) => id && id.length <= MAX_ID_LENGTH)));
    if (uniqueIds.length === 0) return {};
    if (uniqueIds.length > 200) {
        throw new AppError('Too many opportunity ids (max 200)', 400);
    }

    // Resolve requested slug-or-id values to canonical opportunity rows.
    const rows = await prisma.opportunity.findMany({
        where: { OR: [{ id: { in: uniqueIds } }, { slug: { in: uniqueIds } }], deletedAt: null },
        select: { id: true, slug: true },
    });

    // Suffix-aware rescue for drifted slugs: the slug suffix is the HEAD of
    // the UUID (slugify.ts), so resolve misses via a head match. One batched
    // query regardless of miss count.
    const matched = new Set(rows.flatMap((r) => [r.id, r.slug]));
    const missSuffixes = new Map<string, string>();
    for (const requestedId of uniqueIds) {
        if (matched.has(requestedId)) continue;
        const parts = requestedId.split('-').filter(Boolean);
        const last = (parts[parts.length - 1] || '').toLowerCase();
        if (/^[a-f0-9]{6,12}$/i.test(last)) missSuffixes.set(requestedId, last);
    }
    const fallbackByRequested = new Map<string, { id: string; slug: string }>();
    if (missSuffixes.size > 0) {
        const fallbackRows = await prisma.opportunity.findMany({
            where: {
                OR: Array.from(new Set(missSuffixes.values())).map((suffix) => ({ id: { startsWith: suffix } })),
                deletedAt: null,
            },
            select: { id: true, slug: true },
        });
        for (const [requestedId, suffix] of missSuffixes) {
            const row = fallbackRows.find((r) => r.id.toLowerCase().startsWith(suffix));
            if (row) fallbackByRequested.set(requestedId, row);
        }
    }
    const allRows = rows.concat(Array.from(new Set(fallbackByRequested.values())));
    if (allRows.length === 0) return {};

    const grouped = await prisma.opportunityComment.groupBy({
        by: ['opportunityId'],
        where: { opportunityId: { in: allRows.map((r) => r.id) }, deletedAt: null },
        _count: { _all: true },
    });
    const countsByCanonicalId = new Map<string, number>();
    for (const row of grouped) {
        countsByCanonicalId.set(row.opportunityId, row._count._all);
    }

    const counts: Record<string, number> = {};
    for (const requestedId of uniqueIds) {
        const row = allRows.find((r) => r.id === requestedId || r.slug === requestedId)
            ?? fallbackByRequested.get(requestedId);
        const count = row ? countsByCanonicalId.get(row.id) : undefined;
        if (count && count > 0) counts[requestedId] = count;
    }
    return counts;
}

export async function postComment(input: {
    opportunityId: string;
    userId: string;
    text: string;
    commentType?: CommentType;
    parentCommentId?: string | null;
}) {
    const { opportunityId, userId } = input;
    const text = input.text.trim();
    const commentType = input.commentType ?? CommentType.GENERAL;

    let parent: { id: string; userId: string } | null = null;
    if (input.parentCommentId) {
        parent = await prisma.opportunityComment.findFirst({
            where: { id: input.parentCommentId, opportunityId, deletedAt: null },
            select: { id: true, userId: true },
        });
        if (!parent) {
            throw new AppError('Parent comment not found', 404);
        }
    }

    const comment = await prisma.$transaction(async (tx) => {
        const created = await tx.opportunityComment.create({
            data: {
                opportunityId,
                userId,
                text,
                commentType,
                parentCommentId: parent?.id ?? null,
            },
            select: {
                id: true,
                text: true,
                commentType: true,
                upvotes: true,
                downvotes: true,
                createdAt: true,
                editedAt: true,
                user: { select: COMMENT_AUTHOR_SELECT },
            },
        });

        if (parent && parent.userId !== userId) {
            await tx.notification.create({
                data: {
                    userId: parent.userId,
                    type: NotificationType.COMMENT_REPLY,
                    actorId: userId,
                    opportunityId,
                    commentId: created.id,
                    payload: { excerpt: text.slice(0, 140) },
                },
            });
        }

        return created;
    });

    return {
        id: comment.id,
        text: comment.text,
        commentType: comment.commentType,
        upvotes: comment.upvotes,
        downvotes: comment.downvotes,
        createdAt: comment.createdAt,
        editedAt: comment.editedAt,
        userId,
        user: mapCommentUser(comment.user),
        myVote: null,
        replies: [] as CommunityCommentNode[],
    } satisfies CommunityCommentNode;
}

/**
 * Notifies the followers of a discussion thread that a new comment landed.
 *
 * The live discussion plane is Firebase RTDB, but notifications live in
 * Postgres. A follow is recorded by the client as
 * `/commentFollows/{threadKind}/{threadId}/{userId} = true`; this reads that set
 * with the admin SDK and writes one row per follower except the author.
 *
 * `commentId` is intentionally null. It is a foreign key to `OpportunityComment`
 * (the Postgres comment table), and the comment id here belongs to a Firebase
 * node — writing it would violate the FK. It travels in `payload` instead, along
 * with the thread coordinates the client needs to open the right thread.
 *
 * `COMMENT_REPLY` is reused rather than adding an enum value, so this needs no
 * schema migration.
 */
export async function notifyThreadFollowers(input: {
    threadKind: 'job' | 'company';
    threadId: string;
    actorId: string;
    commentId: string;
    excerpt: string;
}): Promise<{ notified: number }> {
    if (!input.threadId) return { notified: 0 };

    try {
        const { getFirebaseApp } = await import('../../../lib/firebase');
        const { getDatabase } = await import('firebase-admin/database');
        const db = getDatabase(getFirebaseApp());

        const snapshot = await db
            .ref(`/commentFollows/${input.threadKind}/${input.threadId}`)
            .get();
        const followers = snapshot.val() as Record<string, unknown> | null;
        if (!followers) return { notified: 0 };

        const recipientIds = Object.keys(followers).filter((id) => id && id !== input.actorId);
        if (recipientIds.length === 0) return { notified: 0 };

        // Bounded fanout: a single comment must not mint an unbounded write.
        const capped = recipientIds.slice(0, 500);

        // `/commentFollows` is client-writable, so it can name ids that no longer
        // exist in Postgres. `Notification.userId` is a foreign key, and
        // `createMany` is one batch: a single stale id would abort every row and
        // notify nobody. Resolve the recipients first so only real users are
        // written, and a bad follow cannot poison the thread's fanout.
        const recipients = await prisma.user.findMany({
            where: { id: { in: capped } },
            select: { id: true },
        });
        if (recipients.length === 0) return { notified: 0 };

        // A job thread is keyed by the opportunity id, which is also what the
        // notification needs in order to link back to the job. Derived here
        // rather than taken from the request: the client already sends the same
        // id as `threadId`, and an unknown id from the body would violate the
        // FK on `Notification.opportunityId` and drop the whole batch.
        const opportunityId =
            input.threadKind === 'job'
                ? (
                      await prisma.opportunity.findUnique({
                          where: { id: input.threadId },
                          select: { id: true },
                      })
                  )?.id ?? null
                : null;

        const excerpt = input.excerpt.slice(0, 140);

        const result = await prisma.notification.createMany({
            data: recipients.map(({ id: userId }) => ({
                userId,
                type: NotificationType.COMMENT_REPLY,
                actorId: input.actorId,
                opportunityId,
                commentId: null,
                payload: {
                    threadKind: input.threadKind,
                    threadId: input.threadId,
                    firebaseCommentId: input.commentId,
                    excerpt,
                },
            })),
        });

        return { notified: result.count };
    } catch (error) {
        // Best-effort side channel: a failed fanout must not fail the comment
        // the author already posted.
        logger.error('[notifyThreadFollowers] fanout failed', error);
        return { notified: 0 };
    }
}

export async function voteComment(input: {
    commentId: string;
    userId: string;
    value: CommentVoteValue;
    opportunityId?: string;
}) {
    const comment = await prisma.opportunityComment.findFirst({
        where: {
            id: input.commentId,
            ...(input.opportunityId ? { opportunityId: input.opportunityId } : {}),
            deletedAt: null,
        },
        select: { id: true },
    });
    if (!comment) {
        throw new AppError('Comment not found', 404);
    }

    const existing = await prisma.commentVote.findUnique({
        where: { commentId_userId: { commentId: comment.id, userId: input.userId } },
        select: { id: true, value: true },
    });

    return prisma.$transaction(async (tx) => {
        // Doc 23 section 3.4: re-sending the same vote is an idempotent no-op.
        if (!existing || existing.value !== input.value) {
            if (existing) {
                await tx.commentVote.update({ where: { id: existing.id }, data: { value: input.value } });
            } else {
                await tx.commentVote.create({
                    data: { commentId: comment.id, userId: input.userId, value: input.value },
                });
            }
        }

        const grouped = await tx.commentVote.groupBy({
            by: ['value'],
            where: { commentId: comment.id },
            _count: { _all: true },
        });

        const counts: Record<string, number> = { UPVOTE: 0, DOWNVOTE: 0 };
        for (const group of grouped) {
            counts[group.value] = group._count._all;
        }

        await tx.opportunityComment.update({
            where: { id: comment.id },
            data: { upvotes: counts.UPVOTE, downvotes: counts.DOWNVOTE },
        });

        return {
            upvotes: counts.UPVOTE,
            downvotes: counts.DOWNVOTE,
            myVote: input.value,
        };
    });
}

export async function deleteComment(input: {
    commentId: string;
    userId: string;
    opportunityId?: string;
}) {
    const comment = await prisma.opportunityComment.findFirst({
        where: {
            id: input.commentId,
            ...(input.opportunityId ? { opportunityId: input.opportunityId } : {}),
            deletedAt: null,
        },
        select: { id: true, userId: true },
    });
    if (!comment) {
        throw new AppError('Comment not found', 404);
    }
    if (comment.userId !== input.userId) {
        throw new AppError('You can only delete your own comments', 403);
    }
    await prisma.opportunityComment.update({
        where: { id: comment.id },
        data: { deletedAt: new Date() },
    });
}
