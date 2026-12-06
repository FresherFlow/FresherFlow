import { enqueue, SocialJobData, QUEUE_NAMES } from '../index';
import { logger } from '@fresherflow/utils';

export async function enqueueSocialPost(data: SocialJobData, delayMs = 0) {
    try {
        await enqueue(QUEUE_NAMES.broadcast, 'process-social-post', data, {
            attempts: 3,
            backoff: {
                type: 'exponential',
                delay: 5000, // 5s, 10s, 20s...
            },
            ...(delayMs > 0 ? { delay: delayMs } : {}),
            removeOnComplete: true,
            removeOnFail: false,
        });
    } catch (error) {
        logger.error('[queue:social] Failed to enqueue social post', {
            socialPostId: data.socialPostId,
            error: error instanceof Error ? error.message : String(error),
        });
        throw error;
    }
}
