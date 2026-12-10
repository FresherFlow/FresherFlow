import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Sharing / pinning slice of rooms.service.ts
 * (listRoomOpportunities / shareRoomOpportunity / pinRoomOpportunity /
 * removeRoomOpportunity, plus the requireRoomMembership /
 * requireRoomModerator guards they funnel through).
 *
 * Second slice of this file after rooms-membership.test.ts. This is the
 * deliberate room <-> opportunity surface: rows are created ONLY by an
 * explicit member share (SHARED) or a moderator pin (PINNED), and the
 * highest-risk branches are the authorization guards (403 membership /
 * moderator), the dedupe / SHARED->PINNED promotion paths that must not
 * double-increment opportunityCount, and who may remove whose row.
 *
 * Seam: the public exports observed at the mocked Prisma boundary
 * (infrastructure/database/prisma, the same object handed to $transaction
 * callbacks), exactly as in rooms-membership.test.ts. Opportunity
 * resolution (slug-or-id -> canonical row) runs through the real
 * resolveOpportunity in ./shared against the mocked opportunity.findFirst.
 * Expected values are independent literals.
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
        },
        roomOpportunity: {
            findMany: vi.fn(),
            count: vi.fn(),
            findUnique: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
            delete: vi.fn(),
        },
        opportunity: {
            findFirst: vi.fn(),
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
    listRoomOpportunities,
    pinRoomOpportunity,
    removeRoomOpportunity,
    shareRoomOpportunity,
} from '../infrastructure/services/community/rooms.service';

const { prismaMock } = h;

const ROOM_ID = 'room-1';
const SLUG = 'backend-2026';
const USER_ID = 'user-1';
const OTHER_USER_ID = 'user-2';
const OPP_ID = 'opp-1';
const OPP_SLUG = 'backend-engineer-acme-1a2b3c';

function authorRow(id: string, avatarUrl: string | null = null) {
    return { id, fullName: `Name ${id}`, username: `user_${id}`, profile: { avatarUrl } };
}

const OPPORTUNITY_ROW = {
    id: OPP_ID,
    slug: OPP_SLUG,
    title: 'Backend Engineer',
    company: 'Acme',
    postedByUserId: 'admin-1',
};

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.$transaction.mockImplementation(async (cb: (tx: typeof prismaMock) => unknown) => cb(prismaMock));
    prismaMock.room.findUnique.mockResolvedValue({ id: ROOM_ID });
    prismaMock.room.update.mockResolvedValue({ id: ROOM_ID });
    prismaMock.room.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.roomMember.findUnique.mockResolvedValue({ id: 'member-1', role: 'MEMBER' });
    prismaMock.opportunity.findFirst.mockResolvedValue(OPPORTUNITY_ROW);
    prismaMock.roomOpportunity.findMany.mockResolvedValue([]);
    prismaMock.roomOpportunity.count.mockResolvedValue(0);
    prismaMock.roomOpportunity.findUnique.mockResolvedValue(null);
    prismaMock.roomOpportunity.create.mockResolvedValue({ id: 'room-opp-new' });
    prismaMock.roomOpportunity.update.mockResolvedValue({ id: 'room-opp-1' });
    prismaMock.roomOpportunity.delete.mockResolvedValue({ id: 'room-opp-1' });
});

