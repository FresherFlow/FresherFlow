import { Router } from 'express';
import { createRateLimiter } from '../../../middleware/rateLimit';
import { handleBrowseWalkins } from '../../shared/walkins';

const router = Router();

const walkinsReadLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 60,
    message: 'Too many walk-in requests. Please slow down.',
    keyPrefix: 'mcp-walkins-read',
});

/** GET /api/internal/mcp/walkins — typed, ranked walk-in drives for MCP tools. */
router.get('/walkins', walkinsReadLimiter, handleBrowseWalkins);

export default router;
