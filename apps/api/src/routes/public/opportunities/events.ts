import { Router, Request, Response, NextFunction } from 'express';
import prisma from '../../../infrastructure/database/prisma';
import {
    isLikelyBotTraffic, publicDetailLimiter, publicDetailBotLimiter,
    loadPublishedOpportunity
} from './_helpers';

const router: Router = Router();

function adaptiveDetailLimiter(req: Request, res: Response, next: NextFunction) {
    if (isLikelyBotTraffic(req)) return publicDetailBotLimiter(req, res, next);
    return publicDetailLimiter(req, res, next);
}

router.get('/:id/events', adaptiveDetailLimiter, async (req: Request, res: Response, next: NextFunction) => {
    try {
        const opportunity = await loadPublishedOpportunity(String(req.params.id || ''));

        const events = await prisma.opportunityEvent.findMany({
            where: { opportunityId: opportunity.id },
            orderBy: { eventDate: 'asc' }
        });

        res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
        res.setHeader('Vary', 'Cookie, Authorization');
        return res.json({ events });
    } catch (error) {
        next(error);
    }
});

export default router;
