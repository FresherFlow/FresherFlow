import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * interviewExperiences.service.ts (list / summary / create / vote).
 *
 * This file had no suite at all (0.00% lines in the coverage summary; the
 * only tests mentioning interview experiences drive the admin routes in
 * admin-moderation.test.ts, which never reach this public service).
 *
 * Seam: the public exports observed at the mocked Prisma boundary
 * (infrastructure/database/prisma, the same object handed to $transaction
 * callbacks), exactly as in rooms-membership.test.ts. Slug-or-id resolution
 * runs through the real resolveOpportunity in ./shared against the mocked
 * opportunity.findFirst. Expected values are independent literals.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        opportunity: {
            findFirst: vi.fn(),
        },
        interviewExperience: {
            findMany: vi.fn(),
            count: vi.fn(),
            groupBy: vi.fn(),
            create: vi.fn(),
            findUnique: vi.fn(),
            update: vi.fn(),
        },
        interviewExperienceVote: {
            findUnique: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
            delete: vi.fn(),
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
    createInterviewExperience,
    getInterviewExperienceSummary,
    listInterviewExperiences,
    voteInterviewExperience,
} from '../infrastructure/services/community/interviewExperiences.service';

const { prismaMock } = h;

const OPP_ID = 'opp-1';
const OPP_SLUG = 'backend-engineer-acme-1a2b3c';
const EXP_ID = 'exp-1';
const USER_ID = 'user-1';

const OPPORTUNITY_ROW = {
    id: OPP_ID,
    slug: OPP_SLUG,
    title: 'Backend Engineer',
    company: 'Acme',
    postedByUserId: 'admin-1',
};

function authorRow(id: string, avatarUrl: string | null = null) {
    return { id, fullName: `Name ${id}`, username: `user_${id}`, profile: { avatarUrl } };
}

function experienceRow(overrides: Record<string, unknown> = {}) {
    return {
        id: EXP_ID,
        opportunityId: OPP_ID,
        authorId: 'user-9',
        role: 'Backend Engineer',
        batch: 2026,
        rounds: [{ name: 'OA', questions: ['q1', 'q2'] }],
        difficulty: 'MEDIUM',
        result: 'SELECTED',
        interviewDate: new Date('2026-05-01T00:00:00.000Z'),
        overallNotes: 'notes',
        status: 'ACTIVE',
        upvotes: 3,
        downvotes: 1,
        createdAt: new Date('2026-05-02T00:00:00.000Z'),
        author: authorRow('user-9', 'https://example.com/avatar.png'),
        votes: [{ value: 1 }],
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.$transaction.mockImplementation(async (cb: (tx: typeof prismaMock) => unknown) => cb(prismaMock));
    prismaMock.opportunity.findFirst.mockResolvedValue(OPPORTUNITY_ROW);
    prismaMock.interviewExperience.findMany.mockResolvedValue([]);
    prismaMock.interviewExperience.count.mockResolvedValue(0);
    prismaMock.interviewExperience.groupBy.mockResolvedValue([]);
    prismaMock.interviewExperience.create.mockResolvedValue(experienceRow({ votes: undefined }));
    prismaMock.interviewExperience.findUnique.mockResolvedValue({ id: EXP_ID });
    prismaMock.interviewExperience.update.mockResolvedValue({ id: EXP_ID });
    prismaMock.interviewExperienceVote.findUnique.mockResolvedValue(null);
    prismaMock.interviewExperienceVote.create.mockResolvedValue({ id: 'vote-new' });
    prismaMock.interviewExperienceVote.update.mockResolvedValue({ id: 'vote-1' });
    prismaMock.interviewExperienceVote.delete.mockResolvedValue({ id: 'vote-1' });
    prismaMock.interviewExperienceVote.groupBy.mockResolvedValue([]);
});

