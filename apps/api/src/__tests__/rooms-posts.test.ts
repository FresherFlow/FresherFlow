import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Room posts slice of rooms.service.ts (getRoom recentPosts / listRoomPosts).
 *
 * Seam: the public exports observed at the mocked Prisma boundary
 * (infrastructure/database/prisma), exactly as in rooms-membership.test.ts
 * and rooms-sharing.test.ts. Expected values are independent literals.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        room: {
            findUnique: vi.fn(),
        },
        roomMember: {
            findMany: vi.fn(),
        },
        communityPost: {
            findMany: vi.fn(),
            count: vi.fn(),
        },
        communityPostComment: {
            findMany: vi.fn(),
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        $transaction: vi.fn() as any,
    };
    prismaMock.$transaction.mockImplementation(async (cb: (tx: typeof prismaMock) => unknown) => cb(prismaMock));
    return { prismaMock };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
    prisma: h.prismaMock,
}));

vi.mock('@fresherflow/database', async () => ({
    ...(await import('./helpers/dbEnums')),
    prisma: h.prismaMock,
    redis: {},
}));

import { getRoom, listRoomPosts } from '../infrastructure/services/community/rooms.service';

const { prismaMock } = h;

const ROOM_ID = 'room-1';
const SLUG = 'backend-2026';
const USER_ID = 'user-1';

function authorRow(id: string, avatarUrl: string | null = null) {
    return { id, fullName: `Name ${id}`, username: `user_${id}`, profile: { avatarUrl } };
}

function roomPostRow(overrides: Record<string, unknown> = {}) {
    return {
        id: 'post-1',
        roomId: ROOM_ID,
        title: 'My first post',
        body: 'Hello world',
        status: 'ACTIVE',
        isAnonymous: false,
        anonId: null,
        createdAt: new Date('2026-04-01T10:00:00.000Z'),
        updatedAt: new Date('2026-04-01T10:00:00.000Z'),
        author: authorRow('user-9'),
        votes: [{ value: 1 }],
        comments: [
            {
                id: 'c1',
                postId: 'post-1',
                body: 'nice',
                parentId: null,
                deletedAt: null,
                isAnonymous: false,
                anonId: null,
                createdAt: new Date('2026-04-01T11:00:00.000Z'),
                updatedAt: new Date('2026-04-01T11:00:00.000Z'),
                author: authorRow('user-2'),
                votes: [{ value: -1 }],
            },
        ],
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.$transaction.mockImplementation(async (cb: (tx: typeof prismaMock) => unknown) => cb(prismaMock));
    prismaMock.room.findUnique.mockResolvedValue({
        id: ROOM_ID,
        slug: SLUG,
        createdBy: authorRow('user-9'),
    });
    prismaMock.roomMember.findMany.mockResolvedValue([]);
    prismaMock.communityPost.findMany.mockResolvedValue([roomPostRow()]);
    prismaMock.communityPost.count.mockResolvedValue(1);
    prismaMock.communityPostComment.findMany.mockResolvedValue([]);
});

describe('getRoom recentPosts vote probe', () => {
    // Fix: guest myVote leak in rooms — Prisma omits undefined where-fields,
    // so probing votes with { userId: undefined } returns every vote and
    // presents someone else's as the guest's. Guests must get no probe and
    // votes [] / myVote null even if the row carries another user's vote.
    it('does not leak another user\'s vote to guests (no vote probe, votes [], myVote null)', async () => {
        const result = await getRoom(SLUG, null);

        const recentPostsArg = prismaMock.communityPost.findMany.mock.calls[0][0];
        expect(recentPostsArg.include.votes).toBeUndefined();
        expect(result.recentPosts[0].myVote).toBeNull();
        expect(result.recentPosts[0].votes).toEqual([]);
    });

    it('scopes the vote probe to the signed-in viewer and preserves myVote', async () => {
        const result = await getRoom(SLUG, USER_ID);

        const recentPostsArg = prismaMock.communityPost.findMany.mock.calls[0][0];
        expect(recentPostsArg.include.votes).toEqual({ where: { userId: USER_ID }, select: { value: true } });
        expect(result.recentPosts[0].myVote).toBe(1);
        expect(result.recentPosts[0].votes).toEqual([{ value: 1 }]);
    });
});

describe('listRoomPosts vote probes', () => {
    // Fix: guest myVote leak in rooms — same undefined-userId probe bug at
    // post and comment level. Guests get no probe; votes [] / myVote null.
    it('does not leak another user\'s vote to guests (no vote probe, votes [], myVote null)', async () => {
        const result = await listRoomPosts(SLUG, { userId: null });

        const arg = prismaMock.communityPost.findMany.mock.calls[0][0];
        expect(arg.include.votes).toBeUndefined();
        expect(arg.include.comments.include.votes).toBeUndefined();
        expect(result.posts[0].myVote).toBeNull();
        expect(result.posts[0].votes).toEqual([]);
        expect(result.posts[0].comments[0].myVote).toBeNull();
        expect(result.posts[0].comments[0].votes).toEqual([]);
    });

    it('scopes the vote probes to the signed-in viewer and preserves myVote', async () => {
        const result = await listRoomPosts(SLUG, { userId: USER_ID });

        const arg = prismaMock.communityPost.findMany.mock.calls[0][0];
        expect(arg.include.votes).toEqual({ where: { userId: USER_ID }, select: { value: true } });
        expect(arg.include.comments.include.votes).toEqual({ where: { userId: USER_ID }, select: { value: true } });
        expect(result.posts[0].myVote).toBe(1);
        expect(result.posts[0].votes).toEqual([{ value: 1 }]);
        expect(result.posts[0].comments[0].myVote).toBe(-1);
        expect(result.posts[0].comments[0].votes).toEqual([{ value: -1 }]);
    });
});
