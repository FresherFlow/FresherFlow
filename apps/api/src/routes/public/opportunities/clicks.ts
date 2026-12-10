import { Router, Request, Response, NextFunction } from 'express';
import { createRateLimiter } from '../../../middleware/rateLimit';
import { updateOpportunityEngagement } from '../../../application/opportunity/engagement';
import {
    loadPublishedOpportunity
} from './_helpers';

const router: Router = Router();

// Every Apply click costs an engagement write plus an analytics event, and the
// endpoint is unauthenticated, so it needs its own cap on top of the global one.
const clickLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 60,
    message: 'Too many click events. Please slow down.',
    keyPrefix: 'opportunity_click',
});

/**
 * POST /api/opportunities/:id/click
 * Track an outbound click (e.g. "Apply" button) for an opportunity.
 */
router.post('/:id/click', clickLimiter, async (req: Request, res: Response, next: NextFunction) => {
    try {
        const opportunity = await loadPublishedOpportunity(String(req.params.id || ''));

        // Prefer the explicit body source sent by web/mobile clients, then the
        // platform header, then a neutral fallback.
        const body = (req.body || {}) as { source?: unknown; sessionId?: unknown };
        const source = String(body.source || req.headers['x-platform'] || 'unknown').slice(0, 100);
        const sessionId = String(body.sessionId || '').slice(0, 100) || undefined;

        // Update Engagement Counters (Item 160 in plan)
        await updateOpportunityEngagement(opportunity.id, 'click');

        // Use Buffered Event Service
        const { eventService } = await import('../../../infrastructure/services/platform/event.service');
        await eventService.track({
            type: 'CLICK_APPLY',
            opportunityId: opportunity.id,
            userId: req.userId || undefined,
            sessionId,
            source
        });

        return res.json({ success: true });
    } catch (error) {
        next(error);
    }
});

export default router;
