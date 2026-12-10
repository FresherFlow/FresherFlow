import { Router, Request, Response } from 'express';
import { optionalAuth } from '../../middleware/auth';
import { asyncHandler } from './_helpers';
import { communityReadLimiter, getUserActivity } from '../../infrastructure/services/community/community.service';

const router = Router();

router.get(
    '/:username/activity',
    communityReadLimiter,
    optionalAuth,
    asyncHandler(async (req: Request, res: Response) => {
        const limit = Number(req.query.limit);
        const result = await getUserActivity(String(req.params.username), {
            limit: Number.isFinite(limit) && limit > 0 ? limit : undefined,
        });
        res.setHeader('Cache-Control', 'public, max-age=60');
        return res.json(result);
    })
);

export default router;
