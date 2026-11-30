import { Router, Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import prisma from '../../infrastructure/database/prisma';
import { logger } from '@fresherflow/utils';
import { createRateLimiter } from '../../middleware/rateLimit';

const router = Router();

// Served from a file when present; the fallback runs one count. Both are
// memoised for a minute so a burst cannot turn into a burst of synchronous
// file reads or COUNT queries. Concurrent cold requests share one load.
const publicStatsLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 60,
    message: 'Too many requests. Please slow down.',
    keyPrefix: 'public-stats',
});

const STATS_TTL_MS = 60 * 1000;

interface PublicStats {
    body: unknown;
}

let cachedStats: PublicStats | null = null;
let cachedAt = 0;
let pendingStats: Promise<PublicStats> | null = null;

async function loadPublicStats(): Promise<PublicStats> {
    const statsPath = path.join(process.cwd(), 'public', 'stats.json');
    if (fs.existsSync(statsPath)) {
        return { body: JSON.parse(fs.readFileSync(statsPath, 'utf8')) };
    }

    const userCount = await prisma.user.count();
    return {
        body: {
            stats: {
                totalDownloads: userCount,
                totalUsers: userCount,
                displayCount: userCount >= 1000 ? `${(userCount / 1000).toFixed(1)}k+` : `${userCount}`,
            },
        },
    };
}

function getPublicStats(): Promise<PublicStats> {
    const now = Date.now();
    if (cachedStats && now - cachedAt < STATS_TTL_MS) return Promise.resolve(cachedStats);
    if (pendingStats) return pendingStats;

    pendingStats = loadPublicStats()
        .then((value) => {
            cachedStats = value;
            cachedAt = Date.now();
            return value;
        })
        .finally(() => {
            pendingStats = null;
        });
    return pendingStats;
}

/**
 * GET /api/public/stats
 * Returns global community statistics (anonymized)
 */
router.get('/', publicStatsLimiter, async (_req: Request, res: Response, next: NextFunction) => {
    try {
        res.setHeader('Cache-Control', 'public, max-age=3600');
        const { body } = await getPublicStats();
        return res.json(body);
    } catch (error) {
        logger.error('Failed to fetch public stats', error);
        next(error);
    }
});

export default router;
