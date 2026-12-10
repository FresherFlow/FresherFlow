import { Router, Request, Response, NextFunction } from 'express';
import prisma from '../../../infrastructure/database/prisma';
import { AppError } from '../../../middleware/errorHandler';
import { buildGuestOpportunitySelect, publicDetailLimiter } from './_helpers';

const router: Router = Router();

router.get('/:id/similar', publicDetailLimiter, async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { id } = req.params;

        const original = await prisma.opportunity.findUnique({
            where: { id: id as string },
            select: { id: true, title: true, company: true, category: true, recruitmentMethod: true, employmentTypes: true, tags: true }
        });

        if (!original) throw new AppError('Original opportunity not found', 404);

        // Simple similarity logic: same type and either same company or title keywords
        const similar = await prisma.opportunity.findMany({
            where: {
                status: 'PUBLISHED',
                deletedAt: null,
                id: { not: id as string },
                AND: [
                    { category: original.category, recruitmentMethod: original.recruitmentMethod },
                    {
                        OR: [
                            { company: { contains: original.company || '', mode: 'insensitive' } },
                            { title: { contains: (original.title || '').split(' ')[0], mode: 'insensitive' } },
                            { tags: { hasSome: original.tags || [] } }
                        ]
                    }
                ]
            },
            take: 4,
            orderBy: [
                { trendingScore: 'desc' },
                { postedAt: 'desc' }
            ],
            select: buildGuestOpportunitySelect()
        });

        return res.json({ opportunities: similar });
    } catch (e) {
        next(e);
    }
});

export default router;
