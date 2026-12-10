import crypto from 'crypto';
import prisma from '../../database/prisma';
import { AppError } from '../../../middleware/errorHandler';
import {
    CommunityPostCategory,
    CommunityPostStatus,
    NotificationType,
} from '@fresherflow/database';
import type { Prisma } from '@prisma/client';
import {
    COMMUNITY_POST_AUTHOR_SELECT,
    COMMUNITY_POST_COMMENT_AUTHOR_SELECT,
    mapCommunityPostUser,
    maskCommentAuthor,
    maskPostAuthor,
    resolveOpportunity,
} from './shared';

// ========================================
// COMMUNITY POSTS (Phase 1)
// ========================================

// ========================================
// PHASE 9: anonymous posting rules
// ========================================
// Rule: only signed-in members may post; guests (isAnonymous identities) are
// rejected at the route layer via requireMember. A signed-in member may set
// isAnonymous:true to hide their identity from readers. The authorId is always
// stored (moderation + ownership need it) but public reads mask it to null
// with a stable per-post/per-comment anon label. anonId is minted
// server-side with crypto — never trusted from the client.

export function mintAnonId(): string {
    return `anon_${crypto.randomInt(0, 0xffffff).toString(16).padStart(6, '0')}${Date.now().toString(36)}`;
}

/** Build a threaded comment tree (parent → replies), hiding deleted subtrees. */
function threadCommunityComments(
    rows: Array<{
        id: string;
        parentId: string | null;
        deletedAt: Date | null;
        [k: string]: unknown;
    }>
): Array<{ [k: string]: unknown; replies: unknown[] }> {
    const byId = new Map<string, { [k: string]: unknown; replies: unknown[] }>();
    for (const row of rows) {
        byId.set(row.id, { ...row, replies: [] });
    }
    const roots: Array<{ [k: string]: unknown; replies: unknown[] }> = [];
    for (const row of rows) {
        // Deleted roots hide their whole subtree (same D4 rule as job comments).
        if (row.deletedAt) continue;
        const node = byId.get(row.id);
        if (!node) continue;
        if (row.parentId) {
            const parent = byId.get(row.parentId);
            // Orphaned replies (parent deleted/missing) are hidden with the subtree.
            if (!parent || (parent as { deletedAt?: Date | null }).deletedAt) continue;
            parent.replies.push(node);
        } else {
            roots.push(node);
        }
    }
    return roots;
}

export async function listCommunityPosts(options: {
    page?: number;
    limit?: number;
    category?: CommunityPostCategory;
    tag?: string;
    tags?: string[];
    search?: string;
    userId?: string | null;
}) {
    const page = options.page ?? 1;
    const limit = Math.min(Math.max(options.limit ?? 20, 1), 50);
    const skip = (page - 1) * limit;

    const where: Prisma.CommunityPostWhereInput = {
        status: CommunityPostStatus.ACTIVE,
    };

    if (options.category) {
        where.category = options.category;
    }

    // Single tag (backward compat) OR multi-tag filter
    if (options.tags && options.tags.length > 0) {
        where.tags = { hasEvery: options.tags };
    } else if (options.tag) {
        where.tags = { has: options.tag };
    }

    // Text search on title OR body (case-insensitive via contains)
    if (options.search && options.search.trim().length > 0) {
        const term = options.search.trim().slice(0, 200);
        where.OR = [
            { title: { contains: term, mode: 'insensitive' } },
            { body: { contains: term, mode: 'insensitive' } },
        ];
    }

    const viewerId = options.userId ?? null;

    const [posts, total] = await Promise.all([
        prisma.communityPost.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            skip,
            take: limit,
            include: {
                author: { select: COMMUNITY_POST_AUTHOR_SELECT },
                comments: {
                    where: { deletedAt: null },
                    orderBy: { createdAt: 'asc' },
                    take: 10,
                    include: {
                        author: { select: COMMUNITY_POST_COMMENT_AUTHOR_SELECT },
                        // Skip vote probes for guests: Prisma omits undefined
                        // where-fields, so { userId: undefined } would return
                        // every vote and leak someone else's as myVote.
                        ...(viewerId
                            ? {
                                  votes: {
                                      where: { userId: viewerId },
                                      select: { value: true },
                                  },
                              }
                            : {}),
                    },
                },
                ...(viewerId
                    ? {
                          votes: {
                              where: { userId: viewerId },
                              select: { value: true },
                          },
                      }
                    : {}),
            },
        }),
        prisma.communityPost.count({ where }),
    ]);

    const enrichedPosts = posts.map((post) =>
        maskPostAuthor({
            ...post,
            author: mapCommunityPostUser(post.author),
            votes: viewerId ? (('votes' in post ? post.votes : undefined) ?? []) : [],
            myVote: viewerId ? (('votes' in post ? post.votes : undefined)?.[0]?.value ?? null) : null,
            comments: post.comments.map((comment) =>
                maskCommentAuthor({
                    ...comment,
                    author: mapCommunityPostUser(comment.author),
                    votes: viewerId ? (('votes' in comment ? comment.votes : undefined) ?? []) : [],
                    myVote: viewerId ? (('votes' in comment ? comment.votes : undefined)?.[0]?.value ?? null) : null,
                })
            ),
        })
    );

    return {
        posts: enrichedPosts,
        total,
        page,
        limit,
        hasMore: page * limit < total,
    };
}

