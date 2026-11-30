import { Router, Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import prisma from '../../infrastructure/database/prisma';
import { requireInternalApiKey } from '../../middleware/auth';
import { invalidatePublicOpportunityCache } from '../../infrastructure/services/opportunity/publicOpportunityCache.service';
import { refreshFeedsAndAnnounce } from '../../infrastructure/services/opportunity/feedRefresh';
import { adminCache } from '../../infrastructure/cache/adminCache';
import { logger } from '@fresherflow/utils';

const router = Router();

const pipelineLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests' },
});

// ---------------------------------------------------------------------------
// Validation schemas
// ---------------------------------------------------------------------------

/**
 * Body schema for POST /api/pipeline/expire-jobs
 *
 * Accepts either:
 *   - A list of specific job IDs/slugs to expire immediately, OR
 *   - A `sweepExpired` flag to auto-expire all jobs whose `expiresAt` is in the past
 *     and are currently PUBLISHED.
 */
const expireJobsSchema = z.object({
    /**
     * Optional list of opportunity IDs (UUID) or slugs to expire directly.
     * When provided, only these specific jobs are expired regardless of their `expiresAt`.
     */
    ids: z.array(z.string().min(1)).max(500).optional(),

    /**
     * When true, the API will scan for all PUBLISHED jobs whose `expiresAt`
     * is set and is now in the past, and expire them all in one batch.
     * Defaults to false.
     */
    sweepExpired: z.boolean().optional().default(false),

    /**
     * Optional reason stored with the expiry for audit trail.
     * Defaults to 'Expired by automated pipeline'.
     */
    reason: z.string().max(256).optional(),
});

// ---------------------------------------------------------------------------
// POST /api/pipeline/expire-jobs
// ---------------------------------------------------------------------------

/**
 * Expires one or more job opportunities.
 *
 * Authentication: x-api-key header matching INTERNAL_API_SECRET env var.
 *
 * Modes:
 *   1. Targeted — provide `ids[]` of specific jobs to expire.
 *   2. Sweep    — set `sweepExpired: true` to auto-expire all stale PUBLISHED jobs.
 *   3. Combined — both can be used together in a single call.
 *
 * The endpoint is idempotent: already-expired jobs are skipped and reported separately.
 *
 * @example
 * POST /api/pipeline/expire-jobs
 * x-api-key: <INTERNAL_API_SECRET>
 * { "sweepExpired": true }
 *
 * @example
 * POST /api/pipeline/expire-jobs
 * x-api-key: <INTERNAL_API_SECRET>
 * { "ids": ["job-uuid-1", "some-job-slug"] }
 */
