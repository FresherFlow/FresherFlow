import fs from 'fs';

import { Response } from 'express';

import { logger } from '@fresherflow/utils';
import { StorageService } from '../infrastructure/services/platform/storage.service';

/**
 * Feed artifacts change on publish/expire, not on a clock, but these routes
 * regenerate from Postgres on every request. Without a shared cache window,
 * every visitor and every crawler becomes a full-table read. 60s matches the
 * db-mode revalidate default; stale-while-revalidate absorbs a burst without
 * making a request wait for the rebuild.
 */
export const FEED_ARTIFACT_CACHE_CONTROL = 'public, max-age=60, stale-while-revalidate=300';

/**
 * Serves a prebuilt artifact with the shared cache policy.
 * Returns false when the snapshot does not exist, so the caller can generate.
 * `headers` is passed to sendFile because express otherwise writes its own
 * `Cache-Control: public, max-age=0`, which defeats the point.
 */
export function sendFeedArtifactFile(res: Response, filePath: string): boolean {
    if (!fs.existsSync(filePath)) return false;
    // Set it twice on purpose: the pre-set is what a caller sees if sendFile
    // bails, and `headers` wins over the `max-age=0` express would otherwise
    // derive from its default maxAge option.
    res.setHeader('Cache-Control', FEED_ARTIFACT_CACHE_CONTROL);
    res.sendFile(filePath, {
        maxAge: 60_000,
        headers: { 'Cache-Control': FEED_ARTIFACT_CACHE_CONTROL },
    });
    return true;
}

/**
 * Read catalog artifacts that are maintained outside the opportunity tables.
 * R2 is the canonical copy in production; the checked-out public artifact is
 * a local-development fallback. Parsing before sending catches a broken object
 * instead of returning a successful response with an unusable payload.
 */
export async function sendStoredJsonArtifact(res: Response, key: string, filePath: string): Promise<boolean> {
    const content = await StorageService.fetchFromR2(key) ?? StorageService.readLocalFile(filePath);
    if (content === null) return false;

    try {
        JSON.parse(content);
    } catch (error) {
        logger.error(`Stored feed artifact is not valid JSON: ${key}`, error);
        return false;
    }

    res.setHeader('Cache-Control', FEED_ARTIFACT_CACHE_CONTROL);
    res.type('application/json').send(content);
    return true;
}
