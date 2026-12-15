import prisma from '../../database/prisma';
import { AppError } from '../../../middleware/errorHandler';
import { slugify } from '@fresherflow/utils';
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
// PHASE 3: ROOMS (Persistent Communities)
// ========================================

export async function listRooms(options: {
    page?: number;
    limit?: number;
    type?: string;
    search?: string;
    sort?: 'popular' | 'newest';
    userId?: string | null;
}) {
    const page = Math.max(Math.floor(options.page ?? 1), 1);
    const limit = Math.min(Math.max(options.limit ?? 20, 1), 50);
    const skip = (page - 1) * limit;

    const where: Prisma.RoomWhereInput = { status: 'ACTIVE', isPublic: true };

    // Rooms are communities described by free-form tags now, so filter on tags
    // instead of the removed RoomType enum. Normalise the same way tags are
    // stored (lowercase, #-stripped) so 'TCS'/'#tcs' match stored 'tcs'; a
    // type that normalises to empty applies no tag filter (like blank search).
    if (options.type) {
        const [typeTag] = normaliseRoomTags([options.type]);
        if (typeTag) where.tags = { has: typeTag };
    }
    if (options.search && options.search.trim().length > 0) {
        const term = options.search.trim().slice(0, 100);
        where.OR = [
            { name: { contains: term, mode: 'insensitive' } },
            { description: { contains: term, mode: 'insensitive' } },
            { tags: { has: term.toLowerCase() } },
        ];
    }

    const orderBy = options.sort === 'newest'
        ? { createdAt: 'desc' as const }
        : { memberCount: 'desc' as const };

    const [rooms, total] = await Promise.all([
        prisma.room.findMany({
            where,
            orderBy,
            skip,
            take: limit,
            include: {
                createdBy: { select: COMMUNITY_POST_AUTHOR_SELECT },
                ...(options.userId ? {
                    members: {
                        where: { userId: options.userId },
                        select: { role: true },
                        take: 1,
                    },
                } : {}),
            },
        }),
        prisma.room.count({ where }),
    ]);

    // "Active this week" — one aggregate query over the listed rooms
    const roomIds = rooms.map((room) => room.id);
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const activeRoomIds = new Set<string>();
    if (roomIds.length > 0) {
        const [recentPosts, recentComments] = await Promise.all([
            prisma.communityPost.groupBy({
                by: ['roomId'],
                where: { roomId: { in: roomIds }, createdAt: { gte: sevenDaysAgo }, status: 'ACTIVE' },
                _count: { _all: true },
            }),
            prisma.communityPostComment.groupBy({
                by: ['postId'],
                where: { createdAt: { gte: sevenDaysAgo }, deletedAt: null, post: { roomId: { in: roomIds } } },
                _count: { _all: true },
            }),
        ]);
        for (const row of recentPosts) if (row.roomId) activeRoomIds.add(row.roomId);
        if (recentComments.length > 0) {
            const commentPostIds = recentComments.map((row) => row.postId);
            const postsOfComments = await prisma.communityPost.findMany({
                where: { id: { in: commentPostIds }, roomId: { in: roomIds } },
                select: { roomId: true },
                distinct: ['roomId'],
            });
            for (const row of postsOfComments) if (row.roomId) activeRoomIds.add(row.roomId);
        }
    }

    return {
        rooms: rooms.map((room) => ({
            ...room,
            createdBy: room.createdBy ? mapCommunityPostUser(room.createdBy) : null,
            isMember: options.userId ? (('members' in room ? room.members : undefined)?.length ?? 0) > 0 : false,
            memberRole: options.userId ? (('members' in room ? room.members : undefined)?.[0]?.role ?? null) : null,
            lastActiveThisWeek: activeRoomIds.has(room.id),
        })),
        total,
        page,
        limit,
        hasMore: page * limit < total,
    };
}

