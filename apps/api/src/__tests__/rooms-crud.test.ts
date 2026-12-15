import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * CRUD reads/tags slice of rooms.service.ts:
 * listRooms / getRoom (beyond the vote-probe slice in rooms-posts.test.ts) /
 * normaliseRoomTags / createRoom / updateRoom / archiveRoom / restoreRoom.
 *
 * Before this suite the file was at 65.46% lines (127/194), 60.25% statements,
 * 55.04% branches, 64.7% functions in the serial coverage run; membership,
 * sharing and post vote probes were already covered by the sibling suites.
 *
 * Seam: the public exports observed at the mocked Prisma boundary
 * (infrastructure/database/prisma, the same object handed to $transaction
 * callbacks), exactly as in rooms-membership.test.ts. Expected values are
 * independent literals; the 7-day activity window is asserted against a
 * before/after Date.now() bracket like the membership suite.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        room: {
            findMany: vi.fn(),
            count: vi.fn(),
            findUnique: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
        },
        roomMember: {
            findMany: vi.fn(),
            create: vi.fn(),
        },
        communityPost: {
            findMany: vi.fn(),
            groupBy: vi.fn(),
        },
        communityPostComment: {
            findMany: vi.fn(),
            groupBy: vi.fn(),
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

import {
    archiveRoom,
    createRoom,
    getRoom,
    listRooms,
    normaliseRoomTags,
    restoreRoom,
    updateRoom,
} from '../infrastructure/services/community/rooms.service';

const { prismaMock } = h;

const ROOM_ID = 'room-1';
const SLUG = 'backend-2026';
const USER_ID = 'user-1';
const AUTHOR_SELECT = {
    id: true,
    fullName: true,
    username: true,
    profile: { select: { avatarUrl: true } },
};

function authorRow(id: string, avatarUrl: string | null = null) {
    return { id, fullName: 'Name ' + id, username: 'user_' + id, profile: { avatarUrl } };
}

function mappedAuthor(id: string, avatarUrl: string | null = null) {
    return { id, fullName: 'Name ' + id, username: 'user_' + id, avatarUrl };
}

function roomListRow(overrides: Record<string, unknown> = {}) {
    return {
        id: ROOM_ID,
        slug: SLUG,
        name: 'Backend 2026',
        description: 'All things backend',
        tags: ['backend', '2026'],
        memberCount: 42,
        status: 'ACTIVE',
        isPublic: true,
        createdByUserId: 'user-9',
        createdBy: authorRow('user-9', 'https://example.com/creator.png'),
        ...overrides,
    };
}

function memberRow(userId: string, role: string, joinedAt: string) {
    return { userId, role, joinedAt: new Date(joinedAt), user: authorRow(userId) };
}

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.$transaction.mockImplementation(async (cb: (tx: typeof prismaMock) => unknown) => cb(prismaMock));
    prismaMock.room.findMany.mockResolvedValue([]);
    prismaMock.room.count.mockResolvedValue(0);
    prismaMock.room.findUnique.mockResolvedValue(null);
    prismaMock.room.create.mockResolvedValue({
        id: 'room-new',
        slug: SLUG,
        name: 'Backend 2026',
        createdBy: authorRow('user-9'),
    });
    prismaMock.room.update.mockResolvedValue({
        id: ROOM_ID,
        name: 'Renamed Room',
        createdBy: authorRow('user-9'),
    });
    prismaMock.roomMember.findMany.mockResolvedValue([]);
    prismaMock.roomMember.create.mockResolvedValue({ id: 'member-new' });
    prismaMock.communityPost.findMany.mockResolvedValue([]);
    prismaMock.communityPost.groupBy.mockResolvedValue([]);
    prismaMock.communityPostComment.findMany.mockResolvedValue([]);
    prismaMock.communityPostComment.groupBy.mockResolvedValue([]);
});

