import { Router } from 'express';
import { createRateLimiter } from '../../middleware/rateLimit';
import { handleBrowseWalkins } from '../shared/walkins';

const router = Router();

// Public reads are scriptable, so they get their own cap on top of the global limiter.
// Reduced from 60 to 40 to conserve CPU resources and prevent throttling.
const publicWalkinsLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 40,
    message: 'Too many walk-in requests. Please slow down.',
    keyPrefix: 'public-walkins-read',
});

/** GET /api/public/walkins — anonymous, rate-limited walk-in discovery. */
router.get('/walkins', publicWalkinsLimiter, handleBrowseWalkins);

export default router;
