import prisma from '../../database/prisma';

// ========================================
// MY CONTRIBUTIONS (Contribute hub history)
// ========================================

const MY_OPPORTUNITY_SELECT = {
    id: true,
    slug: true,
    title: true,
} as const;

/**
 * Everything the signed-in user contributed through community surfaces:
 * hiring-update posts, interview experiences, and application updates.
 * Powers the "Your contributions" history next to GET /submissions/mine.
 */
export async function listMyContributions(userId: string) {
    const [posts, interviews, updates] = await Promise.all([
        prisma.communityPost.findMany({
            where: { authorId: userId },
            orderBy: { createdAt: 'desc' },
            take: 20,
            select: {
                id: true,
                title: true,
                category: true,
                status: true,
                createdAt: true,
            },
        }),
        prisma.interviewExperience.findMany({
            where: { authorId: userId },
            orderBy: { createdAt: 'desc' },
            take: 20,
            select: {
                id: true,
                role: true,
                status: true,
                createdAt: true,
                opportunity: { select: MY_OPPORTUNITY_SELECT },
            },
        }),
        prisma.applicationUpdate.findMany({
            where: { authorId: userId },
            orderBy: { createdAt: 'desc' },
            take: 20,
            select: {
                id: true,
                status: true,
                description: true,
                createdAt: true,
                opportunity: { select: MY_OPPORTUNITY_SELECT },
            },
        }),
    ]);

    return {
        posts: posts.map((p) => ({
            id: p.id,
            title: p.title,
            category: p.category,
            status: p.status,
            createdAt: p.createdAt.toISOString(),
        })),
        interviews: interviews.map((e) => ({
            id: e.id,
            role: e.role,
            moderationStatus: e.status,
            createdAt: e.createdAt.toISOString(),
            opportunity: e.opportunity,
        })),
        updates: updates.map((u) => ({
            id: u.id,
            updateStatus: u.status,
            description: u.description,
            createdAt: u.createdAt.toISOString(),
            opportunity: u.opportunity,
        })),
    };
}