describe('normaliseRoomTags', () => {
    it('returns [] for undefined and for a non-array value', () => {
        expect(normaliseRoomTags(undefined)).toEqual([]);
        expect(normaliseRoomTags('tcs' as unknown as string[])).toEqual([]);
        expect(normaliseRoomTags(null as unknown as string[])).toEqual([]);
    });

    it('trims, strips every leading #, and lowercases each tag', () => {
        expect(normaliseRoomTags(['  #TCS ', '##2026', 'Hyderabad', '#swe'])).toEqual([
            'tcs',
            '2026',
            'hyderabad',
            'swe',
        ]);
    });

    it('deduplicates after cleaning, preserving first-occurrence order', () => {
        expect(normaliseRoomTags(['#B', 'a', '#b', ' A ', 'c', '#C'])).toEqual(['b', 'a', 'c']);
    });

    it('drops empty results and tags longer than 50 chars, keeping exactly 50', () => {
        const fifty = 'a'.repeat(50);
        const fiftyOne = 'b'.repeat(51);
        expect(normaliseRoomTags(['', '   ', '###', fifty, fiftyOne, 'ok'])).toEqual([fifty, 'ok']);
    });

    it('skips non-string entries instead of throwing', () => {
        expect(normaliseRoomTags([42, null, 'ok', undefined, {}] as unknown as string[])).toEqual(['ok']);
    });

    it('only considers the first 30 entries before cleaning', () => {
        const thirtyKept = Array.from({ length: 30 }, (_, i) => 'tag' + i);
        expect(normaliseRoomTags([...thirtyKept, 'thirty-first'])).toEqual(thirtyKept);
        // 30 unusable entries fill the window, so a valid 31st is never seen.
        expect(normaliseRoomTags([...Array.from({ length: 30 }, () => ''), 'late'])).toEqual([]);
    });
});

