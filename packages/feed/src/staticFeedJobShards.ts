import path from 'path';
import { logger } from '@fresherflow/utils';
import { StorageService } from './storage.service';
import { FeedGeneratorService, type FeedOpportunityInput } from './feedGenerator.service';
import { StaticFeedPaths } from './staticFeedPaths';
import { hasScheduledStaticFeedRefresh } from './staticFeedSchedule';

type MappedOpportunity = Record<string, unknown>;

// 15. Generate & Save Individual Job Shards locally, and upload them
//
// The shards used to be uploaded ONLY for the explicit 'jobs'
// target, so a 'bootstrap' or 'all' rebuild wrote them to local
// disk and left the CDN copy stale forever: /jobs/[slug] kept
// resolving the pre-edit listing from jobs/<id>.json while the
// list pages showed the new one. They are uploaded on every
// rebuild that writes them.
export async function uploadJobShards(renderableMapped: MappedOpportunity[]): Promise<void> {
    StorageService.ensureDirectoryExists(StaticFeedPaths.JOBS_DIR);
    for (const opp of renderableMapped) {
        const jobBody = JSON.stringify(opp);
        const id = (opp as { id?: string }).id;
        if (id) {
            StorageService.writeLocalFile(path.join(StaticFeedPaths.JOBS_DIR, `${id}.json`), jobBody);
        }
    }

    // Collect what is on the bucket BEFORE writing, so garbage
    // collection compares against the real prior state.
    const previousShardKeys = await StorageService.listR2Keys('jobs/');
    const uploadedKeys: string[] = [];

    // Upload to R2 with small batches to stay within free tier
    // RAM/network limits: an unthrottled await loop over every job
    // hammers R2 and trips its rate limiter.
    const BATCH_SIZE = 5;
    for (let i = 0; i < renderableMapped.length; i += BATCH_SIZE) {
        const chunk = renderableMapped.slice(i, i + BATCH_SIZE);
        await Promise.all(
            chunk.map(opp => {
                const id = (opp as { id?: string }).id;
                if (!id) return Promise.resolve();
                const jobBody = JSON.stringify(opp);
                const key = `jobs/${id}.json`;
                return StorageService.uploadToR2(key, jobBody, 'application/json')
                    .then(() => {
                        uploadedKeys.push(key);
                    });
            })
        );
        await new Promise(resolve => setTimeout(resolve, 50));
    }

    // Garbage collect the shards of jobs that are no longer live.
    // A shard that outlives its job keeps serving a live detail
    // page for a listing that was archived or deleted: the object
    // is still on the CDN and the web resolves /jobs/[slug] from
    // it. The company shards have had this for a while; the job
    // shards did not.
    await collectStaleJobShards(previousShardKeys, uploadedKeys);
}

/**
 * Delete the per-job shards of jobs that are no longer in the feed.
 *
 * `renderableMapped` holds live rows and the 45-day expired-page grace set.
 * A swept, otherwise inactive, or older listing is missing from the uploaded
 * set and its shard is collected here. Without this the CDN keeps serving
 * `jobs/<id>.json` for a listing the web no longer considers renderable.
 *
 * Guards, in the same spirit as the company shard GC above:
 *   - a truncated bucket listing means the bucket could not be fully
 *     enumerated, and deleting from an incomplete picture would remove
 *     shards that are still live, so collection is skipped entirely;
 *   - an empty upload set means this run found no live job at all, which
 *     is far more likely to be a broken query than an empty catalogue, so
 *     nothing is deleted.
 */
async function collectStaleJobShards(
    previousShardKeys: { keys: string[]; truncated: boolean },
    uploadedKeys: string[],
): Promise<void> {
    if (previousShardKeys.truncated) {
        logger.warn('[StaticFeedService] Skipping job shard cleanup: the bucket listing was truncated');
        return;
    }
    if (uploadedKeys.length === 0) {
        logger.warn('[StaticFeedService] Skipping job shard cleanup: no live job shard was written');
        return;
    }

    const live = new Set(uploadedKeys);
    const stale = previousShardKeys.keys.filter(
        k => k.endsWith('.json') && !live.has(k)
    );
    let deleted = 0;
    for (const key of stale) {
        try {
            await StorageService.deleteFromR2(key);
            deleted++;
        } catch (e) {
            logger.warn(`[StaticFeedService] Failed to delete stale job shard ${key}`, e);
        }
    }
    if (deleted > 0) {
        logger.info(`[StaticFeedService] Removed ${deleted} stale job shard(s)`);
    }
}

/**
 * Upload an individual job JSON directly to R2 (atomic update on publish/edit - 1 small upload).
 *
 * The shard is only reachable at a NEW `?v=` URL, so the version has to move
 * with it. Writing the file alone left the edit invisible: the web app kept
 * requesting `jobs/<id>.json?v=<old version>`, which the edge served from
 * cache. When a debounced refresh is already scheduled, that refresh bumps
 * the version moments later, and two bumps in a row would only churn cache
 * keys, so the bump is skipped in that case.
 */
export async function uploadSingleJob(opportunity: FeedOpportunityInput): Promise<void> {
    try {
        const mapped = FeedGeneratorService.mapFeedOpportunities([opportunity])[0];
        if (!mapped) return;
        const jobBody = JSON.stringify(mapped);
        const id = opportunity.id;

        StorageService.ensureDirectoryExists(StaticFeedPaths.JOBS_DIR);
        if (id) {
            StorageService.writeLocalFile(path.join(StaticFeedPaths.JOBS_DIR, `${id}.json`), jobBody);
            await StorageService.uploadToR2(`jobs/${id}.json`, jobBody, 'application/json');
        }

        if (!hasScheduledStaticFeedRefresh()) {
            await StaticFeedPaths.bumpFeedVersion();
        }
    } catch (error) {
        logger.error('[StaticFeedService] Failed to upload single job JSON to R2', error);
    }
}
