import prisma from '../../../infrastructure/database/prisma';
import { LinkHealth, Prisma } from '@fresherflow/database';
import { OpportunityStatus, Opportunity } from '@fresherflow/types';
import { logger, env } from '@fresherflow/utils';
import TelegramService from '../alerts/telegram.service';
import { calculateTrendingScore } from '@fresherflow/utils';
import { refreshFeedsAndAnnounce } from './feedRefresh';
import { getPublicSiteUrl } from '../../../utils/runtimeConfig';
import { isListingUrl } from '@fresherflow/pipeline/core/extractor';

// ── Bot Configuration ─────────────────────────────────────────────────────────
const MAX_HARD_FAILURES = 5;
const MAX_SOFT_FAILURES = 7;
const REQUEST_TIMEOUT = 10000;

const SOFT_FAIL_STATUSES = new Set([401, 429, 502, 503, 504]);

const VERIFICATION_BOT_CONTACT_URL = getPublicSiteUrl();
const VERIFICATION_BOT_USER_AGENT = `FresherFlow-VerificationBot/1.0 (+${VERIFICATION_BOT_CONTACT_URL})`;
const DEFAULT_VERIFICATION_LOOKBACK_HOURS = 72;
const DEFAULT_VERIFICATION_BATCH_SIZE = 20;

// ── Types ─────────────────────────────────────────────────────────────────────
type LinkCheckResult = 'HEALTHY' | 'SOFT_FAIL' | 'HARD_FAIL';

// ── Helpers ───────────────────────────────────────────────────────────────────
function getVerificationUrl(opportunity: Opportunity): string | null {
    const applyLink = typeof opportunity.applyLink === 'string' ? opportunity.applyLink.trim() : '';
    if (applyLink) return applyLink;
    const sourceLink = typeof opportunity.sourceLink === 'string' ? opportunity.sourceLink.trim() : '';
    return sourceLink || null;
}

// Generic careers/jobs landing pages (company.com/careers, evidence.dev/jobs)
// are not specific postings — a 200 from them must not mark a job HEALTHY.
function isGenericLandingUrl(raw: string): boolean {
    try { return isListingUrl(new URL(raw)); } catch { return false; }
}

// ── Main Run ──────────────────────────────────────────────────────────────────
export async function runLinkVerification() {
    const startTime = Date.now();
    logger.info('Verification Bot: initiating link health scan');

    try {
        const verificationLookbackHours = Number(env.VERIFICATION_LOOKBACK_HOURS || DEFAULT_VERIFICATION_LOOKBACK_HOURS);
        const verificationBatchSize = Number(env.VERIFICATION_BATCH_SIZE || DEFAULT_VERIFICATION_BATCH_SIZE);
        const verificationThreshold = new Date(Date.now() - verificationLookbackHours * 60 * 60 * 1000);

        const opportunities = await prisma.opportunity.findMany({
            where: {
                status: OpportunityStatus.PUBLISHED,
                deletedAt: null,
                OR: [
                    { lastVerifiedAt: { lt: verificationThreshold } },
                    { lastVerifiedAt: null as unknown as Prisma.DateTimeFilter<'Opportunity'> },
                    { linkHealth: LinkHealth.RETRYING }
                ]
            },
            orderBy: [
                { lastVerifiedAt: 'asc' },
                { postedAt: 'asc' }
            ],
            take: verificationBatchSize
        }) as unknown as Opportunity[];

        logger.info(`Verification Bot: found ${opportunities.length} candidates for verification`);

        let processed = 0, healthy = 0, softFailures = 0, hardFailures = 0, archived = 0;

        for (const opp of opportunities) {
            const verificationUrl = getVerificationUrl(opp);
            if (!verificationUrl) continue;

            const checkResult = isGenericLandingUrl(verificationUrl) ? 'HARD_FAIL' : await pingUrl(verificationUrl);
            processed++;

            if (checkResult === 'HEALTHY') {
                healthy++;

                const newTrendingScore = calculateTrendingScore({
                    shares: opp.sharesCount || 0,
                    saves: opp.savesCount || 0,
                    clicks: opp.clicksCount || 0,
                    postedAt: opp.postedAt,
                    isVerified: true
                });

                await prisma.opportunity.update({
                    where: { id: opp.id as string },
                    data: {
                        linkHealth: LinkHealth.HEALTHY,
                        verificationFailures: 0,
                        lastVerifiedAt: new Date(),
                        lastVerified: new Date(),
                        trendingScore: newTrendingScore
                    }
                });
                continue;
            }

            if (checkResult === 'SOFT_FAIL') {
                const newFailures = (opp.verificationFailures || 0) + 1;
                const shouldArchive = newFailures >= MAX_SOFT_FAILURES;
                softFailures++;
                if (shouldArchive) archived++;

                await prisma.opportunity.update({
                    where: { id: opp.id as string },
                    data: {
                        linkHealth: shouldArchive ? LinkHealth.BROKEN : LinkHealth.RETRYING,
                        verificationFailures: newFailures,
                        lastVerifiedAt: new Date(),
                        ...(shouldArchive ? { status: OpportunityStatus.ARCHIVED } : {})
                    }
                });

                if (shouldArchive) {
                    await TelegramService.notifyLinkArchived(opp.title, opp.company, opp.id, newFailures);
                }
                continue;
            }

            // HARD_FAIL
            hardFailures++;
            const newFailures = (opp.verificationFailures || 0) + 1;
            const shouldArchive = newFailures >= MAX_HARD_FAILURES;
            if (shouldArchive) archived++;

            await prisma.opportunity.update({
                where: { id: opp.id as string },
                data: {
                    verificationFailures: newFailures,
                    linkHealth: shouldArchive ? LinkHealth.BROKEN : LinkHealth.RETRYING,
                    lastVerifiedAt: new Date(),
                    ...(shouldArchive ? { status: OpportunityStatus.ARCHIVED } : {})
                }
            });

            if (shouldArchive) {
                await TelegramService.notifyLinkArchived(opp.title, opp.company, opp.id, newFailures);
            }
        }

        const duration = (Date.now() - startTime) / 1000;
        logger.info(`Verification Bot: done processed=${processed} healthy=${healthy} duration=${duration}s`);

        // A dead link archived by the bot is a removal from the live set, and
        // nobody pressed a button to cause it. Rebuild the R2 feeds so the
        // listing and its per-job shard stop resolving, and announce the new
        // snapshot to the web app. Debounced: a batch of archives is one run.
        if (archived > 0) {
            void refreshFeedsAndAnnounce('link-verification');
        }

        const runResult = { processed, healthy, softFailures, hardFailures, archived, duration, runAt: new Date().toISOString() };
        verificationStats.totalRuns += 1;
        verificationStats.totalProcessed += processed;
        verificationStats.totalHealthy += healthy;
        verificationStats.totalSoftFailures += softFailures;
        verificationStats.totalHardFailures += hardFailures;
        verificationStats.totalArchived += archived;
        verificationStats.lastRun = runResult;

        return runResult;

    } catch (error) {
        logger.error('Verification Bot error:', error);
        throw error;
    }
}

