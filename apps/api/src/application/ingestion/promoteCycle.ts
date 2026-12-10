/**
 * The promote step — the missing link between "a job was discovered" and
 * "a job is live on the board".
 *
 * WHY THIS EXISTS: discovery produces hundreds of rows a day and the feed
 * serves whatever is marked PUBLISHED. Until now the only thing that could
 * turn a discovered job into a live listing was a human clicking a button in
 * the admin UI, so the board ran dry and the two headline sections
 * ("Walk-in Drives", "Government") had nothing to show.
 *
 * WHY IT IS NOT JUST "publish everything": the legacy backlog is mostly
 * misclassified, fabricated rows. 210 of the 215 DRAFT rows are `WALKIN`
 * rows whose venue, reporting time, document checklist and dates were
 * synthesised by `parseWalkInDetails` — every one of them claims
 * "Hyderabad, 10:00 AM - 1:00 PM, reporting time 9:30 AM" for what is
 * really an ordinary Internshala or LinkedIn posting. Publishing that
 * backlog without a gate would put ~210 fabricated drives on a public job
 * board. So every row has to pass a gate first.
 *
 * THE GATES (in order):
 *
 *   1. FRESHNESS   — the row must have been seen recently. A job posting
 *                    from six weeks ago is not what "discovered today" means,
 *                    and filling the board with archaeology is the same
 *                    failure as an empty board.
 *   2. TRUST       — the apply link must be on a first-party ATS host
 *                    (`isTrustedListingUrl`, shared with the queue's
 *                    ingestion processor). An ATS posting is a factual copy
 *                    of the employer's own page, so publishing it is not a
 *                    judgement call. Everything else needs a human.
 *   3. DRIVE       — a row that looks like a walk-in drive must carry real
 *                    drive facts: a date, a venue that is not a bare city,
 *                    and a way to be contacted. A row whose drive fields were
 *                    synthesised stays DRAFT for human review.
 *
 * A row that fails any gate is LEFT ALONE. The promote step never rejects,
 * never expires and never rewrites a legacy row: the gate's job is to decide
 * what goes live, and everything else keeps waiting for a human.
 *
 * Idempotency: the write path dedupes on `applyLink`, and a row whose
 * listing is already live is skipped. Running this twice publishes once.
 */

// The promote cycle itself lives in this module: it reads candidates
// (./promoteCandidates), maps them to the listing contract
// (./promotePayload), applies the gates (./promoteGate) and publishes
// what passes (./promotePublish). promote.ts is a re-export facade
// over these modules and nothing here may import from it.

import { hasDb } from '@fresherflow/pipeline/db/pool';
import { getListingHostname, isTrustedListingUrl, logger } from '@fresherflow/utils';
import { fetchDiscoveredJobCandidates, fetchProcessedJobCandidates } from './promoteCandidates';
import { checkDriveGate, isFresh, resolveMaxAgeDays } from './promoteGate';
import { discoveredJobToPayload, processedJobToPayload } from './promotePayload';
import { ListingHeldError, publishCandidate } from './promotePublish';
import { asHttpUrl, asStringArray, asTrimmedString, readDriveFacts } from './promoteShared';
import type { DriveFacts, PromoteOptions, PromoteReport, PromoteSource } from './promoteShared';

interface PromoteCandidate {
    source: PromoteSource;
    id: string;
    payload: Record<string, unknown>;
    applyLink: string | null;
    isWalkIn: boolean;
    drive: DriveFacts;
    city: string | null;
    updatedAt: Date | null;
    createdAt: Date | null;
}

/**
 * Run one pass of the promote step.
 *
 * Reads candidates from the legacy ingestion database, applies the gates, and
 * publishes what passes. Safe to run repeatedly: the write path dedupes on
 * `applyLink`.
 */
