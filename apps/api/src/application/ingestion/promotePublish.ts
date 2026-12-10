/**
 * The promote write path: publish one gated candidate.
 *
 * Extracted verbatim from promote.ts. publishCandidate and
 * ListingHeldError are used by the cycle module; they are not
 * re-exported by the promote facade. Nothing here may import from
 * promote.ts.
 */

import prisma from '../../infrastructure/database/prisma';
import { opportunitySchema } from '../../utils/validation';
import { createListing, ListingWriteError } from '../opportunity/listingWrite';
import type { ExtendedAdminOpportunityData } from '../opportunity/listingPayload';
import { asTrimmedString } from './promoteShared';
import type { PromoteHoldReason } from './promoteShared';

/**
 * Has this listing already been published?
 *
 * Mirrors the duplicate lookup in `listingWrite.ts`: the apply link and the
 * source link are cross-matched in both directions.
 */
async function findExistingListing(applyLink: string, sourceLink: string | null) {
    const filters: Record<string, unknown>[] = [];
    if (applyLink) {
        filters.push({ applyLink });
        filters.push({ sourceLink: applyLink });
    }
    if (sourceLink) {
        filters.push({ sourceLink });
        filters.push({ applyLink: sourceLink });
    }
    if (filters.length === 0) return null;

    return prisma.opportunity.findFirst({
        where: { deletedAt: null, OR: filters },
        select: { id: true, slug: true, status: true },
    });
}

/** Internal signal: a candidate is ready but a human already staged a draft. */
export class ListingHeldError extends Error {
    readonly reason: PromoteHoldReason;

    constructor(reason: PromoteHoldReason, message: string) {
        super(message);
        this.name = 'ListingHeldError';
        this.reason = reason;
    }
}

/**
 * Publish one candidate.
 *
 * Returns `'published' | 'already-published'`. A row that a human already
 * staged as a DRAFT is never published automatically — the human's decision
 * to review it outranks this pipeline.
 */
export async function publishCandidate(
    payload: Record<string, unknown>,
    applyLink: string,
): Promise<'published' | 'already-published'> {
    let parsed: ExtendedAdminOpportunityData;
    try {
        parsed = opportunitySchema.parse(payload) as unknown as ExtendedAdminOpportunityData;
    } catch (error) {
        throw new ListingHeldError(
            'incomplete-listing',
            `payload rejected by the listing contract: ${error instanceof Error ? error.message : String(error)}`,
        );
    }

    const sourceLink = asTrimmedString(parsed.sourceLink);

    const existing = await findExistingListing(applyLink, sourceLink);
    if (existing) {
        if (existing.status === 'PUBLISHED') return 'already-published';
        throw new ListingHeldError(
            'existing-draft',
            `a draft for this URL already exists (id ${existing.id}) and is awaiting human review`,
        );
    }

    try {
        await createListing(parsed, { status: 'PUBLISHED', onDuplicate: 'reject' });
    } catch (error) {
        if (error instanceof ListingWriteError && error.code === 'CONFLICT') {
            // Another writer published the same URL between the lookup and
            // the write. The end state is the one we wanted.
            return 'already-published';
        }
        if (error instanceof ListingWriteError && error.code === 'VALIDATION_FAILED') {
            // A content rule rejected the row. That is a hold for a human, not a
            // pipeline failure — the same treatment as a payload the contract
            // could not parse.
            throw new ListingHeldError('incomplete-listing', error.message);
        }
        throw error;
    }
    return 'published';
}
