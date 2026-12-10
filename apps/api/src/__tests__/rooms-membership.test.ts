import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Membership slice of rooms.service.ts (joinRoom / leaveRoom / listRoomMembers).
 *
 * Scoped slice of a disproportionate file (661 lines, 0.54% line coverage
 * before this suite): membership is one coherent concern with the highest-risk
 * branches — idempotent joins/leaves racing the @@unique constraint
 * (P2002 / P2025), the admin-cannot-leave guard, memberCount bookkeeping, and
 * the paginated member list with its active-this-week computation.
 *
 * Seam: the public exports observed at the mocked Prisma boundary
 * (infrastructure/database/prisma, the same object handed to $transaction
 * callbacks). Expected values are independent literals.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        room: {
            findUnique: vi.fn(),
            update: vi.fn(),
            updateMany: vi.fn(),
        },
        roomMember: {
            findUnique: vi.fn(),
            findMany: vi.fn(),
            count: vi.fn(),
            create: vi.fn(),
            delete: vi.fn(),
        },
        communityPost: {
            findMany: vi.fn(),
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

import { joinRoom, leaveRoom, listRoomMembers } from '../infrastructure/services/community/rooms.service';

const { prismaMock } = h;

const ROOM_ID = 'room-1';
const SLUG = 'backend-2026';
const USER_ID = 'user-1';

function authorRow(id: string, avatarUrl: string | null = null) {
    return { id, fullName: `Name ${id}`, username: `user_${id}`, profile: { avatarUrl } };
}

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.$transaction.mockImplementation(async (cb: (tx: typeof prismaMock) => unknown) => cb(prismaMock));
    prismaMock.room.findUnique.mockResolvedValue({ id: ROOM_ID });
    prismaMock.roomMember.findUnique.mockResolvedValue(null);
    prismaMock.roomMember.create.mockResolvedValue({ id: 'member-new' });
    prismaMock.roomMember.delete.mockResolvedValue({ id: 'member-1' });
    prismaMock.room.update.mockResolvedValue({ id: ROOM_ID });
    prismaMock.room.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.roomMember.findMany.mockResolvedValue([]);
    prismaMock.roomMember.count.mockResolvedValue(0);
    prismaMock.communityPost.findMany.mockResolvedValue([]);
    prismaMock.communityPostComment.findMany.mockResolvedValue([]);
});

