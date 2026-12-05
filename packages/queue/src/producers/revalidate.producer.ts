import { enqueue, QUEUE_NAMES } from '../index';
import { logger } from '@fresherflow/utils';

export async function enqueueCacheRevalidation(paths: string[]): Promise<void> {
    if (!paths || paths.length === 0) return;
    
    try {
        await enqueue(QUEUE_NAMES.internal, 'cache-revalidate', { paths });
        logger.info('Enqueued cache revalidation job', { pathCount: paths.length });
    } catch (error) {
        logger.error('Failed to enqueue cache revalidation job', { error: error instanceof Error ? error.message : String(error) });
    }
}
