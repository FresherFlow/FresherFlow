import { getR2CdnBaseUrl, logger } from '@fresherflow/utils';
import { getQueue, QUEUE_NAMES, type OgRenderJobData } from '@fresherflow/queue';

/**
 * OG cards are rendered in the worker, not here.
 *
 * Rendering is CPU-bound (satori SVG -> resvg raster, plus a logo fetch), so
 * doing it inline in the publish request competed with live traffic and had no
 * retry: a restart mid-render lost the card silently. The API only enqueues an
 * id — the worker reads the row itself, so a job can never render a payload that
 * was already stale when it was queued.
 */

function cdnBase(): string {
    return getR2CdnBaseUrl();
}

export type OgOpportunity = {
    id: string;
    title: string;
    company: string;
    locations?: string[];
    companyLogoUrl?: string | null;
    category?: string | null;
    employmentTypes?: string[] | null;
    recruitmentMethod?: string | null;
    sector?: string | null;
    allowedPassoutYears?: number[] | null;
    updatedAt?: Date | string | null;
};

/**
 * A card is immutable, so its URL has to change when the record does. The
 * version is the record's `updatedAt` in epoch milliseconds; the image cannot
 * drift because it is a data edit, not the clock.
 */
export function ogVersionSuffix(updatedAt?: Date | string | null): string {
    if (!updatedAt) return '';
    const stamp = new Date(updatedAt).getTime();
    return Number.isFinite(stamp) ? `-${stamp}` : '';
}

export function getStaticOgImageUrl(opportunityId: string, updatedAt?: Date | string | null): string {
    return `${cdnBase()}/og/${opportunityId}${ogVersionSuffix(updatedAt)}.png`;
}

export function getCompanyOgImageUrl(companySlug: string, updatedAt?: Date | string | null): string {
    return `${cdnBase()}/og/companies/${companySlug}${ogVersionSuffix(updatedAt)}.png`;
}

async function enqueueOgRender(data: OgRenderJobData): Promise<void> {
    await getQueue(QUEUE_NAMES.media).add('og-render', data);
}

/**
 * Regenerate every card a listing owns. Called on publish and on every edit of
 * a live listing, because the image is versioned by `updatedAt` and a stable key
 * would keep serving the old picture from cache forever.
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

/** Compatibility shims for callers that used the old inline generator. */
export async function generateAndUploadOgImage(opportunity: Pick<OgOpportunity, 'id'>): Promise<string | null> {
    await enqueueOgRender({ kind: 'job', id: opportunity.id });
    return null;
}

export async function generateAndUploadCompanyOgImage(input: { company: string }): Promise<string | null> {
    await enqueueOgRender({ kind: 'company', id: input.company });
    return null;
}

export async function generateAndUploadHubOgImage(
    type: 'company' | 'location' | 'skill' | 'batch' | 'role',
    label: string
): Promise<string | null> {
    if (type === 'company') await enqueueOgRender({ kind: 'company', id: label });
    return null;
}
