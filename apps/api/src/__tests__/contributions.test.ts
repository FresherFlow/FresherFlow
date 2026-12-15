import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Direct-service slice of contributions.service.ts (listMyContributions),
 * previously at 16.66% lines (isolated probe via community.test.ts: 1/6
 * lines — only the module-load line ran; no suite loads this function).
 *
 * Seam: listMyContributions observed at the mocked Prisma boundary.
 * Expected query shapes and output mappings are independent literals.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        communityPost: { findMany: vi.fn() },
        interviewExperience: { findMany: vi.fn() },
        applicationUpdate: { findMany: vi.fn() },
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

import { listMyContributions } from '../infrastructure/services/community/contributions.service';

const { prismaMock } = h;

const OPPORTUNITY = { id: 'opp-1', slug: 'acme-backend', title: 'Backend Intern' };
const OPP_SELECT = { id: true, slug: true, title: true };

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.communityPost.findMany.mockResolvedValue([
        {
            id: 'post-1',
            title: 'Hiring update',
            category: 'HIRING_UPDATE',
            status: 'ACTIVE',
            createdAt: new Date('2026-04-09T10:00:00.000Z'),
        },
    ]);
    prismaMock.interviewExperience.findMany.mockResolvedValue([
        {
            id: 'exp-1',
            role: 'SDE Intern',
            status: 'PUBLISHED',
            createdAt: new Date('2026-04-08T10:00:00.000Z'),
            opportunity: OPPORTUNITY,
        },
    ]);
    prismaMock.applicationUpdate.findMany.mockResolvedValue([
        {
            id: 'upd-1',
            status: 'SELECTED',
            description: 'Cleared all rounds',
            createdAt: new Date('2026-04-07T10:00:00.000Z'),
            opportunity: OPPORTUNITY,
        },
    ]);
});

describe('listMyContributions', () => {
    it('queries all three contribution kinds for the author, newest first, take 20', async () => {
        await listMyContributions('user-1');

        expect(prismaMock.communityPost.findMany).toHaveBeenCalledWith({
            where: { authorId: 'user-1' },
            orderBy: { createdAt: 'desc' },
            take: 20,
            select: { id: true, title: true, category: true, status: true, createdAt: true },
        });
        expect(prismaMock.interviewExperience.findMany).toHaveBeenCalledWith({
            where: { authorId: 'user-1' },
            orderBy: { createdAt: 'desc' },
            take: 20,
            select: {
                id: true,
                role: true,
                status: true,
                createdAt: true,
                opportunity: { select: OPP_SELECT },
            },
        });
        expect(prismaMock.applicationUpdate.findMany).toHaveBeenCalledWith({
            where: { authorId: 'user-1' },
            orderBy: { createdAt: 'desc' },
            take: 20,
            select: {
                id: true,
                status: true,
                description: true,
                createdAt: true,
                opportunity: { select: OPP_SELECT },
            },
        });
    });

    it('maps rows with ISO dates and renames interview/update statuses', async () => {
        const result = await listMyContributions('user-1');

        expect(result).toEqual({
            posts: [
                {
                    id: 'post-1',
                    title: 'Hiring update',
                    category: 'HIRING_UPDATE',
                    status: 'ACTIVE',
                    createdAt: '2026-04-09T10:00:00.000Z',
                },
            ],
            interviews: [
                {
                    id: 'exp-1',
                    role: 'SDE Intern',
                    moderationStatus: 'PUBLISHED',
                    createdAt: '2026-04-08T10:00:00.000Z',
                    opportunity: OPPORTUNITY,
                },
            ],
            updates: [
                {
                    id: 'upd-1',
                    updateStatus: 'SELECTED',
                    description: 'Cleared all rounds',
                    createdAt: '2026-04-07T10:00:00.000Z',
                    opportunity: OPPORTUNITY,
                },
            ],
        });
    });

    it('returns empty collections for a user with no contributions', async () => {
        prismaMock.communityPost.findMany.mockResolvedValue([]);
        prismaMock.interviewExperience.findMany.mockResolvedValue([]);
        prismaMock.applicationUpdate.findMany.mockResolvedValue([]);

        await expect(listMyContributions('user-with-none')).resolves.toEqual({
            posts: [],
            interviews: [],
            updates: [],
        });
    });

    it('filters strictly by the given authorId across all three queries', async () => {
        await listMyContributions('user-99');

        for (const mock of [
            prismaMock.communityPost.findMany,
            prismaMock.interviewExperience.findMany,
            prismaMock.applicationUpdate.findMany,
        ]) {
            expect(mock.mock.calls[0][0].where).toEqual({ authorId: 'user-99' });
        }
    });
});