describe('listInterviewExperiences', () => {
    it('resolves a slug-or-id to the canonical opportunity and defaults to page 1 / limit 20', async () => {
        const result = await listInterviewExperiences(OPP_SLUG, { userId: USER_ID });

        expect(prismaMock.opportunity.findFirst).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { OR: [{ slug: OPP_SLUG }, { id: OPP_SLUG }], deletedAt: null },
            })
        );
        expect(prismaMock.interviewExperience.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { opportunityId: OPP_ID, status: 'ACTIVE' },
                orderBy: { createdAt: 'desc' },
                skip: 0,
                take: 20,
            })
        );
        expect(prismaMock.interviewExperience.count).toHaveBeenCalledWith({
            where: { opportunityId: OPP_ID, status: 'ACTIVE' },
        });
        expect(result).toEqual({ experiences: [], total: 0, page: 1, limit: 20, hasMore: false });
    });

    it('clamps limit to [1, 50], computes skip for later pages, and scopes the vote probe to the viewer', async () => {
        const result = await listInterviewExperiences(OPP_ID, { page: 3, limit: 999, userId: USER_ID });

        expect(result).toMatchObject({ page: 3, limit: 50, total: 0, hasMore: false });
        const findManyArg = prismaMock.interviewExperience.findMany.mock.calls[0][0];
        expect(findManyArg).toMatchObject({ skip: 100, take: 50 });
        expect(findManyArg.include.votes.where).toEqual({ userId: USER_ID });

        await listInterviewExperiences(OPP_ID, { limit: 0, userId: USER_ID });
        expect(prismaMock.interviewExperience.findMany.mock.calls[1][0]).toMatchObject({ take: 1 });
    });

    it('maps author avatar, passes rounds/votes through, and derives myVote (null when the viewer has not voted)', async () => {
        const voted = experienceRow();
        const unvoted = experienceRow({ id: 'exp-2', votes: [] });
        prismaMock.interviewExperience.findMany.mockResolvedValue([voted, unvoted]);
        prismaMock.interviewExperience.count.mockResolvedValue(2);

        const result = await listInterviewExperiences(OPP_ID, { userId: USER_ID });

        expect(result.hasMore).toBe(false);
        expect(result.experiences).toEqual([
            {
                ...voted,
                author: {
                    id: 'user-9',
                    fullName: 'Name user-9',
                    username: 'user_user-9',
                    avatarUrl: 'https://example.com/avatar.png',
                },
                myVote: 1,
            },
            {
                ...unvoted,
                author: {
                    id: 'user-9',
                    fullName: 'Name user-9',
                    username: 'user_user-9',
                    avatarUrl: 'https://example.com/avatar.png',
                },
                myVote: null,
            },
        ]);
    });

    it('reports hasMore only strictly past the exact total boundary (page*limit < total)', async () => {
        prismaMock.interviewExperience.count.mockResolvedValue(20);

        const exact = await listInterviewExperiences(OPP_ID, { page: 1, limit: 20 });
        expect(exact.hasMore).toBe(false);

        prismaMock.interviewExperience.count.mockResolvedValue(21);
        const past = await listInterviewExperiences(OPP_ID, { page: 1, limit: 20 });
        expect(past.hasMore).toBe(true);
    });

    // Regression: a guest passes userId null. The vote probe must be skipped
    // entirely (Prisma omits undefined where-fields, so probing with
    // { userId: undefined } would return every vote and present votes[0] --
    // someone else's -- as the guest's myVote). The mock row simulates the
    // old unfiltered DB outcome; the service must neither issue the probe
    // nor surface that vote.
    it('does not attribute another user\'s vote to a guest viewer (myVote must be null, no vote probe)', async () => {
        prismaMock.interviewExperience.findMany.mockResolvedValue([experienceRow({ votes: [{ value: -1 }] })]);
        prismaMock.interviewExperience.count.mockResolvedValue(1);

        const result = await listInterviewExperiences(OPP_ID, { userId: null });

        expect(prismaMock.interviewExperience.findMany.mock.calls[0][0].include.votes).toBeUndefined();
        expect(result.experiences[0].myVote).toBeNull();
        expect(result.experiences[0].votes).toEqual([]);
    });

    it('clamps page to >= 1 (integer-floored) so skip is never negative or fractional', async () => {
        for (const badPage of [0, -3, 0.5, 1.9]) {
            await listInterviewExperiences(OPP_ID, { page: badPage, userId: USER_ID });
            const calls = prismaMock.interviewExperience.findMany.mock.calls;
            const arg = calls[calls.length - 1][0];
            expect(arg).toMatchObject({ skip: 0, take: 20 });
        }

        const floored = await listInterviewExperiences(OPP_ID, { page: 2.9, limit: 20, userId: USER_ID });
        expect(floored.page).toBe(2);
        const calls = prismaMock.interviewExperience.findMany.mock.calls;
        expect(calls[calls.length - 1][0]).toMatchObject({ skip: 20, take: 20 });
    });
});