describe('listRoomOpportunities', () => {
    it('throws 404 when the room does not exist', async () => {
        prismaMock.room.findUnique.mockResolvedValue(null);

        await expect(listRoomOpportunities(SLUG)).rejects.toMatchObject({
            message: 'Room not found',
            statusCode: 404,
        });
        expect(prismaMock.room.findUnique).toHaveBeenCalledWith({
            where: { slug: SLUG, status: 'ACTIVE' },
            select: { id: true },
        });
        expect(prismaMock.roomOpportunity.findMany).not.toHaveBeenCalled();
    });

    it('defaults to page 1 / limit 20 with no reason filter and reports hasMore=false at the exact total', async () => {
        const result = await listRoomOpportunities(SLUG);

        expect(result).toEqual({ opportunities: [], total: 0, page: 1, limit: 20, hasMore: false });
        expect(prismaMock.roomOpportunity.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { roomId: ROOM_ID },
                orderBy: [{ reason: 'asc' }, { createdAt: 'desc' }],
                skip: 0,
                take: 20,
            })
        );
        expect(prismaMock.roomOpportunity.count).toHaveBeenCalledWith({ where: { roomId: ROOM_ID } });
    });

    it('clamps page to >= 1 and limit to <= 50, filters by reason, and maps addedBy (null stays null)', async () => {
        const pinnedAt = new Date('2026-04-01T10:00:00.000Z');
        const sharedAt = new Date('2026-04-02T11:00:00.000Z');
        prismaMock.roomOpportunity.findMany.mockResolvedValue([
            {
                reason: 'PINNED',
                createdAt: pinnedAt,
                addedBy: authorRow('user-9', 'https://example.com/mod.png'),
                opportunity: { id: OPP_ID, slug: OPP_SLUG, title: 'Backend Engineer' },
            },
            {
                reason: 'SHARED',
                createdAt: sharedAt,
                addedBy: null,
                opportunity: { id: 'opp-2', slug: 'frontend-dev-acme-9z8y7x', title: 'Frontend Dev' },
            },
        ]);
        prismaMock.roomOpportunity.count.mockResolvedValue(51);

        const result = await listRoomOpportunities(SLUG, { page: 0, limit: 999, reason: 'PINNED' });

        expect(result.page).toBe(1);
        expect(result.limit).toBe(50);
        expect(result.total).toBe(51);
        expect(result.hasMore).toBe(true);
        expect(result.opportunities).toEqual([
            {
                reason: 'PINNED',
                createdAt: pinnedAt,
                addedBy: {
                    id: 'user-9',
                    fullName: 'Name user-9',
                    username: 'user_user-9',
                    avatarUrl: 'https://example.com/mod.png',
                },
                opportunity: { id: OPP_ID, slug: OPP_SLUG, title: 'Backend Engineer' },
            },
            {
                reason: 'SHARED',
                createdAt: sharedAt,
                addedBy: null,
                opportunity: { id: 'opp-2', slug: 'frontend-dev-acme-9z8y7x', title: 'Frontend Dev' },
            },
        ]);
        expect(prismaMock.roomOpportunity.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { roomId: ROOM_ID, reason: 'PINNED' },
                skip: 0,
                take: 50,
            })
        );
    });
});