router.post(
    '/expire-jobs',
    pipelineLimiter,
    requireInternalApiKey,
    async (req: Request, res: Response, next: NextFunction) => {
        try {
            const parsed = expireJobsSchema.safeParse(req.body);
            if (!parsed.success) {
                return res.status(400).json({
                    success: false,
                    error: 'Invalid request body',
                    details: parsed.error.flatten().fieldErrors,
                });
            }

            const { ids, sweepExpired, reason } = parsed.data;
            const expiredReason = reason || 'Expired by automated pipeline';
            const now = new Date();

            const expiredIds: string[] = [];
            const skippedIds: string[] = [];
            const notFoundIds: string[] = [];
            // Group by detail namespace: government rows canonicalise to
            // /govt/<slug>, everything else to /jobs/<slug>. Batching avoids
            // one Redis SCAN per row while keeping each path type-correct.
            const cacheIdsToInvalidate = new Map<'GOVERNMENT' | 'DEFAULT', string[]>();

            // ---------------------------------------------------------------
            // 1. Targeted expiry — specific IDs/slugs
            // ---------------------------------------------------------------
            if (ids && ids.length > 0) {
                const found = await prisma.opportunity.findMany({
                    where: {
                        OR: ids.map((idOrSlug) => [{ id: idOrSlug }, { slug: idOrSlug }]).flat(),
                    },
                    select: { id: true, slug: true, expiredAt: true, status: true, category: true, sector: true, recruitmentMethod: true },
                });

                const foundIdSet = new Set(found.map((o) => o.id));
                const foundSlugSet = new Set(found.map((o) => o.slug).filter(Boolean));

                // Report anything not found
                for (const idOrSlug of ids) {
                    if (!foundIdSet.has(idOrSlug) && !foundSlugSet.has(idOrSlug)) {
                        notFoundIds.push(idOrSlug);
                    }
                }

                for (const opp of found) {
                    if (opp.expiredAt || opp.status === 'ARCHIVED') {
                        // Already expired — skip to keep idempotency
                        skippedIds.push(opp.id);
                        continue;
                    }

                    await prisma.opportunity.update({
                        where: { id: opp.id },
                        data: {
                            status: 'ARCHIVED',
                            expiredAt: now,
                        },
                    });

                    expiredIds.push(opp.id);

                    adminCache.invalidate(opp.id);
                    if (opp.slug) adminCache.invalidate(opp.slug);

                    const cacheKey = opp.sector === 'GOVERNMENT' ? 'GOVERNMENT' : 'DEFAULT';
                    const idsForType = cacheIdsToInvalidate.get(cacheKey) ?? [];
                    idsForType.push(opp.id);
                    if (opp.slug) idsForType.push(opp.slug);
                    cacheIdsToInvalidate.set(cacheKey, idsForType);
                }
            }

            // ---------------------------------------------------------------
            // 2. Sweep mode — auto-expire all stale PUBLISHED jobs
            // ---------------------------------------------------------------
            if (sweepExpired) {
                const staleJobs = await prisma.opportunity.findMany({
                    where: {
                        status: 'PUBLISHED',
                        expiresAt: { lt: now },
                        expiredAt: null,
                        deletedAt: null,
                    },
                    select: { id: true, slug: true, category: true, sector: true, recruitmentMethod: true },
                });

                logger.info(`[pipeline/expire-jobs] Sweep found ${staleJobs.length} stale jobs to expire.`);

                for (const opp of staleJobs) {
                    await prisma.opportunity.update({
                        where: { id: opp.id },
                        data: {
                            status: 'ARCHIVED',
                            expiredAt: now,
                        },
                    });

                    expiredIds.push(opp.id);

                    adminCache.invalidate(opp.id);
                    if (opp.slug) adminCache.invalidate(opp.slug);

                    const cacheKey = opp.sector === 'GOVERNMENT' ? 'GOVERNMENT' : 'DEFAULT';
                    const idsForType = cacheIdsToInvalidate.get(cacheKey) ?? [];
                    idsForType.push(opp.id);
                    if (opp.slug) idsForType.push(opp.slug);
                    cacheIdsToInvalidate.set(cacheKey, idsForType);
                }
            }

            logger.info(`[pipeline/expire-jobs] Done. expired=${expiredIds.length} skipped=${skippedIds.length} notFound=${notFoundIds.length} reason="${expiredReason}"`);

            // One invalidation per detail namespace, one feed purge for the
            // whole batch. A single batch call without `type` used to send
            // /jobs/<slug> for government rows and revalidate only one path.
            let purgeFeed = true;
            for (const [cacheKey, idsOrSlugs] of cacheIdsToInvalidate) {
                void invalidatePublicOpportunityCache({
                    idsOrSlugs,
                    purgeFeed,
                    type: cacheKey === 'GOVERNMENT' ? 'GOVERNMENT' : undefined,
                });
                purgeFeed = false;
            }

            // A sweeper run is a removal from the live set, so the R2 feeds have
            // to be rebuilt and the web told — exactly like an admin archive.
            // Without this, jobs the sweeper expired by the hundred stayed on
            // /jobs and in their per-job shards until an operator pressed
            // "Regenerate all".
            if (expiredIds.length > 0) {
                void refreshFeedsAndAnnounce('pipeline-expire');
            }

            return res.json({
                success: true,
                expired: expiredIds.length,
                skipped: skippedIds.length,
                notFound: notFoundIds.length,
                expiredIds,
                skippedIds,
                notFoundIds,
            });
        } catch (error) {
            next(error);
        }
    },
);

// ---------------------------------------------------------------------------
// GET /api/pipeline/sweep-feed
// ---------------------------------------------------------------------------

/**
 * Returns active, non-expired, non-deleted published opportunities
 * with their sourceLink and applyLink for sweeper pipeline consumption.
 */
router.get(
    '/sweep-feed',
    pipelineLimiter,
    requireInternalApiKey,
    async (req: Request, res: Response, next: NextFunction) => {
        try {
            const now = new Date();
            const opportunities = await prisma.opportunity.findMany({
                where: {
                    status: 'PUBLISHED',
                    deletedAt: null,
                    expiredAt: null,
                    OR: [
                        { expiresAt: null },
                        { expiresAt: { gt: now } },
                    ],
                },
                select: {
                    id: true,
                    slug: true,
                    title: true,
                    company: true,
                    sourceLink: true,
                    applyLink: true,
                    publishedAt: true,
                },
                orderBy: {
                    publishedAt: 'desc',
                },
            });

            return res.json({
                opportunities,
            });
        } catch (error) {
            next(error);
        }
    },
);

export default router;