export async function listTrendingTags(options: { limit?: number } = {}) {
    const limit = Math.min(Math.max(options.limit ?? 30, 1), 50);

    const posts = await prisma.communityPost.findMany({
        where: { status: CommunityPostStatus.ACTIVE, tags: { isEmpty: false } },
        select: { tags: true },
        orderBy: { createdAt: 'desc' },
        take: 500, // scan recent posts for tag frequency
    });

    const counts = new Map<string, number>();
    for (const post of posts) {
        for (const tag of post.tags) {
            counts.set(tag, (counts.get(tag) ?? 0) + 1);
        }
    }

    const trending = [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map(([tag, count]) => ({ tag, count }));

    return { tags: trending, total: trending.length };
}

export async function getCommunityPost(id: string, userId?: string | null) {
    const viewerId = userId ?? null;
    const post = await prisma.communityPost.findUnique({
        where: { id },
        include: {
            author: { select: COMMUNITY_POST_AUTHOR_SELECT },
            room: { select: { id: true, slug: true, name: true } },
            comments: {
                orderBy: { createdAt: 'asc' },
                take: 300,
                include: {
                    author: { select: COMMUNITY_POST_COMMENT_AUTHOR_SELECT },
                    // Skip vote probes for guests: Prisma omits undefined
                    // where-fields, so { userId: undefined } would return
                    // every vote and leak someone else's as myVote.
                    ...(viewerId
                        ? {
                              votes: {
                                  where: { userId: viewerId },
                                  select: { value: true },
                              },
                          }
                        : {}),
                },
            },
            ...(viewerId
                ? {
                      votes: {
                          where: { userId: viewerId },
                          select: { value: true },
                      },
                  }
                : {}),
        },
    });

    if (!post || post.status !== CommunityPostStatus.ACTIVE) {
        throw new AppError('Community post not found', 404);
    }

    const flat = post.comments.map((comment) =>
        maskCommentAuthor({
            ...comment,
            author: mapCommunityPostUser(comment.author),
            votes: viewerId ? (('votes' in comment ? comment.votes : undefined) ?? []) : [],
            myVote: viewerId ? (('votes' in comment ? comment.votes : undefined)?.[0]?.value ?? null) : null,
        })
    );
    const comments = threadCommunityComments(
        flat as Array<{ id: string; parentId: string | null; deletedAt: Date | null; [k: string]: unknown }>
    );

    return maskPostAuthor({
        ...post,
        author: mapCommunityPostUser(post.author),
        votes: viewerId ? (('votes' in post ? post.votes : undefined) ?? []) : [],
        myVote: viewerId ? (('votes' in post ? post.votes : undefined)?.[0]?.value ?? null) : null,
        comments,
    });
}

export async function createCommunityPost(input: {
    authorId: string;
    title: string;
    body: string;
    category?: CommunityPostCategory;
    tags?: string[];
    isAnonymous?: boolean;
    sourceOpportunityId?: string;
    roomId?: string | null;
}) {
    // sourceOpportunityId is a loose pointer (no FK): resolve slug-or-id to the
    // canonical opportunity so posts always point at a real listing. Unknown
    // ids are rejected; omitted ids stay null (room-only discussion).
    let canonicalOppId: string | null = null;
    if (input.sourceOpportunityId?.trim()) {
        const opp = await resolveOpportunity(input.sourceOpportunityId.trim());
        canonicalOppId = opp.id;
    }
    // Room posts must land in a live room so counters stay truthful.
    let canonicalRoomId: string | null = null;
    if (input.roomId?.trim()) {
        const room = await prisma.room.findUnique({
            where: { id: input.roomId.trim(), status: 'ACTIVE' },
            select: { id: true },
        });
        if (!room) throw new AppError('Room not found', 404);
        canonicalRoomId = room.id;
    }
    const isAnonymous = input.isAnonymous ?? false;
    // anonId is minted server-side; clients must never choose it.
    const anonId = isAnonymous ? mintAnonId() : null;
    const post = await prisma.$transaction(async (tx) => {
        const created = await tx.communityPost.create({
            data: {
                authorId: input.authorId,
                title: input.title.trim(),
                body: input.body.trim(),
                category: input.category ?? CommunityPostCategory.DISCUSSION,
                tags: input.tags ?? [],
                isAnonymous,
                anonId,
                sourceOpportunityId: canonicalOppId,
                roomId: canonicalRoomId,
                status: CommunityPostStatus.ACTIVE,
            },
            select: {
                id: true, title: true, body: true, category: true,
                tags: true, isAnonymous: true, anonId: true,
                likesCount: true, commentsCount: true, status: true,
                createdAt: true, updatedAt: true, expiredAt: true,
                sourceOpportunityId: true,
                roomId: true,
                author: { select: COMMUNITY_POST_AUTHOR_SELECT },
            },
        });

        // Bump the room's post counter when the post lands in a room
        if (canonicalRoomId) {
            await tx.room.update({
                where: { id: canonicalRoomId },
                data: { postCount: { increment: 1 } },
            });
        }

        return created;
    });

    return maskPostAuthor({
        ...post,
        author: mapCommunityPostUser(post.author),
        myVote: null,
        comments: [],
    });
}

export async function voteCommunityPost(input: {
    postId: string;
    userId: string;
}) {
    const post = await prisma.communityPost.findUnique({
        where: { id: input.postId, status: CommunityPostStatus.ACTIVE },
        select: { id: true, authorId: true, title: true, likesCount: true },
    });
    if (!post) throw new AppError('Post not found', 404);

    const existing = await prisma.communityPostVote.findUnique({
        where: { postId_userId: { postId: input.postId, userId: input.userId } },
        select: { id: true },
    });

    return prisma.$transaction(async (tx) => {
        if (existing) {
            // Toggle off — un-mark helpful
            await tx.communityPostVote.delete({ where: { id: existing.id } });
        } else {
            await tx.communityPostVote.create({
                data: { postId: input.postId, userId: input.userId, value: 1 },
            });
        }

        const grouped = await tx.communityPostVote.groupBy({
            by: ['value'],
            where: { postId: input.postId },
            _count: { _all: true },
        });

        const helpfulCount = grouped.find((g) => g.value === 1)?._count._all ?? 0;

        await tx.communityPost.update({
            where: { id: input.postId },
            data: { likesCount: helpfulCount },
        });

        // Notify the author on the first helpful mark (not on un-mark)
        if (!existing && post.authorId !== input.userId) {
            await tx.notification.create({
                data: {
                    userId: post.authorId,
                    type: NotificationType.ROOM_HELPFUL,
                    actorId: input.userId,
                    payload: { postId: input.postId, title: post.title.slice(0, 140) },
                },
            });
        }

        return { helpfulCount, isHelpful: !existing };
    });
}

export async function addCommunityPostComment(input: {
    postId: string;
    authorId: string;
    body: string;
    parentId?: string;
    isAnonymous?: boolean;
}) {
    const post = await prisma.communityPost.findUnique({
        where: { id: input.postId, status: CommunityPostStatus.ACTIVE },
        select: { id: true, commentsCount: true },
    });
    if (!post) throw new AppError('Post not found', 404);

    let parent: { id: string; authorId: string } | null = null;
    if (input.parentId) {
        parent = await prisma.communityPostComment.findFirst({
            where: { id: input.parentId, postId: input.postId, deletedAt: null },
            select: { id: true, authorId: true },
        });
        if (!parent) throw new AppError('Parent comment not found', 404);
    }

    const comment = await prisma.$transaction(async (tx) => {
        const created = await tx.communityPostComment.create({
            data: {
                postId: input.postId,
                authorId: input.authorId,
                body: input.body.trim(),
                parentId: parent?.id ?? null,
                isAnonymous: input.isAnonymous ?? false,
                anonId: input.isAnonymous ? mintAnonId() : null,
            },
            select: {
                id: true, body: true, isAnonymous: true, anonId: true,
                likesCount: true, createdAt: true, updatedAt: true,
                author: { select: COMMUNITY_POST_COMMENT_AUTHOR_SELECT },
            },
        });

        await tx.communityPost.update({
            where: { id: input.postId },
            data: { commentsCount: { increment: 1 } },
        });

        if (parent && parent.authorId !== input.authorId) {
            await tx.notification.create({
                data: {
                    userId: parent.authorId,
                    type: NotificationType.COMMENT_REPLY,
                    actorId: input.authorId,
                    /* No `commentId`. `Notification.commentId` is a foreign key
                     * to `OpportunityComment`, but `created` is a
                     * `CommunityPostComment`. Both are cuids from separate
                     * tables, so the reference could never resolve: the insert
                     * violated the FK and rolled back the whole transaction,
                     * which is why replying to a post comment silently failed.
                     * The excerpt in `payload` carries the content instead.
                     * A real deep link needs a `communityPostCommentId`
                     * relation on `Notification`. */
                    payload: { excerpt: input.body.slice(0, 140) },
                },
            });
        }

        return created;
    });

    return maskCommentAuthor({
        ...comment,
        author: mapCommunityPostUser(comment.author),
        myVote: null,
        replies: [],
    });
}

export async function voteCommunityPostComment(input: {
    commentId: string;
    userId: string;
}) {
    const comment = await prisma.communityPostComment.findUnique({
        where: { id: input.commentId },
        select: { id: true, postId: true, authorId: true, body: true, likesCount: true },
    });
    if (!comment) throw new AppError('Comment not found', 404);

    const existing = await prisma.communityPostVote.findUnique({
        where: { commentId_userId: { commentId: input.commentId, userId: input.userId } },
        select: { id: true },
    });

    return prisma.$transaction(async (tx) => {
        if (existing) {
            // Toggle off — un-mark helpful
            await tx.communityPostVote.delete({ where: { id: existing.id } });
        } else {
            await tx.communityPostVote.create({
                data: { commentId: input.commentId, userId: input.userId, value: 1 },
            });
        }

        const grouped = await tx.communityPostVote.groupBy({
            by: ['value'],
            where: { commentId: input.commentId },
            _count: { _all: true },
        });

        const helpfulCount = grouped.find((g) => g.value === 1)?._count._all ?? 0;

        await tx.communityPostComment.update({
            where: { id: input.commentId },
            data: { likesCount: helpfulCount },
        });

        // Notify the comment author on the first helpful mark (not on un-mark)
        if (!existing && comment.authorId !== input.userId) {
            await tx.notification.create({
                data: {
                    userId: comment.authorId,
                    type: NotificationType.ROOM_HELPFUL,
                    actorId: input.userId,
                    payload: { postId: comment.postId, commentId: input.commentId, excerpt: comment.body.slice(0, 140) },
                },
            });
        }

        return { helpfulCount, isHelpful: !existing };
    });
}

export async function deleteCommunityPostComment(input: {
    commentId: string;
    userId: string;
    postId: string;
}) {
    const comment = await prisma.communityPostComment.findFirst({
        where: {
            id: input.commentId,
            postId: input.postId,
            deletedAt: null,
        },
        select: { id: true, authorId: true },
    });
    if (!comment) throw new AppError('Comment not found', 404);
    if (comment.authorId !== input.userId) {
        throw new AppError('You can only delete your own comments', 403);
    }

    await prisma.$transaction(async (tx) => {
        await tx.communityPostComment.update({
            where: { id: comment.id },
            data: { deletedAt: new Date() },
        });
        await tx.communityPost.update({
            where: { id: input.postId },
            data: { commentsCount: { decrement: 1 } },
        });
    });
}

export async function getContributorProfile(userId: string, options: { page?: number; limit?: number } = {}) {
    const page = options.page ?? 1;
    const limit = Math.min(Math.max(options.limit ?? 20, 1), 50);
    const skip = (page - 1) * limit;

    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
            id: true,
            username: true,
            trustLevel: true,
            createdAt: true,
        },
    });
    if (!user) throw new AppError('Contributor not found', 404);

    const [totalContributed, totalPublished] = await Promise.all([
        prisma.rawOpportunity.count({ where: { createdByUserId: userId } }),
        prisma.opportunity.count({
            where: {
                rawIngestions: { some: { createdByUserId: userId } },
                status: 'PUBLISHED',
                deletedAt: null,
            },
        }),
    ]);

    const opportunities = await prisma.opportunity.findMany({
        where: {
            rawIngestions: { some: { createdByUserId: userId } },
            status: 'PUBLISHED',
            deletedAt: null,
        },
        select: {
            id: true,
            slug: true,
            title: true,
            company: true,
            category: true,
            recruitmentMethod: true,
            status: true,
            description: true,
            allowedDegrees: true,
            allowedCourses: true,
            allowedPassoutYears: true,
            requiredSkills: true,
            locations: true,
            workMode: true,
            salaryMin: true,
            salaryMax: true,
            salaryRange: true,
            stipend: true,
            employmentTypes: true,
            experienceMin: true,
            experienceMax: true,
            tags: true,
            sourceLink: true,
            applyLink: true,
            linkHealth: true,
            verificationFailures: true,
            postedAt: true,
            publishedAt: true,
            expiresAt: true,
            sharesCount: true,
            savesCount: true,
            clicksCount: true,
            commentsCount: true,
            trendingScore: true,
        },
        orderBy: { publishedAt: 'desc' },
        skip,
        take: limit,
    });

    return {
        user: {
            ...user,
            stats: {
                totalContributed,
                totalPublished,
                approvalRate: totalContributed > 0 ? Math.round((totalPublished / totalContributed) * 100) : 0,
            },
        },
        opportunities,
        page,
        total: totalPublished,
        hasMore: skip + opportunities.length < totalPublished,
    };
}