describe('listRooms', () => {
    it('defaults to popular PUBLIC ACTIVE rooms, page 1 / limit 20, guest shape, hasMore=false at exact total', async () => {
        prismaMock.room.findMany.mockResolvedValue([
            roomListRow(),
            roomListRow({ id: 'room-2', slug: 'frontend-2026', name: 'Frontend 2026', createdBy: null }),
        ]);
        prismaMock.room.count.mockResolvedValue(20);

        const result = await listRooms({});

        expect(prismaMock.room.findMany).toHaveBeenCalledTimes(1);
        const arg = prismaMock.room.findMany.mock.calls[0][0];
        expect(arg.where).toEqual({ status: 'ACTIVE', isPublic: true });
        expect(arg.orderBy).toEqual({ memberCount: 'desc' });
        expect(arg.skip).toBe(0);
        expect(arg.take).toBe(20);
        expect(arg.include.createdBy).toEqual({ select: AUTHOR_SELECT });
        expect(arg.include.members).toBeUndefined();
        expect(prismaMock.room.count).toHaveBeenCalledWith({ where: { status: 'ACTIVE', isPublic: true } });
        expect(result).toMatchObject({ total: 20, page: 1, limit: 20, hasMore: false });
        expect(result.rooms[0].createdBy).toEqual(mappedAuthor('user-9', 'https://example.com/creator.png'));
        expect(result.rooms[0]).toMatchObject({
            id: ROOM_ID,
            isMember: false,
            memberRole: null,
            lastActiveThisWeek: false,
        });
        expect(result.rooms[1].createdBy).toBeNull();
    });

    it('clamps limit to <= 50, computes skip for a later page, filters by tag, and reports hasMore=true', async () => {
        prismaMock.room.count.mockResolvedValue(120);

        const result = await listRooms({ page: 2, limit: 999, type: 'tcs' });

        const arg = prismaMock.room.findMany.mock.calls[0][0];
        expect(arg.where).toEqual({ status: 'ACTIVE', isPublic: true, tags: { has: 'tcs' } });
        expect(arg.skip).toBe(50);
        expect(arg.take).toBe(50);
        expect(result).toMatchObject({ page: 2, limit: 50, total: 120, hasMore: true });
    });

    it('clamps limit to >= 1', async () => {
        prismaMock.room.count.mockResolvedValue(3);

        const result = await listRooms({ page: 3, limit: 0 });

        const arg = prismaMock.room.findMany.mock.calls[0][0];
        expect(arg.skip).toBe(2);
        expect(arg.take).toBe(1);
        // page * limit (3 * 1) equals total exactly, so there is no next page.
        expect(result).toMatchObject({ page: 3, limit: 1, total: 3, hasMore: false });
    });

    it('clamps page to >= 1 and floors fractional pages so skip is never negative/non-integer', async () => {
        // Fix: page 0/negative/fractional previously yielded negative or fractional Prisma skip.
        const cases: Array<[number, number, number]> = [
            // [inputPage, expectedPage, expectedSkip] with default limit 20
            [0, 1, 0],
            [-3, 1, 0],
            [0.5, 1, 0],
            [1.9, 1, 0],
            [2.9, 2, 20],
        ];
        for (let i = 0; i < cases.length; i++) {
            const [inputPage, expectedPage, expectedSkip] = cases[i];
            const result = await listRooms({ page: inputPage });
            const arg = prismaMock.room.findMany.mock.calls[i][0];
            expect(arg.skip).toBe(expectedSkip);
            expect(result.page).toBe(expectedPage);
        }
    });

    it('normalises the type tag filter through normaliseRoomTags (case / # / surrounding space)', async () => {
        // Fix: type was passed verbatim, so 'TCS'/'#tcs'/' TCS ' never matched stored 'tcs'.
        const types = ['TCS', '#tcs', ' TCS '];
        for (let i = 0; i < types.length; i++) {
            await listRooms({ type: types[i] });
            const arg = prismaMock.room.findMany.mock.calls[i][0];
            expect(arg.where).toEqual({ status: 'ACTIVE', isPublic: true, tags: { has: 'tcs' } });
        }
    });

    it('applies no tag filter when type normalises to empty (# / whitespace only)', async () => {
        // Fix: '#'/'  ' previously produced tags:{has:'#'} / {has:'  '} matches nothing; now no filter.
        const types = ['#', '  '];
        for (let i = 0; i < types.length; i++) {
            await listRooms({ type: types[i] });
            const arg = prismaMock.room.findMany.mock.calls[i][0];
            expect(arg.where).toEqual({ status: 'ACTIVE', isPublic: true });
        }
    });

    it('adds no OR filter for a blank search', async () => {
        await listRooms({ search: '   ' });

        const arg = prismaMock.room.findMany.mock.calls[0][0];
        expect(arg.where).toEqual({ status: 'ACTIVE', isPublic: true });
    });

    it('trims search, caps the term at 100 chars, and lowercases only the tag term', async () => {
        const term = 'AbC' + 'x'.repeat(117);

        await listRooms({ search: '  ' + term + '  ' });

        const arg = prismaMock.room.findMany.mock.calls[0][0];
        const capped = 'AbC' + 'x'.repeat(97);
        expect(capped).toHaveLength(100);
        expect(arg.where.OR).toEqual([
            { name: { contains: capped, mode: 'insensitive' } },
            { description: { contains: capped, mode: 'insensitive' } },
            { tags: { has: capped.toLowerCase() } },
        ]);
    });

    it('orders newest by createdAt desc and falls back to popular for any other sort', async () => {
        await listRooms({ sort: 'newest' });
        expect(prismaMock.room.findMany.mock.calls[0][0].orderBy).toEqual({ createdAt: 'desc' });

        vi.clearAllMocks();
        prismaMock.room.findMany.mockResolvedValue([]);
        prismaMock.room.count.mockResolvedValue(0);
        await listRooms({ sort: 'oldest' as unknown as 'popular' });
        expect(prismaMock.room.findMany.mock.calls[0][0].orderBy).toEqual({ memberCount: 'desc' });
    });

    it('probes membership for a signed-in viewer and exposes memberRole, or false/null for a non-member', async () => {
        prismaMock.room.findMany.mockResolvedValue([
            roomListRow({ members: [{ role: 'MODERATOR' }] }),
            roomListRow({ id: 'room-2', slug: 'other', members: [] }),
        ]);

        const result = await listRooms({ userId: USER_ID });

        const arg = prismaMock.room.findMany.mock.calls[0][0];
        expect(arg.include.members).toEqual({
            where: { userId: USER_ID },
            select: { role: true },
            take: 1,
        });
        expect(result.rooms[0]).toMatchObject({ isMember: true, memberRole: 'MODERATOR' });
        expect(result.rooms[1]).toMatchObject({ isMember: false, memberRole: null });
    });

    it('treats a signed-in row with no members key as not a member', async () => {
        // Defensive branch: the include is conditional, so a row may lack
        // the members array entirely even when a viewer is signed in.
        prismaMock.room.findMany.mockResolvedValue([roomListRow()]);

        const result = await listRooms({ userId: USER_ID });

        expect(result.rooms[0]).toMatchObject({ isMember: false, memberRole: null });
    });

    it('flags rooms with a recent post this week (a null roomId group row is ignored)', async () => {
        prismaMock.room.findMany.mockResolvedValue([
            roomListRow({ id: 'room-1' }),
            roomListRow({ id: 'room-2', slug: 'quiet-room' }),
        ]);
        prismaMock.communityPost.groupBy.mockResolvedValue([
            { roomId: 'room-1', _count: { _all: 3 } },
            { roomId: null, _count: { _all: 1 } },
        ]);

        const before = Date.now();
        const result = await listRooms({});
        const after = Date.now();

        expect(result.rooms.map((r) => r.lastActiveThisWeek)).toEqual([true, false]);
        const groupArg = prismaMock.communityPost.groupBy.mock.calls[0][0];
        expect(groupArg.by).toEqual(['roomId']);
        expect(groupArg.where.roomId).toEqual({ in: ['room-1', 'room-2'] });
        expect(groupArg.where.status).toBe('ACTIVE');
        expect((groupArg.where.createdAt.gte as Date).getTime()).toBeGreaterThanOrEqual(
            before - 7 * 24 * 60 * 60 * 1000
        );
        expect((groupArg.where.createdAt.gte as Date).getTime()).toBeLessThanOrEqual(
            after - 7 * 24 * 60 * 60 * 1000
        );
        const commentArg = prismaMock.communityPostComment.groupBy.mock.calls[0][0];
        expect(commentArg.by).toEqual(['postId']);
        expect(commentArg.where).toMatchObject({ deletedAt: null, post: { roomId: { in: ['room-1', 'room-2'] } } });
        // No recent comments -> no post lookup to resolve them.
        expect(prismaMock.communityPost.findMany).not.toHaveBeenCalled();
    });

    it('flags a room active via recent comments by resolving comment posts back to rooms', async () => {
        prismaMock.room.findMany.mockResolvedValue([
            roomListRow({ id: 'room-1' }),
            roomListRow({ id: 'room-2', slug: 'commented-room' }),
        ]);
        prismaMock.communityPost.groupBy.mockResolvedValue([]);
        prismaMock.communityPostComment.groupBy.mockResolvedValue([
            { postId: 'post-7', _count: { _all: 2 } },
            { postId: 'post-8', _count: { _all: 1 } },
        ]);
        prismaMock.communityPost.findMany.mockResolvedValue([{ roomId: 'room-2' }, { roomId: null }]);

        const result = await listRooms({});

        expect(result.rooms.map((r) => r.lastActiveThisWeek)).toEqual([false, true]);
        expect(prismaMock.communityPost.findMany).toHaveBeenCalledWith({
            where: { id: { in: ['post-7', 'post-8'] }, roomId: { in: ['room-1', 'room-2'] } },
            select: { roomId: true },
            distinct: ['roomId'],
        });
    });

    it('skips the activity probes entirely for an empty page', async () => {
        const result = await listRooms({});

        expect(result).toEqual({ rooms: [], total: 0, page: 1, limit: 20, hasMore: false });
        expect(prismaMock.communityPost.groupBy).not.toHaveBeenCalled();
        expect(prismaMock.communityPostComment.groupBy).not.toHaveBeenCalled();
        expect(prismaMock.communityPost.findMany).not.toHaveBeenCalled();
    });
});

