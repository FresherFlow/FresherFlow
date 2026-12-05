import { logger } from '@fresherflow/utils';
import { getQueue, QUEUE_NAMES, type OgRenderJobData } from '@fresherflow/queue';

/**
 * OG cards are rendered in the worker, not here.
 *
 * Rendering is CPU-bound (satori SVG -> resvg raster, plus a logo fetch), so
 * doing it inline in the publish request competed with live traffic and had no
 * retry: a restart mid-render lost the card silently. The API only enqueues an
 * id — the worker reads the row itself, so a job can never render a payload that
 * was already stale when it was queued.
 *
 * The R2 key is owned by `ogCardKey` in `@fresherflow/og`, shared by the worker
 * (writer) and the web app (reader). It is stable and overwritten on edit, so
 * there is no version to keep in sync between the two deployments.
 */

/**
 * Only what the decision needs: whether this listing gets a card at all, and
 * which company's card to refresh. The worker reads the rest of the row itself,
 * so passing the render payload through the queue would only invite drift.
 */
export type OgOpportunity = {
    id: string;
    company: string;
    category?: string | null;
};

async function enqueueOgRender(data: OgRenderJobData): Promise<void> {
    await getQueue(QUEUE_NAMES.media).add('og-render', data);
}

/**
 * Regenerate every card a listing owns. Called on publish and on every edit of
 * a live listing, because the key is stable and the cached copy is short-lived:
 * the re-render is what makes the new title visible.
 */
export async function refreshOpportunityOgImages(opportunity: OgOpportunity): Promise<void> {
    if (opportunity.category && opportunity.category !== 'EMPLOYMENT') return;

    const results = await Promise.allSettled([
        enqueueOgRender({ kind: 'job', id: opportunity.id }),
        enqueueOgRender({ kind: 'company', id: opportunity.company }),
    ]);

    for (const result of results) {
        if (result.status === 'rejected') {
            logger.error('[OgImage] Failed to enqueue OG render', {
                opportunityId: opportunity.id,
                error: result.reason instanceof Error ? result.reason.message : String(result.reason),
            });
        }
    }
}