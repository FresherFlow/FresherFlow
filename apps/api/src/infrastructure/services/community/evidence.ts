import { AppError } from '../../../middleware/errorHandler';

const MAX_EVIDENCE_URL_LENGTH = 2000;

/** Validate an evidence URL: https only, real hostname, length-capped. Stored, never fetched. */
export function validateEvidenceUrl(raw: string): string {
    const trimmed = raw.trim();
    if (!trimmed) throw new AppError('Evidence URL is required', 400);
    if (trimmed.length > MAX_EVIDENCE_URL_LENGTH) throw new AppError('Evidence URL too long', 400);
    let url: URL;
    try {
        url = new URL(trimmed);
    } catch {
        throw new AppError('Evidence URL must be a valid URL', 400);
    }
    if (url.protocol !== 'https:') throw new AppError('Evidence URL must use https', 400);
    if (!url.hostname || !url.hostname.includes('.')) throw new AppError('Evidence URL has an invalid host', 400);
    return url.toString();
}
