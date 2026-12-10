import prisma from '../../database/prisma';
import { AppError } from '../../../middleware/errorHandler';
import type { Prisma } from '@prisma/client';
import { COMMUNITY_POST_AUTHOR_SELECT, mapCommunityPostUser, resolveOpportunity } from './shared';

// ========================================
// PHASE 2: INTERVIEW EXPERIENCES
// ========================================

export async function listInterviewExperiences(
    opportunityId: string,
    options: { page?: number; limit?: number; userId?: string | null } = {}
) {
    // Mirror listRoomMembers clamping (page >= 1), integer-floored so a
    // fractional page cannot produce a fractional Prisma skip.
    const page = Math.max(Math.floor(options.page ?? 1), 1);
    const limit = Math.min(Math.max(options.limit ?? 20, 1), 50);
    const skip = (page - 1) * limit;

    // Callers may pass a slug or a /jobs/<slug> URL, not only a raw id.
    const opportunity = await resolveOpportunity(opportunityId);
    const where = { opportunityId: opportunity.id, status: 'ACTIVE' as const };
    const viewerId = options.userId ?? null;

    const [experiences, total] = await Promise.all([
        prisma.interviewExperience.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            skip,
            take: limit,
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
        }),
        prisma.interviewExperience.count({ where }),
    ]);

    return {
        experiences: experiences.map((exp) => ({
            ...exp,
            rounds: exp.rounds as unknown as Array<{ name: string; questions: string[]; notes?: string }>,
            author: mapCommunityPostUser(exp.author),
            votes: viewerId ? (('votes' in exp ? exp.votes : undefined) ?? []) : [],
            myVote: viewerId ? (('votes' in exp ? exp.votes : undefined)?.[0]?.value ?? null) : null,
        })),
        total,
        page,
        limit,
        hasMore: page * limit < total,
    };
}

export async function getInterviewExperienceSummary(opportunityId: string) {
    const opportunity = await resolveOpportunity(opportunityId);
    const where = { opportunityId: opportunity.id, status: 'ACTIVE' as const };

    const [total, byResult, byDifficulty] = await Promise.all([
        prisma.interviewExperience.count({ where }),
        prisma.interviewExperience.groupBy({
            by: ['result'],
            where,
            _count: { _all: true },
        }),
        prisma.interviewExperience.groupBy({
            by: ['difficulty'],
            where,
            _count: { _all: true },
        }),
    ]);

    const resultCounts: Record<string, number> = {};
    for (const group of byResult) {
        if (group.result) resultCounts[group.result] = group._count._all;
    }

    const difficultyCounts: Record<string, number> = {};
    for (const group of byDifficulty) {
        if (group.difficulty) difficultyCounts[group.difficulty] = group._count._all;
    }

    // Calculate average difficulty
    const diffOrder = ['EASY', 'MEDIUM', 'HARD', 'VERY_HARD'];
    let avgDifficulty: string | null = null;
    if (Object.keys(difficultyCounts).length > 0) {
        let totalWeight = 0;
        let totalCount = 0;
        for (const [diff, count] of Object.entries(difficultyCounts)) {
            const idx = diffOrder.indexOf(diff);
            if (idx >= 0) {
                totalWeight += idx * count;
                totalCount += count;
            }
        }
        if (totalCount > 0) {
            avgDifficulty = diffOrder[Math.round(totalWeight / totalCount)] ?? null;
        }
    }

    return {
        total,
        selected: resultCounts.SELECTED ?? 0,
        rejected: resultCounts.REJECTED ?? 0,
        waiting: resultCounts.WAITING ?? 0,
        avgDifficulty,
        byResult: resultCounts,
        byDifficulty: difficultyCounts,
    };
}

export async function createInterviewExperience(input: {
    authorId: string;
    opportunityId: string;
    role: string;
    batch?: number;
    rounds: Array<{ name: string; questions: string[]; notes?: string }>;
    difficulty?: 'EASY' | 'MEDIUM' | 'HARD' | 'VERY_HARD';
    result?: 'SELECTED' | 'REJECTED' | 'WAITING' | 'WITHDRAWN';
    interviewDate?: string;
    overallNotes?: string;
}) {
    // Accept a raw id, a slug, or a /jobs/<slug> URL; store the canonical id so
    // interview lists keyed by either form still find the experience.
    const opp = await resolveOpportunity(input.opportunityId);

    const interviewDate = input.interviewDate ? new Date(input.interviewDate) : null;

    const experience = await prisma.interviewExperience.create({
        data: {
            opportunityId: opp.id,
            authorId: input.authorId,
            role: input.role.trim(),
            batch: input.batch ?? null,
            rounds: input.rounds as unknown as Prisma.InputJsonValue,
            difficulty: input.difficulty ?? null,
            result: input.result ?? null,
            interviewDate: interviewDate && !Number.isNaN(interviewDate.getTime()) ? interviewDate : null,
            overallNotes: input.overallNotes?.trim() || null,
            status: 'ACTIVE',
        },
        include: {
            author: { select: COMMUNITY_POST_AUTHOR_SELECT },
        },
    });

    return {
        ...experience,
        rounds: experience.rounds as unknown as Array<{ name: string; questions: string[]; notes?: string }>,
        author: mapCommunityPostUser(experience.author),
        myVote: null,
    };
}

export async function voteInterviewExperience(input: {
    experienceId: string;
    userId: string;
    value: number;
}) {
    const experience = await prisma.interviewExperience.findUnique({
        where: { id: input.experienceId, status: 'ACTIVE' },
        select: { id: true },
    });
    if (!experience) throw new AppError('Interview experience not found', 404);

    const existing = await prisma.interviewExperienceVote.findUnique({
        where: { interviewExperienceId_userId: { interviewExperienceId: input.experienceId, userId: input.userId } },
        select: { id: true, value: true },
    });

    return prisma.$transaction(async (tx) => {
        if (existing) {
            if (existing.value === input.value) {
                await tx.interviewExperienceVote.delete({ where: { id: existing.id } });
            } else {
                await tx.interviewExperienceVote.update({
                    where: { id: existing.id },
                    data: { value: input.value },
                });
            }
        } else {
            await tx.interviewExperienceVote.create({
                data: { interviewExperienceId: input.experienceId, userId: input.userId, value: input.value },
            });
        }

        const grouped = await tx.interviewExperienceVote.groupBy({
            by: ['value'],
            where: { interviewExperienceId: input.experienceId },
            _count: { _all: true },
        });

        const upvotes = grouped.find((g) => g.value === 1)?._count._all ?? 0;
        const downvotes = grouped.find((g) => g.value === -1)?._count._all ?? 0;

        await tx.interviewExperience.update({
            where: { id: input.experienceId },
            data: { upvotes, downvotes },
        });

        return { upvotes, downvotes, myVote: existing ? (existing.value === input.value ? null : input.value) : input.value };
    });
}