export async function getRoom(slug: string, userId?: string | null) {
    const room = await prisma.room.findUnique({
        where: { slug, status: 'ACTIVE' },
        include: {
            createdBy: { select: COMMUNITY_POST_AUTHOR_SELECT },
            ...(userId ? {
                members: {
                    where: { userId },
                    select: { role: true },
                    take: 1,
                },
            } : {}),
        },
    });
    if (!room) throw new AppError('Room not found', 404);

    const viewerId = userId ?? null;

    // Get recent posts
    const recentPosts = await prisma.communityPost.findMany({
        where: { roomId: room.id, status: 'ACTIVE' },
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: {
            author: { select: COMMUNITY_POST_AUTHOR_SELECT },
            // Skip the vote probe for guests: Prisma omits undefined
            // where-fields, so { userId: undefined } would return every
            // vote and present someone else's as the guest's myVote.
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

    // Get recent members
    const members = await prisma.roomMember.findMany({
        where: { roomId: room.id },
        orderBy: { joinedAt: 'desc' },
        take: 20,
        include: {
            user: { select: COMMUNITY_POST_AUTHOR_SELECT },
        },
    });

    // "Active this week" — members who posted or commented in the last 7 days
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const memberIds = members.map((m) => m.userId);
    const activeThisWeekUserIds = new Set<string>();
    if (memberIds.length > 0) {
        const [activePosters, activeCommenters] = await Promise.all([
            prisma.communityPost.findMany({
                where: { roomId: room.id, authorId: { in: memberIds }, createdAt: { gte: sevenDaysAgo }, status: 'ACTIVE' },
                select: { authorId: true },
                distinct: ['authorId'],
            }),
            prisma.communityPostComment.findMany({
                where: { authorId: { in: memberIds }, createdAt: { gte: sevenDaysAgo }, deletedAt: null, post: { roomId: room.id } },
                select: { authorId: true },
                distinct: ['authorId'],
            }),
        ]);
        for (const row of activePosters) activeThisWeekUserIds.add(row.authorId);
        for (const row of activeCommenters) activeThisWeekUserIds.add(row.authorId);
    }

    return {
        room: {
            ...room,
            createdBy: room.createdBy ? mapCommunityPostUser(room.createdBy) : null,
            isMember: userId ? (('members' in room ? room.members : undefined)?.length ?? 0) > 0 : false,
            memberRole: userId ? (('members' in room ? room.members : undefined)?.[0]?.role ?? null) : null,
            lastActiveThisWeek: activeThisWeekUserIds.size > 0,
        },
        recentPosts: recentPosts.map((post) => ({
            ...post,
            author: mapCommunityPostUser(post.author),
            votes: viewerId ? (('votes' in post ? post.votes : undefined) ?? []) : [],
            myVote: viewerId ? (('votes' in post ? post.votes : undefined)?.[0]?.value ?? null) : null,
        })),
        members: members.map((m) => ({
            user: mapCommunityPostUser(m.user),
            role: m.role,
            joinedAt: m.joinedAt.toISOString(),
            activeThisWeek: activeThisWeekUserIds.has(m.userId),
        })),
        activeThisWeekUserIds: Array.from(activeThisWeekUserIds),
    };
}

export async function listRoomMembers(
    roomId: string,
    options: { page?: number; limit?: number } = {}
) {
    const room = await prisma.room.findUnique({ where: { id: roomId, status: 'ACTIVE' }, select: { id: true } });
    if (!room) throw new AppError('Room not found', 404);

    const page = Math.max(options.page ?? 1, 1);
    const limit = Math.min(Math.max(options.limit ?? 20, 1), 50);
    const skip = (page - 1) * limit;

    const where = { roomId: room.id };
    const [rows, total] = await Promise.all([
        prisma.roomMember.findMany({
            where,
            orderBy: { joinedAt: 'desc' },
            skip,
            take: limit,
            include: {
                user: { select: COMMUNITY_POST_AUTHOR_SELECT },
            },
        }),
        prisma.roomMember.count({ where }),
    ]);

    // "Active this week" — members who posted or commented in the last 7 days
    // (same computation as getRoom, scoped to the returned page).
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const memberIds = rows.map((m) => m.userId);
    const activeThisWeekUserIds = new Set<string>();
    if (memberIds.length > 0) {
        const [activePosters, activeCommenters] = await Promise.all([
            prisma.communityPost.findMany({
                where: { roomId: room.id, authorId: { in: memberIds }, createdAt: { gte: sevenDaysAgo }, status: 'ACTIVE' },
                select: { authorId: true },
                distinct: ['authorId'],
            }),
            prisma.communityPostComment.findMany({
                where: { authorId: { in: memberIds }, createdAt: { gte: sevenDaysAgo }, deletedAt: null, post: { roomId: room.id } },
                select: { authorId: true },
                distinct: ['authorId'],
            }),
        ]);
        for (const row of activePosters) activeThisWeekUserIds.add(row.authorId);
        for (const row of activeCommenters) activeThisWeekUserIds.add(row.authorId);
    }

    return {
        members: rows.map((m) => ({
            user: mapCommunityPostUser(m.user),
            role: m.role,
            joinedAt: m.joinedAt.toISOString(),
            activeThisWeek: activeThisWeekUserIds.has(m.userId),
        })),
        total,
        page,
        limit,
        hasMore: page * limit < total,
    };
}

/**
 * Normalise room tags to lowercase, `#`-stripped, de-duplicated, non-empty strings.
 * A room is described by free-form community tags, so we only enforce shape here —
 * there is no allowlist of valid tags by design.
 */
export function normaliseRoomTags(tags: string[] | undefined): string[] {
    if (!Array.isArray(tags)) return [];
    const seen = new Set<string>();
    for (const tag of tags.slice(0, 30)) {
        if (typeof tag !== 'string') continue;
        const cleaned = tag.trim().replace(/^#+/, '').toLowerCase();
        if (!cleaned || cleaned.length > 50) continue;
        seen.add(cleaned);
    }
    return [...seen];
}

export async function createRoom(input: {
    createdByUserId: string;
    name: string;
    description?: string;
    icon?: string;
    /** Free-form community tags: #2026, #mca, #swe, #hyderabad. Replaces RoomType. */
    tags?: string[];
}) {
    const name = input.name.trim();
    if (name.length < 2 || name.length > 100) throw new AppError('Invalid room name', 400);
    const slug = slugify(input.name);
    if (!slug) throw new AppError('Invalid room name', 400);

    const existing = await prisma.room.findUnique({ where: { slug }, select: { id: true } });
    if (existing) throw new AppError('A room with this name already exists', 409);

    const room = await prisma.$transaction(async (tx) => {
        const created = await tx.room.create({
            data: {
                slug,
                name: input.name.trim(),
                description: input.description?.trim() || null,
                icon: input.icon || null,
                tags: normaliseRoomTags(input.tags),
                createdByUserId: input.createdByUserId,
                memberCount: 1,
            },
            include: {
                createdBy: { select: COMMUNITY_POST_AUTHOR_SELECT },
            },
        });

        // Auto-join the creator as admin
        await tx.roomMember.create({
            data: {
                roomId: created.id,
                userId: input.createdByUserId,
                role: 'ADMIN',
            },
        });

        return created;
    });

    return {
        ...room,
        createdBy: room.createdBy ? mapCommunityPostUser(room.createdBy) : null,
        isMember: true,
        memberRole: 'ADMIN',
    };
}

export async function joinRoom(input: { slug: string; userId: string }) {
    const room = await prisma.room.findUnique({
        where: { slug: input.slug, status: 'ACTIVE' },
        select: { id: true },
    });
    if (!room) throw new AppError('Room not found', 404);

    const existing = await prisma.roomMember.findUnique({
        where: { roomId_userId: { roomId: room.id, userId: input.userId } },
        select: { id: true },
    });
    if (existing) return { joined: true, message: 'Already a member' };

    // The find above runs outside the transaction, so rapid repeat joins can
    // race past it. The @@unique([roomId, userId]) constraint is the real
    // dedupe: a lost race surfaces as P2002, which is the same idempotent
    // "already a member" outcome, not a server error. memberCount is only
    // incremented on an actual insert, so it stays correct.
    try {
        await prisma.$transaction(async (tx) => {
            await tx.roomMember.create({
                data: { roomId: room.id, userId: input.userId },
            });
            await tx.room.update({
                where: { id: room.id },
                data: { memberCount: { increment: 1 } },
            });
        });
    } catch (error) {
        if (typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2002') {
            return { joined: true, message: 'Already a member' };
        }
        throw error;
    }

    return { joined: true };
}

export async function leaveRoom(input: { slug: string; userId: string }) {
    const room = await prisma.room.findUnique({
        where: { slug: input.slug, status: 'ACTIVE' },
        select: { id: true },
    });
    if (!room) throw new AppError('Room not found', 404);

    const existing = await prisma.roomMember.findUnique({
        where: { roomId_userId: { roomId: room.id, userId: input.userId } },
        select: { id: true, role: true },
    });
    if (!existing) return { left: true, message: 'Not a member' };
    if (existing.role === 'ADMIN') throw new AppError('Admins cannot leave their own room', 400);

    // Mirror of joinRoom: the find above is outside the transaction, so rapid
    // repeat leaves can race. A lost race surfaces as P2025 on the delete,
    // which is the same idempotent "not a member" outcome. The counter guard
    // (memberCount > 0) keeps a drifted counter from going negative.
    try {
        await prisma.$transaction(async (tx) => {
            await tx.roomMember.delete({ where: { id: existing.id } });
            await tx.room.updateMany({
                where: { id: room.id, memberCount: { gt: 0 } },
                data: { memberCount: { decrement: 1 } },
            });
        });
    } catch (error) {
        if (typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2025') {
            return { left: true, message: 'Not a member' };
        }
        throw error;
    }

    return { left: true };
}

export async function listRoomPosts(slug: string, options: { page?: number; limit?: number; userId?: string | null } = {}) {
    const room = await prisma.room.findUnique({ where: { slug, status: 'ACTIVE' }, select: { id: true } });
    if (!room) throw new AppError('Room not found', 404);

    const page = options.page ?? 1;
    const limit = Math.min(Math.max(options.limit ?? 20, 1), 50);
    const skip = (page - 1) * limit;

    const where = { roomId: room.id, status: 'ACTIVE' as const };
    const viewerId = options.userId ?? null;

    const [posts, total] = await Promise.all([
        prisma.communityPost.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            skip,
            take: limit,
            include: {
                author: { select: COMMUNITY_POST_AUTHOR_SELECT },
                // Same thread preview as the main feed (first 10, oldest
                // first): room posts render in the shared PostCard, so they
                // must carry the same shape — a thread that expands to nothing
                // is a dead end.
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

    return {
        posts: posts.map((post) =>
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
                        myVote: viewerId
                            ? (('votes' in comment ? comment.votes : undefined)?.[0]?.value ?? null)
                            : null,
                    })
                ),
            })
        ),
        total,
        page,
        limit,
        hasMore: page * limit < total,
    };
}

// ========================================
// PHASE 9: room update / archive (tags)
// ========================================
// Tags describe the community ("tcs", "2026", "hyderabad") — they are display
// metadata only and NEVER execute matching. There is no code path that reads
// Room.tags to auto-attach opportunities. Surfacing is always deliberate:
// a member SHAREs or a moderator PINs via the functions below.

export async function updateRoom(
    roomId: string,
    input: { name?: string; description?: string | null; icon?: string | null; tags?: string[] }
) {
    const room = await prisma.room.findUnique({ where: { id: roomId }, select: { id: true } });
    if (!room) throw new AppError('Room not found', 404);
    const data: { name?: string; description?: string | null; icon?: string | null; tags?: string[] } = {};
    if (input.name !== undefined) {
        const name = input.name.trim();
        if (name.length < 2 || name.length > 100) throw new AppError('Invalid room name', 400);
        data.name = name;
    }
    if (input.description !== undefined) data.description = input.description?.trim() || null;
    if (input.icon !== undefined) data.icon = input.icon || null;
    if (input.tags !== undefined) data.tags = normaliseRoomTags(input.tags);
    if (Object.keys(data).length === 0) throw new AppError('Nothing to update', 400);
    const updated = await prisma.room.update({
        where: { id: roomId },
        data,
        include: { createdBy: { select: COMMUNITY_POST_AUTHOR_SELECT } },
    });
    return {
        ...updated,
        createdBy: updated.createdBy ? mapCommunityPostUser(updated.createdBy) : null,
    };
}

export async function archiveRoom(roomId: string) {
    const room = await prisma.room.findUnique({ where: { id: roomId }, select: { id: true, status: true } });
    if (!room) throw new AppError('Room not found', 404);
    if (room.status === 'ARCHIVED') return room;
    if (room.status === 'DELETED') throw new AppError('Room is deleted', 409);
    return prisma.room.update({ where: { id: roomId }, data: { status: 'ARCHIVED' } });
}

export async function restoreRoom(roomId: string) {
    const room = await prisma.room.findUnique({ where: { id: roomId }, select: { id: true, status: true } });
    if (!room) throw new AppError('Room not found', 404);
    if (room.status === 'ACTIVE') return room;
    if (room.status === 'DELETED') throw new AppError('Room is deleted', 409);
    return prisma.room.update({ where: { id: roomId }, data: { status: 'ACTIVE' } });
}

// ========================================
// PHASE 9: deliberate room↔opportunity sharing
// ========================================
// RoomOpportunity rows are created ONLY here — by an explicit member share
// (SHARED) or moderator pin (PINNED). Tags never create rows. Personal
// matching is SavedSearch's job; a room is a place people gather.

const ROOM_OPPORTUNITY_SELECT = {
    reason: true,
    createdAt: true,
    opportunity: {
        select: {
            id: true, slug: true, title: true, company: true, locations: true,
            salaryRange: true, status: true, postedAt: true, expiresAt: true,
        },
    },
    addedBy: { select: COMMUNITY_POST_AUTHOR_SELECT },
} as const;

async function requireRoomMembership(roomId: string, userId: string) {
    const member = await prisma.roomMember.findUnique({
        where: { roomId_userId: { roomId, userId } },
        select: { id: true, role: true },
    });
    if (!member) throw new AppError('Join the room before sharing', 403);
    return member;
}

async function requireRoomModerator(roomId: string, userId: string) {
    const member = await prisma.roomMember.findUnique({
        where: { roomId_userId: { roomId, userId } },
        select: { id: true, role: true },
    });
    if (!member || (member.role !== 'ADMIN' && member.role !== 'MODERATOR')) {
        throw new AppError('Moderator role required', 403);
    }
    return member;
}

export async function listRoomOpportunities(
    slug: string,
    options: { page?: number; limit?: number; reason?: 'PINNED' | 'SHARED' } = {}
) {
    const room = await prisma.room.findUnique({ where: { slug, status: 'ACTIVE' }, select: { id: true } });
    if (!room) throw new AppError('Room not found', 404);
    const page = Math.max(options.page ?? 1, 1);
    const limit = Math.min(Math.max(options.limit ?? 20, 1), 50);
    const skip = (page - 1) * limit;
    const where = { roomId: room.id, ...(options.reason ? { reason: options.reason as 'PINNED' | 'SHARED' } : {}) };
    const [rows, total] = await Promise.all([
        prisma.roomOpportunity.findMany({
            where,
            orderBy: [{ reason: 'asc' }, { createdAt: 'desc' }],
            skip,
            take: limit,
            select: ROOM_OPPORTUNITY_SELECT,
        }),
        prisma.roomOpportunity.count({ where }),
    ]);
    return {
        opportunities: rows.map((r) => ({
            reason: r.reason,
            createdAt: r.createdAt,
            addedBy: r.addedBy ? mapCommunityPostUser(r.addedBy) : null,
            opportunity: r.opportunity,
        })),
        total,
        page,
        limit,
        hasMore: page * limit < total,
    };
}

export async function shareRoomOpportunity(input: { slug: string; opportunityId: string; userId: string }) {
    const room = await prisma.room.findUnique({ where: { slug: input.slug, status: 'ACTIVE' }, select: { id: true } });
    if (!room) throw new AppError('Room not found', 404);
    await requireRoomMembership(room.id, input.userId);
    // Resolve slug-or-URL to the canonical opportunity so shares always point
    // at the correct Opportunity context.
    const opportunity = await resolveOpportunity(input.opportunityId);
    const existing = await prisma.roomOpportunity.findUnique({
        where: { roomId_opportunityId: { roomId: room.id, opportunityId: opportunity.id } },
        select: { reason: true },
    });
    if (existing) return { shared: true, deduped: true, reason: existing.reason, opportunityId: opportunity.id };
    // Mirror joinRoom: the dedupe find above runs outside the transaction, so
    // a concurrent share can win the race and this create surfaces P2002 on
    // the @@id([roomId, opportunityId]) PK. The catch sits OUTSIDE the
    // $transaction (as in joinRoom) so the aborted tx rolls back cleanly in
    // Postgres and opportunityCount is never incremented for the loser. The
    // winner's reason is re-read so a PINNED winner is not downgraded/reported
    // as SHARED; the SHARED fallback covers a row that is somehow already gone.
    try {
        await prisma.$transaction(async (tx) => {
            await tx.roomOpportunity.create({
                data: { roomId: room.id, opportunityId: opportunity.id, reason: 'SHARED', addedByUserId: input.userId },
            });
            await tx.room.update({ where: { id: room.id }, data: { opportunityCount: { increment: 1 } } });
        });
    } catch (error) {
        if (typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2002') {
            const raced = await prisma.roomOpportunity.findUnique({
                where: { roomId_opportunityId: { roomId: room.id, opportunityId: opportunity.id } },
                select: { reason: true },
            });
            return { shared: true, deduped: true, reason: raced?.reason ?? 'SHARED', opportunityId: opportunity.id };
        }
        throw error;
    }
    return { shared: true, deduped: false, reason: 'SHARED' as const, opportunityId: opportunity.id };
}

export async function pinRoomOpportunity(input: { slug: string; opportunityId: string; userId: string }) {
    const room = await prisma.room.findUnique({ where: { slug: input.slug, status: 'ACTIVE' }, select: { id: true } });
    if (!room) throw new AppError('Room not found', 404);
    await requireRoomModerator(room.id, input.userId);
    const opportunity = await resolveOpportunity(input.opportunityId);
    // Mirror joinRoom: the findUnique inside the tx is not a lock, so a
    // concurrent share/pin can win the race and the create (or promotion)
    // surfaces P2002 on the @@id([roomId, opportunityId]) PK. The catch sits
    // OUTSIDE the $transaction (as in joinRoom) so the aborted tx rolls back
    // cleanly in Postgres and opportunityCount is never incremented for the
    // loser; P2002 maps to the same created:false no-op the already-PINNED
    // branch produces.
    let result: { created: boolean; promoted?: boolean };
    try {
        result = await prisma.$transaction(async (tx) => {
            const existing = await tx.roomOpportunity.findUnique({
                where: { roomId_opportunityId: { roomId: room.id, opportunityId: opportunity.id } },
                select: { reason: true },
            });
            if (existing) {
                if (existing.reason === 'PINNED') return { created: false };
                // Promotion touches only reason: addedByUserId keeps pointing
                // at the original sharer, not the pinner.
                await tx.roomOpportunity.update({
                    where: { roomId_opportunityId: { roomId: room.id, opportunityId: opportunity.id } },
                    data: { reason: 'PINNED' },
                });
                return { created: false, promoted: true };
            }
            await tx.roomOpportunity.create({
                data: { roomId: room.id, opportunityId: opportunity.id, reason: 'PINNED', addedByUserId: input.userId },
            });
            await tx.room.update({ where: { id: room.id }, data: { opportunityCount: { increment: 1 } } });
            return { created: true };
        });
    } catch (error) {
        if (typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2002') {
            return { pinned: true, opportunityId: opportunity.id, created: false };
        }
        throw error;
    }
    return { pinned: true, opportunityId: opportunity.id, ...result };
}

export async function removeRoomOpportunity(input: { slug: string; opportunityId: string; userId: string }) {
    const room = await prisma.room.findUnique({ where: { slug: input.slug, status: 'ACTIVE' }, select: { id: true } });
    if (!room) throw new AppError('Room not found', 404);
    const opportunity = await resolveOpportunity(input.opportunityId);
    const existing = await prisma.roomOpportunity.findUnique({
        where: { roomId_opportunityId: { roomId: room.id, opportunityId: opportunity.id } },
        select: { reason: true, addedByUserId: true },
    });
    if (!existing) throw new AppError('Opportunity is not in this room', 404);
    // PINNED rows need a moderator; a member may remove their own SHARED
    // row — but only while still a member, so the owner path goes through
    // requireRoomMembership (an ex-member owner gets its 403). Anyone else
    // needs a moderator. Precedence stays: room 404 -> opportunity resolve
    // -> not-in-room 404 -> PINNED moderator / SHARED owner membership /
    // others moderator.
    if (existing.reason === 'PINNED') {
        await requireRoomModerator(room.id, input.userId);
    } else if (existing.addedByUserId === input.userId) {
        await requireRoomMembership(room.id, input.userId);
    } else {
        await requireRoomModerator(room.id, input.userId);
    }
    await prisma.$transaction(async (tx) => {
        await tx.roomOpportunity.delete({
            where: { roomId_opportunityId: { roomId: room.id, opportunityId: opportunity.id } },
        });
        // Mirror leaveRoom: guard the decrement with opportunityCount > 0 so
        // a drifted counter floors at 0 instead of going negative.
        await tx.room.updateMany({
            where: { id: room.id, opportunityCount: { gt: 0 } },
            data: { opportunityCount: { decrement: 1 } },
        });
    });
    return { removed: true, opportunityId: opportunity.id };
}