describe('getInterviewExperienceSummary', () => {
    it('returns zeroed counts and a null average when there are no experiences', async () => {
        const result = await getInterviewExperienceSummary(OPP_SLUG);

        expect(result).toEqual({
            total: 0,
            selected: 0,
            rejected: 0,
            waiting: 0,
            avgDifficulty: null,
            byResult: {},
            byDifficulty: {},
        });
    });

    it('counts selected/rejected/waiting, skips null group rows, and rounds the weighted difficulty average', async () => {
        prismaMock.interviewExperience.count.mockResolvedValue(7);
        prismaMock.interviewExperience.groupBy.mockImplementation(async (arg: { by: string[] }) =>
            arg.by[0] === 'result'
                ? [
                      { result: 'SELECTED', _count: { _all: 3 } },
                      { result: 'REJECTED', _count: { _all: 1 } },
                      { result: null, _count: { _all: 2 } },
                  ]
                : [
                      { difficulty: 'EASY', _count: { _all: 1 } },
                      { difficulty: 'HARD', _count: { _all: 3 } },
                      { difficulty: null, _count: { _all: 2 } },
                  ]
        );

        const result = await getInterviewExperienceSummary(OPP_ID);

        // Weights: EASY=0 x1, HARD=2 x3 -> (0 + 6) / 4 = 1.5 -> round -> 2 -> HARD.
        expect(result).toEqual({
            total: 7,
            selected: 3,
            rejected: 1,
            waiting: 0,
            avgDifficulty: 'HARD',
            byResult: { SELECTED: 3, REJECTED: 1 },
            byDifficulty: { EASY: 1, HARD: 3 },
        });
    });

    it('excludes unknown difficulty values from the average denominator, and averages to null when only unknown values exist', async () => {
        prismaMock.interviewExperience.count.mockResolvedValue(6);
        prismaMock.interviewExperience.groupBy.mockImplementation(async (arg: { by: string[] }) =>
            arg.by[0] === 'result'
                ? [{ result: 'WAITING', _count: { _all: 6 } }]
                : [
                      { difficulty: 'EXTREME', _count: { _all: 5 } },
                      { difficulty: 'EASY', _count: { _all: 1 } },
                  ]
        );

        const mixed = await getInterviewExperienceSummary(OPP_ID);
        expect(mixed.avgDifficulty).toBe('EASY');
        expect(mixed.waiting).toBe(6);
        expect(mixed.byDifficulty).toEqual({ EXTREME: 5, EASY: 1 });

        prismaMock.interviewExperience.groupBy.mockImplementation(async (arg: { by: string[] }) =>
            arg.by[0] === 'result' ? [] : [{ difficulty: 'EXTREME', _count: { _all: 5 } }]
        );
        const onlyUnknown = await getInterviewExperienceSummary(OPP_ID);
        expect(onlyUnknown.avgDifficulty).toBeNull();
    });
});

describe('createInterviewExperience', () => {
    it('stores the canonical opportunity id, trims text, nulls blank notes and an unparseable date, and maps the author', async () => {
        const result = await createInterviewExperience({
            authorId: USER_ID,
            opportunityId: OPP_SLUG,
            role: '  Backend Engineer  ',
            rounds: [{ name: 'OA', questions: ['q1'] }],
            interviewDate: 'not-a-date',
            overallNotes: '   ',
        });

        expect(prismaMock.opportunity.findFirst).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { OR: [{ slug: OPP_SLUG }, { id: OPP_SLUG }], deletedAt: null },
            })
        );
        expect(prismaMock.interviewExperience.create).toHaveBeenCalledWith({
            data: {
                opportunityId: OPP_ID,
                authorId: USER_ID,
                role: 'Backend Engineer',
                batch: null,
                rounds: [{ name: 'OA', questions: ['q1'] }],
                difficulty: null,
                result: null,
                interviewDate: null,
                overallNotes: null,
                status: 'ACTIVE',
            },
            include: { author: { select: expect.any(Object) } },
        });
        expect(result.author).toEqual({
            id: 'user-9',
            fullName: 'Name user-9',
            username: 'user_user-9',
            avatarUrl: 'https://example.com/avatar.png',
        });
        expect(result.myVote).toBeNull();
        expect(result.rounds).toEqual([{ name: 'OA', questions: ['q1', 'q2'] }]);
    });

    it('parses a valid interview date and keeps a trimmed overallNotes and batch', async () => {
        await createInterviewExperience({
            authorId: USER_ID,
            opportunityId: OPP_ID,
            role: 'SDE',
            batch: 2027,
            rounds: [{ name: 'Tech', questions: ['design'], notes: 'deep dive' }],
            difficulty: 'HARD',
            result: 'WAITING',
            interviewDate: '2026-05-01',
            overallNotes: '  strong round  ',
        });

        const createArg = prismaMock.interviewExperience.create.mock.calls[0][0];
        expect(createArg.data).toMatchObject({
            batch: 2027,
            difficulty: 'HARD',
            result: 'WAITING',
            overallNotes: 'strong round',
        });
        expect(createArg.data.interviewDate).toEqual(new Date('2026-05-01T00:00:00.000Z'));
        expect(createArg.data.rounds).toEqual([{ name: 'Tech', questions: ['design'], notes: 'deep dive' }]);
    });
});