describe('joinRoom', () => {
    it('throws 404 when the room does not exist', async () => {
        prismaMock.room.findUnique.mockResolvedValue(null);

        await expect(joinRoom({ slug: SLUG, userId: USER_ID })).rejects.toMatchObject({
            message: 'Room not found',
            statusCode: 404,
        });
        expect(prismaMock.room.findUnique).toHaveBeenCalledWith({
            where: { slug: SLUG, status: 'ACTIVE' },
            select: { id: true },
        });
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it('is idempotent for an existing member and opens no transaction', async () => {
        prismaMock.roomMember.findUnique.mockResolvedValue({ id: 'member-1' });

        await expect(joinRoom({ slug: SLUG, userId: USER_ID })).resolves.toEqual({
            joined: true,
            message: 'Already a member',
        });
        expect(prismaMock.roomMember.findUnique).toHaveBeenCalledWith({
            where: { roomId_userId: { roomId: ROOM_ID, userId: USER_ID } },
            select: { id: true },
        });
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
        expect(prismaMock.room.update).not.toHaveBeenCalled();
    });

    it('creates the membership and increments memberCount exactly once for a new member', async () => {
        await expect(joinRoom({ slug: SLUG, userId: USER_ID })).resolves.toEqual({ joined: true });

        expect(prismaMock.roomMember.create).toHaveBeenCalledTimes(1);
        expect(prismaMock.roomMember.create).toHaveBeenCalledWith({
            data: { roomId: ROOM_ID, userId: USER_ID },
        });
        expect(prismaMock.room.update).toHaveBeenCalledTimes(1);
        expect(prismaMock.room.update).toHaveBeenCalledWith({
            where: { id: ROOM_ID },
            data: { memberCount: { increment: 1 } },
        });
    });

    it('maps a lost P2002 race on create to already-member without incrementing the count', async () => {
        prismaMock.roomMember.create.mockRejectedValue(
            Object.assign(new Error('Unique constraint failed on roomId_userId'), { code: 'P2002' })
        );

        await expect(joinRoom({ slug: SLUG, userId: USER_ID })).resolves.toEqual({
            joined: true,
            message: 'Already a member',
        });
        expect(prismaMock.room.update).not.toHaveBeenCalled();
    });

    it('rethrows a non-P2002 transaction failure unchanged', async () => {
        const boom = Object.assign(new Error('connection reset'), { code: 'P1001' });
        prismaMock.roomMember.create.mockRejectedValue(boom);

        await expect(joinRoom({ slug: SLUG, userId: USER_ID })).rejects.toBe(boom);
        expect(prismaMock.room.update).not.toHaveBeenCalled();
    });
});

describe('leaveRoom', () => {
    it('throws 404 when the room does not exist', async () => {
        prismaMock.room.findUnique.mockResolvedValue(null);

        await expect(leaveRoom({ slug: SLUG, userId: USER_ID })).rejects.toMatchObject({
            message: 'Room not found',
            statusCode: 404,
        });
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it('is idempotent for a non-member and opens no transaction', async () => {
        prismaMock.roomMember.findUnique.mockResolvedValue(null);

        await expect(leaveRoom({ slug: SLUG, userId: USER_ID })).resolves.toEqual({
            left: true,
            message: 'Not a member',
        });
        expect(prismaMock.roomMember.findUnique).toHaveBeenCalledWith({
            where: { roomId_userId: { roomId: ROOM_ID, userId: USER_ID } },
            select: { id: true, role: true },
        });
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it('rejects an ADMIN leaving their own room with 400 and deletes nothing', async () => {
        prismaMock.roomMember.findUnique.mockResolvedValue({ id: 'member-admin', role: 'ADMIN' });

        await expect(leaveRoom({ slug: SLUG, userId: USER_ID })).rejects.toMatchObject({
            message: 'Admins cannot leave their own room',
            statusCode: 400,
        });
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
        expect(prismaMock.roomMember.delete).not.toHaveBeenCalled();
    });

    it('deletes a MEMBER membership by id and decrements memberCount behind the > 0 guard', async () => {
        prismaMock.roomMember.findUnique.mockResolvedValue({ id: 'member-1', role: 'MEMBER' });

        await expect(leaveRoom({ slug: SLUG, userId: USER_ID })).resolves.toEqual({ left: true });

        expect(prismaMock.roomMember.delete).toHaveBeenCalledTimes(1);
        expect(prismaMock.roomMember.delete).toHaveBeenCalledWith({ where: { id: 'member-1' } });
        expect(prismaMock.room.updateMany).toHaveBeenCalledTimes(1);
        expect(prismaMock.room.updateMany).toHaveBeenCalledWith({
            where: { id: ROOM_ID, memberCount: { gt: 0 } },
            data: { memberCount: { decrement: 1 } },
        });
    });

    it('allows a MODERATOR to leave (only ADMIN is blocked)', async () => {
        prismaMock.roomMember.findUnique.mockResolvedValue({ id: 'member-mod', role: 'MODERATOR' });

        await expect(leaveRoom({ slug: SLUG, userId: USER_ID })).resolves.toEqual({ left: true });
        expect(prismaMock.roomMember.delete).toHaveBeenCalledWith({ where: { id: 'member-mod' } });
    });

    it('maps a lost P2025 race on delete to not-a-member without decrementing the count', async () => {
        prismaMock.roomMember.findUnique.mockResolvedValue({ id: 'member-1', role: 'MEMBER' });
        prismaMock.roomMember.delete.mockRejectedValue(
            Object.assign(new Error('Record to delete does not exist'), { code: 'P2025' })
        );

        await expect(leaveRoom({ slug: SLUG, userId: USER_ID })).resolves.toEqual({
            left: true,
            message: 'Not a member',
        });
        expect(prismaMock.room.updateMany).not.toHaveBeenCalled();
    });

    it('rethrows a non-P2025 transaction failure unchanged', async () => {
        const boom = Object.assign(new Error('deadlock detected'), { code: 'P2034' });
        prismaMock.roomMember.findUnique.mockResolvedValue({ id: 'member-1', role: 'MEMBER' });
        prismaMock.roomMember.delete.mockRejectedValue(boom);

        await expect(leaveRoom({ slug: SLUG, userId: USER_ID })).rejects.toBe(boom);
        expect(prismaMock.room.updateMany).not.toHaveBeenCalled();
    });
});

describe('listRoomMembers', () => {
    it('throws 404 when the room does not exist', async () => {
        prismaMock.room.findUnique.mockResolvedValue(null);

        await expect(listRoomMembers(ROOM_ID)).rejects.toMatchObject({
            message: 'Room not found',
            statusCode: 404,
        });
        expect(prismaMock.room.findUnique).toHaveBeenCalledWith({
            where: { id: ROOM_ID, status: 'ACTIVE' },
            select: { id: true },
        });
        expect(prismaMock.roomMember.findMany).not.toHaveBeenCalled();
    });

    it('clamps page to >= 1 and limit to <= 50, and reports hasMore from page*limit < total', async () => {
        prismaMock.roomMember.count.mockResolvedValue(120);

        const result = await listRoomMembers(ROOM_ID, { page: 0, limit: 999 });

        expect(result.page).toBe(1);
        expect(result.limit).toBe(50);
        expect(result.total).toBe(120);
        expect(result.hasMore).toBe(true);
        expect(prismaMock.roomMember.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ skip: 0, take: 50, where: { roomId: ROOM_ID } })
        );
        expect(prismaMock.roomMember.count).toHaveBeenCalledWith({ where: { roomId: ROOM_ID } });
    });

    it('clamps limit to >= 1 and computes skip/hasMore for a later page', async () => {
        prismaMock.roomMember.count.mockResolvedValue(5);

        const result = await listRoomMembers(ROOM_ID, { page: 3, limit: 0 });

        expect(result).toMatchObject({ page: 3, limit: 1, total: 5, hasMore: true });
        expect(prismaMock.roomMember.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ skip: 2, take: 1 })
        );
    });

    it('maps members (avatar from profile, ISO joinedAt) and flags posters/commenters active this week', async () => {
        prismaMock.roomMember.findMany.mockResolvedValue([
            {
                userId: 'user-1',
                role: 'ADMIN',
                joinedAt: new Date('2026-01-02T03:04:05.000Z'),
                user: authorRow('user-1', 'https://example.com/avatar.png'),
            },
            {
                userId: 'user-2',
                role: 'MEMBER',
                joinedAt: new Date('2026-02-03T04:05:06.000Z'),
                user: { id: 'user-2', fullName: null, username: null, profile: null },
            },
            {
                userId: 'user-3',
                role: 'MODERATOR',
                joinedAt: new Date('2026-03-04T05:06:07.000Z'),
                user: authorRow('user-3'),
            },
        ]);
        prismaMock.roomMember.count.mockResolvedValue(3);
        // user-2 posted this week; user-3 commented this week; user-1 did neither.
        prismaMock.communityPost.findMany.mockResolvedValue([{ authorId: 'user-2' }]);
        prismaMock.communityPostComment.findMany.mockResolvedValue([{ authorId: 'user-3' }]);

        const before = Date.now();
        const result = await listRoomMembers(ROOM_ID, { page: 1, limit: 20 });
        const after = Date.now();

        expect(result.members).toEqual([
            {
                user: {
                    id: 'user-1',
                    fullName: 'Name user-1',
                    username: 'user_user-1',
                    avatarUrl: 'https://example.com/avatar.png',
                },
                role: 'ADMIN',
                joinedAt: '2026-01-02T03:04:05.000Z',
                activeThisWeek: false,
            },
            {
                user: { id: 'user-2', fullName: null, username: null, avatarUrl: null },
                role: 'MEMBER',
                joinedAt: '2026-02-03T04:05:06.000Z',
                activeThisWeek: true,
            },
            {
                user: {
                    id: 'user-3',
                    fullName: 'Name user-3',
                    username: 'user_user-3',
                    avatarUrl: null,
                },
                role: 'MODERATOR',
                joinedAt: '2026-03-04T05:06:07.000Z',
                activeThisWeek: true,
            },
        ]);
        expect(result.hasMore).toBe(false);

        // Both activity probes are scoped to this page's members and the last 7 days.
        const posterArg = prismaMock.communityPost.findMany.mock.calls[0][0];
        expect(posterArg.where).toMatchObject({
            roomId: ROOM_ID,
            authorId: { in: ['user-1', 'user-2', 'user-3'] },
            status: 'ACTIVE',
        });
        expect(posterArg.distinct).toEqual(['authorId']);
        const posterGte = posterArg.where.createdAt.gte as Date;
        expect(posterGte.getTime()).toBeGreaterThanOrEqual(before - 7 * 24 * 60 * 60 * 1000);
        expect(posterGte.getTime()).toBeLessThanOrEqual(after - 7 * 24 * 60 * 60 * 1000);

        const commenterArg = prismaMock.communityPostComment.findMany.mock.calls[0][0];
        expect(commenterArg.where).toMatchObject({
            authorId: { in: ['user-1', 'user-2', 'user-3'] },
            deletedAt: null,
            post: { roomId: ROOM_ID },
        });
        expect(commenterArg.distinct).toEqual(['authorId']);
    });

    it('skips the activity probes entirely for an empty page', async () => {
        const result = await listRoomMembers(ROOM_ID);

        expect(result).toEqual({ members: [], total: 0, page: 1, limit: 20, hasMore: false });
        expect(prismaMock.communityPost.findMany).not.toHaveBeenCalled();
        expect(prismaMock.communityPostComment.findMany).not.toHaveBeenCalled();
    });
});
