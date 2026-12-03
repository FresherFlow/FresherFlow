import { Worker, type Job, type ConnectionOptions } from 'bullmq';
import { prisma, redis } from '@fresherflow/database';
import { MetadataService, StaticFeedService } from '@fresherflow/feed';
import { logger } from '@fresherflow/utils';
import { QUEUE_NAMES, type FeedRefreshJobData, type ListingJsonJobData } from '@fresherflow/queue';

/**
 * One rebuild at a time, across every worker instance.
 *
 * The queue runs with concurrency 1, but a second worker process or a deploy
 * overlap could still start a rebuild while another is uploading. Two rebuilds
 * racing over the same keys produce a torn feed (new bootstrap, old index), so
 * the Redis lock is the real serialisation; a job that cannot take it is
 * dropped rather than retried, because the rebuild that holds it is already
 * writing the newer snapshot.
 */
const LOCK_KEY = 'lock:feed-refresh';
const LOCK_TTL_MS = 10 * 60 * 1000;

async function acquireLock(): Promise<boolean> {
    const result = await redis.set(LOCK_KEY, '1', 'PX', LOCK_TTL_MS, 'NX');
    return result === 'OK';
}

export function startFeedWorker(connection: ConnectionOptions): Worker {
    const worker = new Worker(
        QUEUE_NAMES.feed,
        async (job: Job<FeedRefreshJobData | ListingJsonJobData>) => {
            if (job.name === 'listing') {
                const { id, appendMetadata } = job.data as ListingJsonJobData;
                const listing = await prisma.opportunity.findUnique({ where: { id } });
                if (!listing) {
                    logger.warn('[feed] Listing JSON job for missing row', { jobId: job.id, id });
                    return;
                }

                await StaticFeedService.uploadSingleJob(listing as unknown as Record<string, unknown>);
                if (appendMetadata) {
                    await MetadataService.appendOpportunityMetadata(listing as never);
                }
                return;
            }

            const target = (job.data as FeedRefreshJobData)?.target || 'bootstrap';
            const reason = (job.data as FeedRefreshJobData)?.reason || 'worker';

            if (!(await acquireLock())) {
                logger.info('[feed] Rebuild already running; dropping duplicate job', {
                    jobId: job.id,
                    reason,
                    target,
                });
                return;
            }

            try {
                logger.info('[feed] Rebuilding static feeds in worker', { jobId: job.id, reason, target });
                // `StaticFeedService.refresh` uploads the snapshot and then tells
                // the web app it moved; announcing from here would race the upload.
                await StaticFeedService.refresh(target);
            } finally {
                await redis.del(LOCK_KEY);
            }
        },
        { connection, concurrency: 1 },
    );

    worker.on('completed', (job) =>
        logger.info(`[feed] job ${job.id} completed`, { jobId: job.id }),
    );
    worker.on('failed', (job, err) =>
        logger.error(`[feed] job ${job?.id} failed`, { jobId: job?.id, error: err.message }),
    );
    worker.on('error', (err) =>
        logger.error('[feed] worker error', { error: err.message }),
    );

    return worker;
}
