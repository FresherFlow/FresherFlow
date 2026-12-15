import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Direct-service slice of activity.service.ts (getUserActivity — the live
 * surface, called by routes/community/users.ts), previously at 0% lines
 * (isolated probe via community.test.ts: 0/11 lines).
 *
 * expireJobNotifyEngagedUsers was removed as provably dead in this same run
 * (zero callers repo-wide incl. tests/worker/cron/scripts; see report) and
 * is not pinned here.
 *
 * Seam: getUserActivity observed at the mocked Prisma boundary, with the
 * real mapCommentUser from ./shared. Expected values are literals.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        user: { findUnique: vi.fn() },
        opportunityComment: {
            findMany: vi.fn(),
            count: vi.fn(),
        },
        jobSignal: { count: vi.fn() },
        jobSubmission: { count: vi.fn() },
    };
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

import { getUserActivity } from '../infrastructure/services/community/activity.service';

const { prismaMock } = h;

const USER_ROW = {
    id: 'user-1',
    username: 'ada',
    fullName: 'Ada Lovelace',
    profile: { avatarUrl: 'https://example.com/a.png' },
};

const COMMENT_ROW = {
    id: 'c-1',
    text: 'Great role',
    commentType: 'EXPERIENCE',
    opportunityId: 'opp-1',
    createdAt: new Date('2026-04-01T00:00:00.000Z'),
    opportunity: { id: 'opp-1', slug: 'acme-backend', title: 'Backend Intern' },
};

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.user.findUnique.mockResolvedValue(USER_ROW);
    prismaMock.opportunityComment.findMany.mockResolvedValue([COMMENT_ROW]);
    prismaMock.opportunityComment.count.mockResolvedValue(7);
    prismaMock.jobSignal.count.mockResolvedValue(3);
    prismaMock.jobSubmission.count.mockResolvedValue(2);
});

describe('getUserActivity', () => {
    it('loads the user by username and returns mapped user, counts, and newest comments', async () => {
        const result = await getUserActivity('ada');

        expect(prismaMock.user.findUnique).toHaveBeenCalledWith({
            where: { username: 'ada' },
            select: {
                id: true,
                username: true,
                fullName: true,
                profile: { select: { avatarUrl: true } },
            },
        });
        expect(prismaMock.opportunityComment.findMany).toHaveBeenCalledWith({
            where: { userId: 'user-1', deletedAt: null },
            orderBy: { createdAt: 'desc' },
            take: 20,
            select: {
                id: true,
                text: true,
                commentType: true,
                opportunityId: true,
                createdAt: true,
                opportunity: { select: { id: true, slug: true, title: true } },
            },
        });
        expect(prismaMock.opportunityComment.count).toHaveBeenCalledWith({
            where: { userId: 'user-1', deletedAt: null },
        });
        expect(prismaMock.jobSignal.count).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
        expect(prismaMock.jobSubmission.count).toHaveBeenCalledWith({ where: { submittedById: 'user-1' } });

        expect(result.user).toEqual({
            id: 'user-1',
            fullName: 'Ada Lovelace',
            username: 'ada',
            avatarUrl: 'https://example.com/a.png',
        });
        expect(result.counts).toEqual({ comments: 7, signals: 3, submissions: 2 });
        expect(result.comments).toEqual([COMMENT_ROW]);
    });

    it('Fix: normalizes the username (trim + lowercase) like every sibling public read', async () => {
        await getUserActivity('  ADA  ');

        expect(prismaMock.user.findUnique).toHaveBeenCalledWith(
            expect.objectContaining({ where: { username: 'ada' } }),
        );
    });

    it('maps avatarUrl to null when the user has no profile row', async () => {
        prismaMock.user.findUnique.mockResolvedValue({ ...USER_ROW, profile: null });

        const result = await getUserActivity('ada');

        expect(result.user.avatarUrl).toBeNull();
    });

    it('throws 404 and runs no activity queries for an unknown username', async () => {
        prismaMock.user.findUnique.mockResolvedValue(null);

        await expect(getUserActivity('nobody')).rejects.toMatchObject({
            message: 'User not found',
            statusCode: 404,
        });
        expect(prismaMock.opportunityComment.findMany).not.toHaveBeenCalled();
        expect(prismaMock.jobSignal.count).not.toHaveBeenCalled();
    });

    it('defaults limit to 20 and clamps into [1, 50]', async () => {
        await getUserActivity('ada', { limit: 500 });
        expect(prismaMock.opportunityComment.findMany.mock.calls[0][0].take).toBe(50);

        vi.clearAllMocks();
        prismaMock.user.findUnique.mockResolvedValue(USER_ROW);
        prismaMock.opportunityComment.findMany.mockResolvedValue([]);
        prismaMock.opportunityComment.count.mockResolvedValue(0);
        prismaMock.jobSignal.count.mockResolvedValue(0);
        prismaMock.jobSubmission.count.mockResolvedValue(0);

        await getUserActivity('ada', { limit: 0 });
        expect(prismaMock.opportunityComment.findMany.mock.calls[0][0].take).toBe(1);
    });

    it('returns zero counts and no comments for a user with no activity', async () => {
        prismaMock.opportunityComment.findMany.mockResolvedValue([]);
        prismaMock.opportunityComment.count.mockResolvedValue(0);
        prismaMock.jobSignal.count.mockResolvedValue(0);
        prismaMock.jobSubmission.count.mockResolvedValue(0);

        const result = await getUserActivity('ada');

        expect(result.counts).toEqual({ comments: 0, signals: 0, submissions: 0 });
        expect(result.comments).toEqual([]);
    });
});