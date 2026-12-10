import prisma from '../../infrastructure/database/prisma';
import { OpportunityStatus, Opportunity } from '@fresherflow/types';
import { handleOpportunityPublished } from '../../infrastructure/services/opportunity/publish.service';
import { calculateNewTrustScore, determineTrustLevel, logger } from '@fresherflow/utils';

/**
 * Use Case: Publish Opportunity (DRAFT → PUBLISHED).
 *
 * Publication rules (Phase 5):
 * - only DRAFT rows can be published (idempotent retries on PUBLISHED fail
 *   loudly rather than re-firing side effects)
 * - soft-deleted rows can never be published; restore first
 * - must carry title + company + at least one contact surface (applyLink,
 *   sourceLink, or drive details for venue-based drives)
 * - expired rows are revived: expiry columns clear on publish
 * - linkHealth BROKEN does not block publish but is left for the
 *   verification bot
 *
 * Atomicity: the DRAFT→PUBLISHED transition is a conditional claim
 * (updateMany ... where status=DRAFT and deletedAt is null) and the
 * contributor trust reward runs in the same prisma.$transaction, so a
 * concurrent publisher that loses the claim surfaces the same not-DRAFT
 * error with no reward and no dispatch, and a reward failure rolls the
 * claim back (row stays DRAFT, retryable).
 *
 * Dispatch: handleOpportunityPublished runs only after that transaction
 * commits. It is NOT safely re-runnable — the social-post upsert resets a
 * PUBLISHED post back to PENDING and re-enqueues it, the Telegram admin
 * notify has no dedupe, and the public broadcast only dedupes after SENT —
 * so an already-PUBLISHED row deliberately does not re-dispatch on retry.
 * If dispatch throws after commit (rare: its own effects are fire-and-
 * forget with per-effect .catch logging), the failure is logged here and
 * propagated; the row stays PUBLISHED with its reward committed, and
 * recovering the missed dispatch is a manual operation.
 */
export async function publishOpportunity(id: string, _adminId: string) {
    const opportunity = await prisma.opportunity.findUnique({
        where: { id },
        include: { driveDetails: true },
    });

    if (!opportunity) throw new Error('Opportunity not found');
    if (opportunity.deletedAt) throw new Error('Cannot publish a deleted opportunity — restore it first');

    // Admins should be able to publish any draft, not just their own
    // especially for user-shared links.
    if (opportunity.status !== OpportunityStatus.DRAFT) {
        throw new Error('Can only publish draft opportunities');
    }

    const hasLink = Boolean(opportunity.applyLink || opportunity.sourceLink);
    const hasVenue = Boolean(opportunity.driveDetails);
    if (!opportunity.title?.trim() || !opportunity.company?.trim()) {
        throw new Error('Cannot publish without title and company');
    }
    if (!hasLink && !hasVenue) {
        throw new Error('Cannot publish without an applyLink, sourceLink, or drive venue');
    }

    const now = new Date();

    const updated = await prisma.$transaction(async (tx) => {
        // Conditional claim: only one concurrent publisher can move the row
        // out of DRAFT, so count 0 means another publisher won (or the row
        // stopped being a live draft) between the pre-read above and here.
        const claim = await tx.opportunity.updateMany({
            where: { id, status: OpportunityStatus.DRAFT, deletedAt: null },
            data: {
                status: OpportunityStatus.PUBLISHED,
                postedAt: now, // Refresh date for feed
                publishedAt: now,
                expiredAt: null,
                expiresAt: null,
                lastVerified: now,
            },
        });
        if (claim.count === 0) {
            throw new Error('Can only publish draft opportunities');
        }

        const claimed = await tx.opportunity.findUnique({
            where: { id },
            include: {
                driveDetails: true,
                governmentJobDetails: true,
            },
        });
        if (!claimed) throw new Error('Opportunity not found');

        // Reward the contributor if it was a user share
        if (claimed.postedByUserId && claimed.postedByUserId !== 'SYSTEM_DEFAULT' && claimed.postedByUserId !== 'SYSTEM_ADMIN') {
            const user = await tx.user.findUnique({ where: { id: claimed.postedByUserId as string } });
            if (user) {
                const newScore = calculateNewTrustScore(user.trustScore ?? 0, 'VALID_SHARE');
                const newLevel = determineTrustLevel(newScore);

                await tx.user.update({
                    where: { id: user.id as string },
                    data: {
                        trustScore: newScore,
                        trustLevel: newLevel
                    }
                });
            }
        }

        return claimed;
    });

    // Dispatch side-effects (Decoupled from routes handlers) — after commit,
    // so dispatch failure can never leave a half-claimed row or a doubled
    // reward behind. Logged and propagated per the header note.
    try {
        await handleOpportunityPublished(updated as unknown as Opportunity, { isNew: true });
    } catch (error) {
        logger.error('[publish] Dispatch failed after publish transaction committed', {
            opportunityId: id,
            error: error instanceof Error ? error.message : String(error),
        });
        throw error;
    }

    return updated;
}