describe('voteInterviewExperience', () => {
    it('throws 404 for a missing or non-ACTIVE experience and opens no transaction', async () => {
        prismaMock.interviewExperience.findUnique.mockResolvedValue(null);

        await expect(voteInterviewExperience({ experienceId: 'nope', userId: USER_ID, value: 1 })).rejects.toMatchObject({
            message: 'Interview experience not found',
            statusCode: 404,
        });
        expect(prismaMock.interviewExperience.findUnique).toHaveBeenCalledWith({
            where: { id: 'nope', status: 'ACTIVE' },
            select: { id: true },
        });
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it('creates a first vote, recomputes up/down counts from the groupBy, and returns myVote', async () => {
        prismaMock.interviewExperienceVote.groupBy.mockResolvedValue([
            { value: 1, _count: { _all: 3 } },
            { value: -1, _count: { _all: 1 } },
        ]);

        const result = await voteInterviewExperience({ experienceId: EXP_ID, userId: USER_ID, value: 1 });

        expect(prismaMock.interviewExperienceVote.create).toHaveBeenCalledWith({
            data: { interviewExperienceId: EXP_ID, userId: USER_ID, value: 1 },
        });
        expect(prismaMock.interviewExperienceVote.delete).not.toHaveBeenCalled();
        expect(prismaMock.interviewExperienceVote.update).not.toHaveBeenCalled();
        expect(prismaMock.interviewExperience.update).toHaveBeenCalledWith({
            where: { id: EXP_ID },
            data: { upvotes: 3, downvotes: 1 },
        });
        expect(result).toEqual({ upvotes: 3, downvotes: 1, myVote: 1 });
    });

    it('toggles the same vote off by deleting the row and returns myVote null', async () => {
        prismaMock.interviewExperienceVote.findUnique.mockResolvedValue({ id: 'vote-1', value: 1 });
        prismaMock.interviewExperienceVote.groupBy.mockResolvedValue([{ value: -1, _count: { _all: 2 } }]);

        const result = await voteInterviewExperience({ experienceId: EXP_ID, userId: USER_ID, value: 1 });

        expect(prismaMock.interviewExperienceVote.delete).toHaveBeenCalledWith({ where: { id: 'vote-1' } });
        expect(prismaMock.interviewExperienceVote.create).not.toHaveBeenCalled();
        expect(prismaMock.interviewExperienceVote.update).not.toHaveBeenCalled();
        expect(prismaMock.interviewExperience.update).toHaveBeenCalledWith({
            where: { id: EXP_ID },
            data: { upvotes: 0, downvotes: 2 },
        });
        expect(result).toEqual({ upvotes: 0, downvotes: 2, myVote: null });
    });

    it('switches an opposite vote by updating the existing row in place', async () => {
        prismaMock.interviewExperienceVote.findUnique.mockResolvedValue({ id: 'vote-1', value: 1 });
        prismaMock.interviewExperienceVote.groupBy.mockResolvedValue([
            { value: 1, _count: { _all: 2 } },
            { value: -1, _count: { _all: 4 } },
        ]);

        const result = await voteInterviewExperience({ experienceId: EXP_ID, userId: USER_ID, value: -1 });

        expect(prismaMock.interviewExperienceVote.update).toHaveBeenCalledWith({
            where: { id: 'vote-1' },
            data: { value: -1 },
        });
        expect(prismaMock.interviewExperienceVote.create).not.toHaveBeenCalled();
        expect(prismaMock.interviewExperienceVote.delete).not.toHaveBeenCalled();
        expect(result).toEqual({ upvotes: 2, downvotes: 4, myVote: -1 });
    });

    it('defaults both counts to 0 when the post-vote groupBy returns no rows', async () => {
        const result = await voteInterviewExperience({ experienceId: EXP_ID, userId: USER_ID, value: -1 });

        expect(prismaMock.interviewExperience.update).toHaveBeenCalledWith({
            where: { id: EXP_ID },
            data: { upvotes: 0, downvotes: 0 },
        });
        expect(result).toEqual({ upvotes: 0, downvotes: 0, myVote: -1 });
    });
});