describe('getRoom', () => {
    const joined = {
        user1: '2026-01-02T03:04:05.000Z',
        user2: '2026-02-03T04:05:06.000Z',
        user3: '2026-03-04T05:06:07.000Z',
    };

    function roomDetailRow(overrides: Record<string, unknown> = {}) {
        return {
            id: ROOM_ID,
            slug: SLUG,
            name: 'Backend 2026',
            description: 'All things backend',
            tags: ['backend'],
            memberCount: 3,
            status: 'ACTIVE',
            createdBy: authorRow('user-9', 'https://example.com/creator.png'),
            ...overrides,
        };
    }

    it('throws 404 when the room does not exist and queries nothing else', async () => {
        prismaMock.room.findUnique.mockResolvedValue(null);

        await expect(getRoom('missing-room')).rejects.toMatchObject({
            message: 'Room not found',
            statusCode: 404,
        });
        expect(prismaMock.room.findUnique).toHaveBeenCalledWith({
            where: { slug: 'missing-room', status: 'ACTIVE' },
            include: { createdBy: { select: AUTHOR_SELECT } },
        });
        expect(prismaMock.communityPost.findMany).not.toHaveBeenCalled();
        expect(prismaMock.roomMember.findMany).not.toHaveBeenCalled();
    });

    it('maps creator, members and recent posts for a guest and unions posters/commenters active this week', async () => {
        prismaMock.room.findUnique.mockResolvedValue(roomDetailRow());
        prismaMock.roomMember.findMany.mockResolvedValue([
            memberRow('user-1', 'ADMIN', joined.user1),
            memberRow('user-2', 'MEMBER', joined.user2),
            memberRow('user-3', 'MODERATOR', joined.user3),
        ]);
        // First findMany is recentPosts; the activity probe reuses the same mock.
        prismaMock.communityPost.findMany
            .mockResolvedValueOnce([
                {
                    id: 'post-1',
                    title: 'Hello',
                    author: authorRow('user-2', 'https://example.com/a2.png'),
                    votes: [{ value: 1 }],
                },
            ])
            .mockResolvedValue([{ authorId: 'user-2' }]);
        prismaMock.communityPostComment.findMany.mockResolvedValue([{ authorId: 'user-3' }, { authorId: 'user-2' }]);

        const result = await getRoom(SLUG, null);

        expect(result.room.createdBy).toEqual(mappedAuthor('user-9', 'https://example.com/creator.png'));
        expect(result.room).toMatchObject({ isMember: false, memberRole: null, lastActiveThisWeek: true });
        expect(result.recentPosts[0].author).toEqual(mappedAuthor('user-2', 'https://example.com/a2.png'));
        expect(result.members).toEqual([
            { user: mappedAuthor('user-1'), role: 'ADMIN', joinedAt: joined.user1, activeThisWeek: false },
            { user: mappedAuthor('user-2'), role: 'MEMBER', joinedAt: joined.user2, activeThisWeek: true },
            { user: mappedAuthor('user-3'), role: 'MODERATOR', joinedAt: joined.user3, activeThisWeek: true },
        ]);
        // user-2 posted and commented: the Set keeps one entry, poster first.
        expect(result.activeThisWeekUserIds).toEqual(['user-2', 'user-3']);
        const posterArg = prismaMock.communityPost.findMany.mock.calls[1][0];
        expect(posterArg.where).toMatchObject({
            roomId: ROOM_ID,
            authorId: { in: ['user-1', 'user-2', 'user-3'] },
            status: 'ACTIVE',
        });
        expect(posterArg.distinct).toEqual(['authorId']);
        const commenterArg = prismaMock.communityPostComment.findMany.mock.calls[0][0];
        expect(commenterArg.where).toMatchObject({
            authorId: { in: ['user-1', 'user-2', 'user-3'] },
            deletedAt: null,
            post: { roomId: ROOM_ID },
        });
    });

    it('exposes ADMIN membership for a signed-in member, null creator, and no-vote-key posts as myVote null', async () => {
        prismaMock.room.findUnique.mockResolvedValue(
            roomDetailRow({ createdBy: null, members: [{ role: 'ADMIN' }] })
        );
        prismaMock.communityPost.findMany.mockResolvedValueOnce([
            { id: 'post-1', title: 'Hello', author: authorRow('user-2') },
        ]);

        const result = await getRoom(SLUG, USER_ID);

        const arg = prismaMock.room.findUnique.mock.calls[0][0];
        expect(arg.include.members).toEqual({ where: { userId: USER_ID }, select: { role: true }, take: 1 });
        expect(result.room.createdBy).toBeNull();
        expect(result.room).toMatchObject({ isMember: true, memberRole: 'ADMIN' });
        expect(result.recentPosts[0].myVote).toBeNull();
        expect(result.recentPosts[0].votes).toEqual([]);
    });

    it('reports isMember=false / memberRole=null for a signed-in non-member', async () => {
        prismaMock.room.findUnique.mockResolvedValue(roomDetailRow({ members: [] }));

        const result = await getRoom(SLUG, USER_ID);

        expect(result.room).toMatchObject({ isMember: false, memberRole: null });
    });

    it('skips the activity probes when the room has no members and reports nobody active', async () => {
        prismaMock.room.findUnique.mockResolvedValue(roomDetailRow());
        prismaMock.communityPost.findMany.mockResolvedValueOnce([
            { id: 'post-1', title: 'Hello', author: authorRow('user-2'), votes: [] },
        ]);
        prismaMock.roomMember.findMany.mockResolvedValue([]);

        const result = await getRoom(SLUG, null);

        expect(result.room.lastActiveThisWeek).toBe(false);
        expect(result.activeThisWeekUserIds).toEqual([]);
        // Exactly one communityPost.findMany: the recentPosts query only.
        expect(prismaMock.communityPost.findMany).toHaveBeenCalledTimes(1);
        expect(prismaMock.communityPostComment.findMany).not.toHaveBeenCalled();
    });
});