describe('shareRoomOpportunity', () => {
    it('throws 404 when the room does not exist and never resolves the opportunity', async () => {
        prismaMock.room.findUnique.mockResolvedValue(null);

        await expect(shareRoomOpportunity({ slug: SLUG, opportunityId: OPP_SLUG, userId: USER_ID })).rejects.toMatchObject({
            message: 'Room not found',
            statusCode: 404,
        });
        expect(prismaMock.opportunity.findFirst).not.toHaveBeenCalled();
        expect(prismaMock.roomOpportunity.create).not.toHaveBeenCalled();
    });

    it('rejects a non-member with 403 before resolving or creating anything', async () => {
        prismaMock.roomMember.findUnique.mockResolvedValue(null);

        await expect(shareRoomOpportunity({ slug: SLUG, opportunityId: OPP_SLUG, userId: USER_ID })).rejects.toMatchObject({
            message: 'Join the room before sharing',
            statusCode: 403,
        });
        expect(prismaMock.roomMember.findUnique).toHaveBeenCalledWith({
            where: { roomId_userId: { roomId: ROOM_ID, userId: USER_ID } },
            select: { id: true, role: true },
        });
        expect(prismaMock.opportunity.findFirst).not.toHaveBeenCalled();
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it('lets any member role (MEMBER shown) share: resolves slug-or-id, creates SHARED, increments opportunityCount once', async () => {
        await expect(
            shareRoomOpportunity({ slug: SLUG, opportunityId: OPP_SLUG, userId: USER_ID })
        ).resolves.toEqual({ shared: true, deduped: false, reason: 'SHARED', opportunityId: OPP_ID });

        expect(prismaMock.opportunity.findFirst).toHaveBeenCalledWith(
            expect.objectContaining({ where: { OR: [{ slug: OPP_SLUG }, { id: OPP_SLUG }], deletedAt: null } })
        );
        expect(prismaMock.roomOpportunity.create).toHaveBeenCalledTimes(1);
        expect(prismaMock.roomOpportunity.create).toHaveBeenCalledWith({
            data: { roomId: ROOM_ID, opportunityId: OPP_ID, reason: 'SHARED', addedByUserId: USER_ID },
        });
        expect(prismaMock.room.update).toHaveBeenCalledTimes(1);
        expect(prismaMock.room.update).toHaveBeenCalledWith({
            where: { id: ROOM_ID },
            data: { opportunityCount: { increment: 1 } },
        });
    });

    it('surfaces 404 from opportunity resolution and creates nothing when the opportunity does not exist', async () => {
        prismaMock.opportunity.findFirst.mockResolvedValue(null);

        await expect(
            shareRoomOpportunity({ slug: SLUG, opportunityId: 'no-such-opportunity', userId: USER_ID })
        ).rejects.toMatchObject({ message: 'Opportunity not found', statusCode: 404 });
        expect(prismaMock.roomOpportunity.create).not.toHaveBeenCalled();
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it('dedupes an already-SHARED row: returns deduped=true and opens no transaction or counter update', async () => {
        prismaMock.roomOpportunity.findUnique.mockResolvedValue({ reason: 'SHARED' });

        await expect(
            shareRoomOpportunity({ slug: SLUG, opportunityId: OPP_ID, userId: USER_ID })
        ).resolves.toEqual({ shared: true, deduped: true, reason: 'SHARED', opportunityId: OPP_ID });

        expect(prismaMock.roomOpportunity.create).not.toHaveBeenCalled();
        expect(prismaMock.room.update).not.toHaveBeenCalled();
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it('dedupes against an already-PINNED row without creating a SHARED downgrade or touching the counter', async () => {
        prismaMock.roomOpportunity.findUnique.mockResolvedValue({ reason: 'PINNED' });

        await expect(
            shareRoomOpportunity({ slug: SLUG, opportunityId: OPP_ID, userId: USER_ID })
        ).resolves.toEqual({ shared: true, deduped: true, reason: 'PINNED', opportunityId: OPP_ID });

        expect(prismaMock.roomOpportunity.create).not.toHaveBeenCalled();
        expect(prismaMock.roomOpportunity.update).not.toHaveBeenCalled();
        expect(prismaMock.room.update).not.toHaveBeenCalled();
    });

    // Fix: BUG 1 — a concurrent share winning the race between the outside-tx dedupe check and the create inside the tx surfaces as P2002 on the composite PK; it must dedupe (with the winner's reason), not 500, and the counter must not increment.
    it('maps a lost P2002 race on share create to deduped=true with the winner reason and no counter increment', async () => {
        prismaMock.roomOpportunity.findUnique
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce({ reason: 'PINNED' });
        prismaMock.roomOpportunity.create.mockRejectedValue(
            Object.assign(new Error('Unique constraint failed on roomId_opportunityId'), { code: 'P2002' })
        );

        await expect(
            shareRoomOpportunity({ slug: SLUG, opportunityId: OPP_ID, userId: USER_ID })
        ).resolves.toEqual({ shared: true, deduped: true, reason: 'PINNED', opportunityId: OPP_ID });

        expect(prismaMock.roomOpportunity.create).toHaveBeenCalledTimes(1);
        expect(prismaMock.room.update).not.toHaveBeenCalled();
        expect(prismaMock.room.updateMany).not.toHaveBeenCalled();
    });

    // Fix: BUG 1 — only P2002 is the idempotent dedupe outcome; other transaction failures must propagate unchanged (mirrors joinRoom).
    it('rethrows a non-P2002 share transaction failure unchanged', async () => {
        prismaMock.roomOpportunity.create.mockRejectedValue(new Error('database unavailable'));

        await expect(
            shareRoomOpportunity({ slug: SLUG, opportunityId: OPP_ID, userId: USER_ID })
        ).rejects.toThrow('database unavailable');
        expect(prismaMock.room.update).not.toHaveBeenCalled();
    });
});

describe('pinRoomOpportunity', () => {
    it('throws 404 when the room does not exist', async () => {
        prismaMock.room.findUnique.mockResolvedValue(null);

        await expect(pinRoomOpportunity({ slug: SLUG, opportunityId: OPP_ID, userId: USER_ID })).rejects.toMatchObject({
            message: 'Room not found',
            statusCode: 404,
        });
        expect(prismaMock.opportunity.findFirst).not.toHaveBeenCalled();
    });

    it('rejects a non-member with 403 Moderator role required', async () => {
        prismaMock.roomMember.findUnique.mockResolvedValue(null);

        await expect(pinRoomOpportunity({ slug: SLUG, opportunityId: OPP_ID, userId: USER_ID })).rejects.toMatchObject({
            message: 'Moderator role required',
            statusCode: 403,
        });
        expect(prismaMock.opportunity.findFirst).not.toHaveBeenCalled();
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it('rejects a plain MEMBER (membership alone is not enough to pin) with 403', async () => {
        prismaMock.roomMember.findUnique.mockResolvedValue({ id: 'member-1', role: 'MEMBER' });

        await expect(pinRoomOpportunity({ slug: SLUG, opportunityId: OPP_ID, userId: USER_ID })).rejects.toMatchObject({
            message: 'Moderator role required',
            statusCode: 403,
        });
        expect(prismaMock.roomOpportunity.create).not.toHaveBeenCalled();
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it('lets a MODERATOR pin a new opportunity: creates PINNED and increments opportunityCount once', async () => {
        prismaMock.roomMember.findUnique.mockResolvedValue({ id: 'member-mod', role: 'MODERATOR' });

        await expect(
            pinRoomOpportunity({ slug: SLUG, opportunityId: OPP_SLUG, userId: USER_ID })
        ).resolves.toEqual({ pinned: true, opportunityId: OPP_ID, created: true });

        expect(prismaMock.roomOpportunity.create).toHaveBeenCalledTimes(1);
        expect(prismaMock.roomOpportunity.create).toHaveBeenCalledWith({
            data: { roomId: ROOM_ID, opportunityId: OPP_ID, reason: 'PINNED', addedByUserId: USER_ID },
        });
        expect(prismaMock.room.update).toHaveBeenCalledWith({
            where: { id: ROOM_ID },
            data: { opportunityCount: { increment: 1 } },
        });
    });

    it('treats an already-PINNED row as a no-op for an ADMIN: created=false, no write, no double count', async () => {
        prismaMock.roomMember.findUnique.mockResolvedValue({ id: 'member-admin', role: 'ADMIN' });
        prismaMock.roomOpportunity.findUnique.mockResolvedValue({ reason: 'PINNED' });

        await expect(
            pinRoomOpportunity({ slug: SLUG, opportunityId: OPP_ID, userId: USER_ID })
        ).resolves.toEqual({ pinned: true, opportunityId: OPP_ID, created: false });

        expect(prismaMock.roomOpportunity.create).not.toHaveBeenCalled();
        expect(prismaMock.roomOpportunity.update).not.toHaveBeenCalled();
        expect(prismaMock.room.update).not.toHaveBeenCalled();
    });

    it('promotes a SHARED row to PINNED for a MODERATOR without incrementing opportunityCount', async () => {
        prismaMock.roomMember.findUnique.mockResolvedValue({ id: 'member-mod', role: 'MODERATOR' });
        prismaMock.roomOpportunity.findUnique.mockResolvedValue({ reason: 'SHARED' });

        await expect(
            pinRoomOpportunity({ slug: SLUG, opportunityId: OPP_ID, userId: USER_ID })
        ).resolves.toEqual({ pinned: true, opportunityId: OPP_ID, created: false, promoted: true });

        expect(prismaMock.roomOpportunity.update).toHaveBeenCalledTimes(1);
        // Fix: BUG 3b — promotion must preserve the original addedByUserId, so the update touches only reason.
        expect(prismaMock.roomOpportunity.update).toHaveBeenCalledWith({
            where: { roomId_opportunityId: { roomId: ROOM_ID, opportunityId: OPP_ID } },
            data: { reason: 'PINNED' },
        });
        expect(prismaMock.roomOpportunity.create).not.toHaveBeenCalled();
        expect(prismaMock.room.update).not.toHaveBeenCalled();
    });

    // Fix: BUG 1 — a concurrent pin/share winning the race inside the pin transaction surfaces as P2002 on create; it must be a created=false no-op, not a 500, and the counter must not increment.
    it('maps a lost P2002 race on pin create to created=false without incrementing opportunityCount', async () => {
        prismaMock.roomMember.findUnique.mockResolvedValue({ id: 'member-mod', role: 'MODERATOR' });
        prismaMock.roomOpportunity.findUnique.mockResolvedValue(null);
        prismaMock.roomOpportunity.create.mockRejectedValue(
            Object.assign(new Error('Unique constraint failed on roomId_opportunityId'), { code: 'P2002' })
        );

        await expect(
            pinRoomOpportunity({ slug: SLUG, opportunityId: OPP_ID, userId: USER_ID })
        ).resolves.toEqual({ pinned: true, opportunityId: OPP_ID, created: false });

        expect(prismaMock.roomOpportunity.create).toHaveBeenCalledTimes(1);
        expect(prismaMock.room.update).not.toHaveBeenCalled();
        expect(prismaMock.room.updateMany).not.toHaveBeenCalled();
    });

    // Fix: BUG 3b — SHARED->PINNED promotion by a different moderator must preserve the original sharer's attribution, not overwrite addedByUserId with the pinner.
    it('preserves the original addedByUserId when promoting a SHARED row shared by someone else', async () => {
        prismaMock.roomMember.findUnique.mockResolvedValue({ id: 'member-mod', role: 'MODERATOR' });
        prismaMock.roomOpportunity.findUnique.mockResolvedValue({ reason: 'SHARED', addedByUserId: OTHER_USER_ID });

        await expect(
            pinRoomOpportunity({ slug: SLUG, opportunityId: OPP_ID, userId: USER_ID })
        ).resolves.toEqual({ pinned: true, opportunityId: OPP_ID, created: false, promoted: true });

        expect(prismaMock.roomOpportunity.update).toHaveBeenCalledTimes(1);
        expect(prismaMock.roomOpportunity.update).toHaveBeenCalledWith({
            where: { roomId_opportunityId: { roomId: ROOM_ID, opportunityId: OPP_ID } },
            data: { reason: 'PINNED' },
        });
        const updateArg = prismaMock.roomOpportunity.update.mock.calls[0][0];
        expect(updateArg.data).not.toHaveProperty('addedByUserId');
        expect(prismaMock.room.update).not.toHaveBeenCalled();
    });

    // Fix: BUG 1 — a P2002 raised on the promotion path inside the pin transaction is likewise an idempotent no-op (created=false, no promoted flag), not a 500, with no counter change.
    it('maps a lost P2002 race on pin promotion to created=false without a counter change', async () => {
        prismaMock.roomMember.findUnique.mockResolvedValue({ id: 'member-mod', role: 'MODERATOR' });
        prismaMock.roomOpportunity.findUnique.mockResolvedValue({ reason: 'SHARED', addedByUserId: OTHER_USER_ID });
        prismaMock.roomOpportunity.update.mockRejectedValue(
            Object.assign(new Error('Unique constraint failed on roomId_opportunityId'), { code: 'P2002' })
        );

        await expect(
            pinRoomOpportunity({ slug: SLUG, opportunityId: OPP_ID, userId: USER_ID })
        ).resolves.toEqual({ pinned: true, opportunityId: OPP_ID, created: false });

        expect(prismaMock.roomOpportunity.update).toHaveBeenCalledTimes(1);
        expect(prismaMock.room.update).not.toHaveBeenCalled();
        expect(prismaMock.room.updateMany).not.toHaveBeenCalled();
    });

    // Fix: BUG 1 — only P2002 is the idempotent no-op; other pin transaction failures must propagate unchanged (mirrors joinRoom).
    it('rethrows a non-P2002 pin transaction failure unchanged', async () => {
        prismaMock.roomMember.findUnique.mockResolvedValue({ id: 'member-mod', role: 'MODERATOR' });
        prismaMock.roomOpportunity.create.mockRejectedValue(new Error('database unavailable'));

        await expect(
            pinRoomOpportunity({ slug: SLUG, opportunityId: OPP_ID, userId: USER_ID })
        ).rejects.toThrow('database unavailable');
        expect(prismaMock.room.update).not.toHaveBeenCalled();
    });
});

describe('removeRoomOpportunity', () => {
    it('throws 404 when the room does not exist, before resolving the opportunity', async () => {
        prismaMock.room.findUnique.mockResolvedValue(null);

        await expect(
            removeRoomOpportunity({ slug: SLUG, opportunityId: OPP_ID, userId: USER_ID })
        ).rejects.toMatchObject({ message: 'Room not found', statusCode: 404 });
        expect(prismaMock.opportunity.findFirst).not.toHaveBeenCalled();
    });

    it('throws 404 when the opportunity is not in the room and deletes nothing', async () => {
        prismaMock.roomOpportunity.findUnique.mockResolvedValue(null);

        await expect(
            removeRoomOpportunity({ slug: SLUG, opportunityId: OPP_ID, userId: USER_ID })
        ).rejects.toMatchObject({ message: 'Opportunity is not in this room', statusCode: 404 });
        expect(prismaMock.roomOpportunity.delete).not.toHaveBeenCalled();
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it('lets the owner remove their own SHARED row and decrements opportunityCount once', async () => {
        prismaMock.roomOpportunity.findUnique.mockResolvedValue({ reason: 'SHARED', addedByUserId: USER_ID });

        await expect(
            removeRoomOpportunity({ slug: SLUG, opportunityId: OPP_ID, userId: USER_ID })
        ).resolves.toEqual({ removed: true, opportunityId: OPP_ID });

        expect(prismaMock.roomOpportunity.delete).toHaveBeenCalledTimes(1);
        expect(prismaMock.roomOpportunity.delete).toHaveBeenCalledWith({
            where: { roomId_opportunityId: { roomId: ROOM_ID, opportunityId: OPP_ID } },
        });
        // Fix: BUG 3a — decrement goes through guarded updateMany (opportunityCount > 0), never room.update.
        expect(prismaMock.room.updateMany).toHaveBeenCalledWith({
            where: { id: ROOM_ID, opportunityCount: { gt: 0 } },
            data: { opportunityCount: { decrement: 1 } },
        });
        expect(prismaMock.room.update).not.toHaveBeenCalled();
    });

    it("rejects a plain MEMBER removing someone else's SHARED row with 403 and deletes nothing", async () => {
        prismaMock.roomOpportunity.findUnique.mockResolvedValue({ reason: 'SHARED', addedByUserId: OTHER_USER_ID });
        prismaMock.roomMember.findUnique.mockResolvedValue({ id: 'member-1', role: 'MEMBER' });

        await expect(
            removeRoomOpportunity({ slug: SLUG, opportunityId: OPP_ID, userId: USER_ID })
        ).rejects.toMatchObject({ message: 'Moderator role required', statusCode: 403 });
        expect(prismaMock.roomOpportunity.delete).not.toHaveBeenCalled();
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it("lets a MODERATOR remove someone else's SHARED row", async () => {
        prismaMock.roomOpportunity.findUnique.mockResolvedValue({ reason: 'SHARED', addedByUserId: OTHER_USER_ID });
        prismaMock.roomMember.findUnique.mockResolvedValue({ id: 'member-mod', role: 'MODERATOR' });

        await expect(
            removeRoomOpportunity({ slug: SLUG, opportunityId: OPP_ID, userId: USER_ID })
        ).resolves.toEqual({ removed: true, opportunityId: OPP_ID });
        expect(prismaMock.roomOpportunity.delete).toHaveBeenCalledTimes(1);
        // Fix: BUG 3a — decrement goes through guarded updateMany (opportunityCount > 0), never room.update.
        expect(prismaMock.room.updateMany).toHaveBeenCalledWith({
            where: { id: ROOM_ID, opportunityCount: { gt: 0 } },
            data: { opportunityCount: { decrement: 1 } },
        });
        expect(prismaMock.room.update).not.toHaveBeenCalled();
    });

    it('requires a moderator even for the PINNED row owner when they are only a MEMBER', async () => {
        prismaMock.roomOpportunity.findUnique.mockResolvedValue({ reason: 'PINNED', addedByUserId: USER_ID });
        prismaMock.roomMember.findUnique.mockResolvedValue({ id: 'member-1', role: 'MEMBER' });

        await expect(
            removeRoomOpportunity({ slug: SLUG, opportunityId: OPP_ID, userId: USER_ID })
        ).rejects.toMatchObject({ message: 'Moderator role required', statusCode: 403 });
        expect(prismaMock.roomOpportunity.delete).not.toHaveBeenCalled();
    });

    it('lets an ADMIN remove a PINNED row', async () => {
        prismaMock.roomOpportunity.findUnique.mockResolvedValue({ reason: 'PINNED', addedByUserId: OTHER_USER_ID });
        prismaMock.roomMember.findUnique.mockResolvedValue({ id: 'member-admin', role: 'ADMIN' });

        await expect(
            removeRoomOpportunity({ slug: SLUG, opportunityId: OPP_ID, userId: USER_ID })
        ).resolves.toEqual({ removed: true, opportunityId: OPP_ID });
        expect(prismaMock.roomOpportunity.delete).toHaveBeenCalledTimes(1);
        // Fix: BUG 3a — decrement goes through guarded updateMany (opportunityCount > 0), never room.update.
        expect(prismaMock.room.updateMany).toHaveBeenCalledWith({
            where: { id: ROOM_ID, opportunityCount: { gt: 0 } },
            data: { opportunityCount: { decrement: 1 } },
        });
        expect(prismaMock.room.update).not.toHaveBeenCalled();
    });

    // Fix: BUG 2 — an ex-member who originally SHARED a row is no longer a member, so the own-SHARED removal path must fail the membership guard (403) and delete nothing (member owner success is covered by the existing owner test above).
    it('blocks an ex-member owner removing their own SHARED row with the membership guard error and deletes nothing', async () => {
        prismaMock.roomOpportunity.findUnique.mockResolvedValue({ reason: 'SHARED', addedByUserId: USER_ID });
        prismaMock.roomMember.findUnique.mockResolvedValue(null);

        await expect(
            removeRoomOpportunity({ slug: SLUG, opportunityId: OPP_ID, userId: USER_ID })
        ).rejects.toMatchObject({ message: 'Join the room before sharing', statusCode: 403 });

        expect(prismaMock.roomMember.findUnique).toHaveBeenCalledWith({
            where: { roomId_userId: { roomId: ROOM_ID, userId: USER_ID } },
            select: { id: true, role: true },
        });
        expect(prismaMock.roomOpportunity.delete).not.toHaveBeenCalled();
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
        expect(prismaMock.room.update).not.toHaveBeenCalled();
        expect(prismaMock.room.updateMany).not.toHaveBeenCalled();
    });

    // Fix: BUG 3a — when opportunityCount has already drifted to 0, removal must go through the > 0 guarded updateMany (mirroring leaveRoom) so the counter floors at 0 instead of going negative; a guarded no-match (count 0) still removes the row.
    it('floors opportunityCount at 0 on removal via the guarded updateMany when the count is already 0', async () => {
        prismaMock.roomOpportunity.findUnique.mockResolvedValue({ reason: 'SHARED', addedByUserId: USER_ID });
        prismaMock.roomMember.findUnique.mockResolvedValue({ id: 'member-1', role: 'MEMBER' });
        prismaMock.room.updateMany.mockResolvedValue({ count: 0 });

        await expect(
            removeRoomOpportunity({ slug: SLUG, opportunityId: OPP_ID, userId: USER_ID })
        ).resolves.toEqual({ removed: true, opportunityId: OPP_ID });

        expect(prismaMock.roomOpportunity.delete).toHaveBeenCalledTimes(1);
        expect(prismaMock.room.updateMany).toHaveBeenCalledTimes(1);
        expect(prismaMock.room.updateMany).toHaveBeenCalledWith({
            where: { id: ROOM_ID, opportunityCount: { gt: 0 } },
            data: { opportunityCount: { decrement: 1 } },
        });
        expect(prismaMock.room.update).not.toHaveBeenCalled();
    });
});