export function getVerificationStats() {
    return {
        ...verificationStats,
        successRate: verificationStats.totalProcessed > 0
            ? Number(((verificationStats.totalHealthy / verificationStats.totalProcessed) * 100).toFixed(2))
            : 0
    };
}

const verificationStats = {
    totalRuns: 0,
    totalProcessed: 0,
    totalHealthy: 0,
    totalSoftFailures: 0,
    totalHardFailures: 0,
    totalArchived: 0,
    lastRun: null as {
        processed: number;
        healthy: number;
        softFailures: number;
        hardFailures: number;
        archived: number;
        duration: number;
        runAt: string;
    } | null
};


async function pingUrl(url: string): Promise<LinkCheckResult> {
    // SSRF guard: opportunity links are untrusted input. Parse with new URL,
    // allow http(s) only, and refuse private/blocked hosts before fetching.
    // Logs carry the hostname only so full upstream URLs never hit the logs.
    let parsed: URL;
    try {
        parsed = new URL(url.trim());
    } catch {
        logger.error('Verification Bot: unparseable link', { host: 'unparseable' });
        return 'SOFT_FAIL';
    }
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return 'SOFT_FAIL';
    if (parsed.username || parsed.password) return 'SOFT_FAIL';
    if (
        host === 'localhost' ||
        host.endsWith('.local') ||
        host.endsWith('.internal') ||
        /^10\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
        host === '127.0.0.1' ||
        host === '169.254.169.254'
    ) {
        logger.error('Verification Bot: blocked link host', { host });
        return 'SOFT_FAIL';
    }
    try {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT);

        const res = await fetch(parsed.toString(), {
            method: 'HEAD',
            signal: ctrl.signal,
            redirect: 'follow',
            headers: { 'User-Agent': VERIFICATION_BOT_USER_AGENT }
        });
        clearTimeout(tid);

        if (res.ok || (res.status >= 300 && res.status < 400)) return 'HEALTHY';
        if (res.status === 404 || res.status === 410) return 'HARD_FAIL';
        if (SOFT_FAIL_STATUSES.has(res.status)) return 'SOFT_FAIL';
        return 'HARD_FAIL';
    } catch {
        // Fallback or assume soft fail for network glitches
        return 'SOFT_FAIL';
    }
}