describe('createRoom', () => {
    it('rejects a name whose slug is empty with 400 and touches nothing', async () => {
        await expect(createRoom({ createdByUserId: USER_ID, name: '!!!' })).rejects.toMatchObject({
            message: 'Invalid room name',
            statusCode: 400,
        });
        expect(prismaMock.room.findUnique).not.toHaveBeenCalled();
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it('rejects 1-char, whitespace-only and >100 trimmed names with 400 Invalid room name (same as updateRoom)', async () => {
        // Fix: createRoom previously accepted any non-empty slug (1-char names); now aligned with updateRoom trimmed 2-100.
        for (const name of ['x', '  x  ', '   ', 'a'.repeat(101)]) {
            await expect(createRoom({ createdByUserId: USER_ID, name })).rejects.toMatchObject({
                message: 'Invalid room name',
                statusCode: 400,
            });
        }
        expect(prismaMock.room.findUnique).not.toHaveBeenCalled();
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
        expect(prismaMock.room.create).not.toHaveBeenCalled();
    });

    it('accepts a 2-char trimmed name (boundary, same as updateRoom)', async () => {
        await createRoom({ createdByUserId: USER_ID, name: '  ab  ' });

        expect(prismaMock.room.create.mock.calls[0][0].data).toMatchObject({ slug: 'ab', name: 'ab' });
    });

    it('rejects a duplicate slug with 409 and opens no transaction', async () => {
        prismaMock.room.findUnique.mockResolvedValue({ id: 'room-existing' });

        await expect(
            createRoom({ createdByUserId: USER_ID, name: 'Backend 2026', tags: ['backend'] })
        ).rejects.toMatchObject({
            message: 'A room with this name already exists',
            statusCode: 409,
        });
        expect(prismaMock.room.findUnique).toHaveBeenCalledWith({
            where: { slug: 'backend-2026' },
            select: { id: true },
        });
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
        expect(prismaMock.room.create).not.toHaveBeenCalled();
    });

    it('creates the room with trimmed fields, normalised tags and memberCount 1, auto-joining the creator as ADMIN', async () => {
        const result = await createRoom({
            createdByUserId: USER_ID,
            name: '  Backend 2026  ',
            description: '  Grow together  ',
            icon: 'rocket',
            tags: [' #Backend ', '2026', 'backend'],
        });

        expect(prismaMock.room.findUnique).toHaveBeenCalledWith({
            where: { slug: 'backend-2026' },
            select: { id: true },
        });
        expect(prismaMock.room.create).toHaveBeenCalledTimes(1);
        expect(prismaMock.room.create).toHaveBeenCalledWith({
            data: {
                slug: 'backend-2026',
                name: 'Backend 2026',
                description: 'Grow together',
                icon: 'rocket',
                tags: ['backend', '2026'],
                createdByUserId: USER_ID,
                memberCount: 1,
            },
            include: { createdBy: { select: AUTHOR_SELECT } },
        });
        expect(prismaMock.roomMember.create).toHaveBeenCalledWith({
            data: { roomId: 'room-new', userId: USER_ID, role: 'ADMIN' },
        });
        expect(result).toMatchObject({ id: 'room-new', isMember: true, memberRole: 'ADMIN' });
        expect(result.createdBy).toEqual(mappedAuthor('user-9'));
    });

    it('stores null description/icon for blank input, [] for missing tags, and null for a missing creator row', async () => {
        prismaMock.room.create.mockResolvedValue({ id: 'room-new', slug: 'quiet-corner', createdBy: null });

        const result = await createRoom({
            createdByUserId: USER_ID,
            name: 'Quiet Corner',
            description: '   ',
            icon: '',
        });

        expect(prismaMock.room.create.mock.calls[0][0].data).toMatchObject({
            slug: 'quiet-corner',
            description: null,
            icon: null,
            tags: [],
        });
        expect(result.createdBy).toBeNull();
        expect(result).toMatchObject({ isMember: true, memberRole: 'ADMIN' });
    });

    it('derives the slug by collapsing punctuation and whitespace runs', async () => {
        await createRoom({ createdByUserId: USER_ID, name: 'Hackathon @ Hyderabad!' });

        expect(prismaMock.room.findUnique).toHaveBeenCalledWith({
            where: { slug: 'hackathon-hyderabad' },
            select: { id: true },
        });
        expect(prismaMock.room.create.mock.calls[0][0].data.slug).toBe('hackathon-hyderabad');
    });
});

describe('updateRoom', () => {
    beforeEach(() => {
        prismaMock.room.findUnique.mockResolvedValue({ id: ROOM_ID });
    });

    it('throws 404 when the room does not exist and updates nothing', async () => {
        prismaMock.room.findUnique.mockResolvedValue(null);

        await expect(updateRoom('missing-room', { name: 'New Name' })).rejects.toMatchObject({
            message: 'Room not found',
            statusCode: 404,
        });
        expect(prismaMock.room.update).not.toHaveBeenCalled();
    });

    it('throws 400 Nothing to update for an empty patch', async () => {
        await expect(updateRoom(ROOM_ID, {})).rejects.toMatchObject({
            message: 'Nothing to update',
            statusCode: 400,
        });
        await expect(
            updateRoom(ROOM_ID, { name: undefined, description: undefined, icon: undefined, tags: undefined })
        ).rejects.toMatchObject({ message: 'Nothing to update', statusCode: 400 });
        expect(prismaMock.room.update).not.toHaveBeenCalled();
    });

    it('rejects trimmed names shorter than 2 or longer than 100 chars with 400', async () => {
        await expect(updateRoom(ROOM_ID, { name: '  x  ' })).rejects.toMatchObject({
            message: 'Invalid room name',
            statusCode: 400,
        });
        await expect(updateRoom(ROOM_ID, { name: 'a'.repeat(101) })).rejects.toMatchObject({
            message: 'Invalid room name',
            statusCode: 400,
        });
        expect(prismaMock.room.update).not.toHaveBeenCalled();
    });

    it('accepts boundary names of exactly 2 and exactly 100 trimmed chars', async () => {
        await updateRoom(ROOM_ID, { name: ' ab ' });
        expect(prismaMock.room.update.mock.calls[0][0].data).toEqual({ name: 'ab' });

        await updateRoom(ROOM_ID, { name: ' ' + 'a'.repeat(100) + ' ' });
        expect(prismaMock.room.update.mock.calls[1][0].data).toEqual({ name: 'a'.repeat(100) });
    });

    it('applies only the provided fields, trimming text and normalising tags', async () => {
        const result = await updateRoom(ROOM_ID, {
            name: '  New Name ',
            description: '  Fresh description ',
            icon: 'star',
            tags: ['#TCS', ' swe ', 'tcs'],
        });

        expect(prismaMock.room.update).toHaveBeenCalledWith({
            where: { id: ROOM_ID },
            data: { name: 'New Name', description: 'Fresh description', icon: 'star', tags: ['tcs', 'swe'] },
            include: { createdBy: { select: AUTHOR_SELECT } },
        });
        expect(result.createdBy).toEqual(mappedAuthor('user-9'));
        expect(result).toMatchObject({ id: ROOM_ID, name: 'Renamed Room' });
    });

    it('clears description and icon to null and tags to [] when explicitly emptied (that still counts as an update)', async () => {
        await updateRoom(ROOM_ID, { description: '   ', icon: '', tags: [] });

        expect(prismaMock.room.update).toHaveBeenCalledWith(
            expect.objectContaining({ data: { description: null, icon: null, tags: [] } })
        );
    });

    it('returns a null creator when the updated row has no createdBy', async () => {
        prismaMock.room.update.mockResolvedValue({ id: ROOM_ID, name: 'Renamed Room', createdBy: null });

        const result = await updateRoom(ROOM_ID, { description: null });

        expect(prismaMock.room.update.mock.calls[0][0].data).toEqual({ description: null });
        expect(result.createdBy).toBeNull();
    });
});

describe('archiveRoom', () => {
    it('throws 404 when the room does not exist', async () => {
        prismaMock.room.findUnique.mockResolvedValue(null);

        await expect(archiveRoom('missing-room')).rejects.toMatchObject({
            message: 'Room not found',
            statusCode: 404,
        });
        expect(prismaMock.room.update).not.toHaveBeenCalled();
    });

    it('archives an ACTIVE room and returns the updated row', async () => {
        prismaMock.room.findUnique.mockResolvedValue({ id: ROOM_ID, status: 'ACTIVE' });
        prismaMock.room.update.mockResolvedValue({ id: ROOM_ID, status: 'ARCHIVED' });

        await expect(archiveRoom(ROOM_ID)).resolves.toEqual({ id: ROOM_ID, status: 'ARCHIVED' });
        expect(prismaMock.room.update).toHaveBeenCalledWith({
            where: { id: ROOM_ID },
            data: { status: 'ARCHIVED' },
        });
    });

    it('is a no-op returning the room itself when already ARCHIVED', async () => {
        prismaMock.room.findUnique.mockResolvedValue({ id: ROOM_ID, status: 'ARCHIVED' });

        await expect(archiveRoom(ROOM_ID)).resolves.toEqual({ id: ROOM_ID, status: 'ARCHIVED' });
        expect(prismaMock.room.update).not.toHaveBeenCalled();
    });

    it('rejects a DELETED room with 409', async () => {
        prismaMock.room.findUnique.mockResolvedValue({ id: ROOM_ID, status: 'DELETED' });

        await expect(archiveRoom(ROOM_ID)).rejects.toMatchObject({
            message: 'Room is deleted',
            statusCode: 409,
        });
        expect(prismaMock.room.update).not.toHaveBeenCalled();
    });
});

describe('restoreRoom', () => {
    it('throws 404 when the room does not exist', async () => {
        prismaMock.room.findUnique.mockResolvedValue(null);

        await expect(restoreRoom('missing-room')).rejects.toMatchObject({
            message: 'Room not found',
            statusCode: 404,
        });
        expect(prismaMock.room.update).not.toHaveBeenCalled();
    });

    it('restores an ARCHIVED room to ACTIVE and returns the updated row', async () => {
        prismaMock.room.findUnique.mockResolvedValue({ id: ROOM_ID, status: 'ARCHIVED' });
        prismaMock.room.update.mockResolvedValue({ id: ROOM_ID, status: 'ACTIVE' });

        await expect(restoreRoom(ROOM_ID)).resolves.toEqual({ id: ROOM_ID, status: 'ACTIVE' });
        expect(prismaMock.room.update).toHaveBeenCalledWith({
            where: { id: ROOM_ID },
            data: { status: 'ACTIVE' },
        });
    });

    it('is a no-op returning the room itself when already ACTIVE', async () => {
        prismaMock.room.findUnique.mockResolvedValue({ id: ROOM_ID, status: 'ACTIVE' });

        await expect(restoreRoom(ROOM_ID)).resolves.toEqual({ id: ROOM_ID, status: 'ACTIVE' });
        expect(prismaMock.room.update).not.toHaveBeenCalled();
    });

    it('rejects a DELETED room with 409', async () => {
        prismaMock.room.findUnique.mockResolvedValue({ id: ROOM_ID, status: 'DELETED' });

        await expect(restoreRoom(ROOM_ID)).rejects.toMatchObject({
            message: 'Room is deleted',
            statusCode: 409,
        });
        expect(prismaMock.room.update).not.toHaveBeenCalled();
    });
});