export async function runPromote(options: PromoteOptions = {}): Promise<PromoteReport> {
    const startedAt = Date.now();
    const limit = Math.min(Math.max(options.limit ?? 200, 1), 2000);
    const maxAgeDays = resolveMaxAgeDays(options.maxAgeDays);
    const dryRun = options.dryRun === true;

    const report: PromoteReport = {
        scanned: 0,
        published: 0,
        alreadyPublished: 0,
        held: 0,
        failed: 0,
        skipped: 0,
        holds: [],
        durationMs: 0,
    };

    if (!hasDb) {
        logger.warn('[promote] No ingestion database configured (INGESTION_DATABASE_URL). Nothing to promote.');
        report.durationMs = Date.now() - startedAt;
        return report;
    }

    const processedRows = await fetchProcessedJobCandidates(limit);
    const discoveredRows = await fetchDiscoveredJobCandidates(limit);

    const candidates: PromoteCandidate[] = [];

    for (const row of processedRows) {
        const payload = processedJobToPayload(row);
        const drive = readDriveFacts(row.walk_in_details);
        const locations = Array.isArray(row.locations) ? row.locations : [];
        candidates.push({
            source: 'processed_jobs',
            id: row.id,
            payload: payload as unknown as Record<string, unknown>,
            applyLink: asTrimmedString(payload.applyLink),
            isWalkIn: (row.type || '').toUpperCase() === 'WALKIN',
            drive,
            city: locations[0] ?? null,
            updatedAt: row.updated_at,
            createdAt: row.created_at,
        });
    }

    for (const row of discoveredRows) {
        const payload = discoveredJobToPayload(row);
        const isWalkIn = Boolean(row.venue_address || row.walkin_date);
        const drive = readDriveFacts(null, {
            dateRange: asTrimmedString(row.walkin_date),
            timeRange: asTrimmedString(row.walkin_time),
            venueAddress: asTrimmedString(row.venue_address),
            reportingTime: asTrimmedString(row.reporting_time),
            contactPerson: asTrimmedString(row.contact_person),
            contactPhone: asTrimmedString(row.contact_phone),
            requiredDocuments: asStringArray(row.required_docs),
        });
        candidates.push({
            source: 'discovered_jobs',
            id: row.id,
            payload: payload as unknown as Record<string, unknown>,
            applyLink: asTrimmedString(payload.applyLink),
            isWalkIn,
            drive,
            city: asTrimmedString(row.location_city) ?? asTrimmedString(row.location),
            updatedAt: row.updated_at,
            createdAt: row.created_at,
        });
    }

    const seenApplyLinks = new Set<string>();

    for (const candidate of candidates) {
        report.scanned += 1;

        const applyLink = asHttpUrl(candidate.applyLink);
        if (!applyLink) {
            report.skipped += 1;
            report.holds.push({
                source: candidate.source,
                id: candidate.id,
                applyLink: null,
                hostname: null,
                reason: 'no-apply-link',
                detail: 'no usable http(s) apply link',
            });
            continue;
        }

        if (seenApplyLinks.has(applyLink)) {
            report.skipped += 1;
            continue;
        }
        seenApplyLinks.add(applyLink);

        const title = asTrimmedString(candidate.payload.title);
        const company = asTrimmedString(candidate.payload.company);
        if (!title || !company) {
            report.skipped += 1;
            report.holds.push({
                source: candidate.source,
                id: candidate.id,
                applyLink,
                hostname: getListingHostname(applyLink),
                reason: 'incomplete-listing',
                detail: 'missing title or company',
            });
            continue;
        }

        // Gate 1 — freshness.
        const stamp = candidate.updatedAt ?? candidate.createdAt;
        if (!isFresh(stamp, maxAgeDays)) {
            report.held += 1;
            report.holds.push({
                source: candidate.source,
                id: candidate.id,
                applyLink,
                hostname: getListingHostname(applyLink),
                reason: 'stale',
                detail: `last seen ${stamp ? new Date(stamp).toISOString() : 'unknown'} (window ${maxAgeDays}d)`,
            });
            continue;
        }

        // Gate 2 — trust.
        if (!isTrustedListingUrl(applyLink)) {
            report.held += 1;
            report.holds.push({
                source: candidate.source,
                id: candidate.id,
                applyLink,
                hostname: getListingHostname(applyLink),
                reason: 'untrusted-host',
                detail: 'apply link is not on a first-party ATS host',
            });
            continue;
        }

        // Gate 3 — drives need real drive facts.
        if (candidate.isWalkIn) {
            const driveReason = checkDriveGate(candidate.drive, candidate.city);
            if (driveReason) {
                report.held += 1;
                report.holds.push({
                    source: candidate.source,
                    id: candidate.id,
                    applyLink,
                    hostname: getListingHostname(applyLink),
                    reason: driveReason,
                    detail: `venue=${candidate.drive.venueAddress ?? 'none'} dates=${candidate.drive.dates.length}`,
                });
                continue;
            }
        }

        if (dryRun) {
            report.published += 1;
            continue;
        }

        try {
            const outcome = await publishCandidate(candidate.payload, applyLink);
            if (outcome === 'already-published') {
                report.alreadyPublished += 1;
            } else {
                report.published += 1;
            }
        } catch (error) {
            if (error instanceof ListingHeldError) {
                report.held += 1;
                report.holds.push({
                    source: candidate.source,
                    id: candidate.id,
                    applyLink,
                    hostname: getListingHostname(applyLink),
                    reason: error.reason,
                    detail: error.message,
                });
                continue;
            }
            report.failed += 1;
            logger.error('[promote] Failed to publish candidate', {
                source: candidate.source,
                id: candidate.id,
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }

    report.durationMs = Date.now() - startedAt;
    logger.info('[promote] Promote cycle complete', {
        scanned: report.scanned,
        published: report.published,
        alreadyPublished: report.alreadyPublished,
        held: report.held,
        failed: report.failed,
        skipped: report.skipped,
        durationMs: report.durationMs,
    });

    return report;
}
