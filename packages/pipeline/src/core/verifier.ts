import { Page } from 'playwright';
import { EXPIRED_REGEXES, AGGREGATOR_RULES } from '../config/index.js';
import { withTimeout } from '../utils/timeout.js';
import { isListingUrl } from './extractor.js';
import { isActualJob, scoreJobDescription } from '@fresherflow/utils';
import { logDecision } from '../utils/logger.js';

export interface JobCheckResult {
    live: boolean;
    status: 'live' | 'expired' | 'review' | 'failed';
    atsText?: string; // ATS page body captured at discovery time (used by processor — no re-fetch needed)
    finalUrl?: string;
    rejectReason?: string;
}

// Check if job is live (using existing sweeper logic)
export function normalizeTitleForGuard(title: string): string {
    return title.split('|')[0].replace(/\s+/g, ' ').trim().toLowerCase();
}

const GENERIC_PORTAL_TITLES = new Set([
    'careers', 'career search', 'careersearch', 'search careers', 'careers search',
    'job search', 'jobsearch', 'opportunities', 'job opportunities',
    'career opportunities', 'open positions', 'current openings', 'search jobs',
    'search for jobs', 'login', 'sign in', 'welcome', 'jobs', 'job', 'search',
    'career site', 'job board',
]);

// Generic ATS/careers portal titles — not a specific job page. Exported for
// unit tests; isJobLive feeds it the pipe-suffix-normalized title so
// "Search for Jobs | Thomson Reuters" is caught, not just the bare string.
// The /^jobs at / + /^careers at / prefix rules only fire without a ' - '
// role tail: "Jobs at Acme - SDE Intern" carries specifics, "Jobs at Acme"
// does not.
export function isGenericPortalTitle(title: string): boolean {
    const t = normalizeTitleForGuard(title);
    if (GENERIC_PORTAL_TITLES.has(t)) return true;
    if (t.includes(' - ')) return false;
    return /^careers at /.test(t) ||
        /^jobs at /.test(t) ||
        /^career site$/.test(t);
}

// Listing-downgrade predicate (pure, tested): a queued requisition that lands
// on a listing/search page must not be saved as the job. Same-URL tracking
// rewrites and same-requisition redirects pass through untouched.
export function isListingDowngrade(candidateUrl: string, finalUrl: string): boolean {
    try {
        if (candidateUrl === finalUrl) return false;
        return isListingUrl(new URL(finalUrl));
    } catch {
        return false;
    }
}
export async function isJobLive(page: Page, url: string): Promise<JobCheckResult> {
    try {
        // Generic careers/jobs landing page (e.g. company.com/careers) — not a
        // specific posting, however much listing text it renders.
        try {
            if (isListingUrl(new URL(url))) {
                console.log(`  🏢 Generic landing page, not a job: ${url} — marking REVIEW.`);
                return { live: false, status: 'review', atsText: '', rejectReason: `Generic landing page URL: ${url}` };
            }
        } catch {}
        let response = null;
        let loadFailed = false;
        try {
            response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 });
        } catch (gotoErr) {
            console.log(`  ⚠️ Navigation warning: ${(gotoErr as Error).message}. Checking page content anyway.`);
            const errMsg = (gotoErr as Error).message.toLowerCase();
            if (errMsg.includes('net::err_name_not_resolved') || 
                errMsg.includes('net::err_connection_refused') || 
                errMsg.includes('net::err_address_unreachable') ||
                errMsg.includes('net::err_connection_aborted') ||
                errMsg.includes('net::err_connection_reset')
            ) {
                console.log(`  ❌ Network/DNS error — marking FAILED: ${errMsg}`);
                return { live: false, status: 'failed', atsText: '', rejectReason: `Network error: ${errMsg}` };
            }
            loadFailed = true;
        }

        if (response && (response.status() === 404 || response.status() === 410 || response.status() === 403 || response.status() === 401)) {
            console.log(`  ❌ Page unreachable (HTTP ${response.status()}) — job expired/removed.`);
            return { live: false, status: 'expired', atsText: '', rejectReason: `HTTP status code ${response.status()}` };
        }

        let isReview = false;



        // page.title() takes no timeout option — race it like any other
        // lifecycle await; a wedged renderer hangs it the same way.
        const pageTitle = (await withTimeout(page.title().catch(() => ""), AGGREGATOR_RULES.pageTitleTimeout)) ?? "";
        // Normalize before the generic-portal check: raw titles often carry
        // site suffixes ("Search for Jobs | Thomson Reuters") that defeat the
        // anchored patterns below. Stripping the pipe-tail is safe — no
        // legitimate requisition title becomes generic by losing its suffix.
        const lowerTitle = normalizeTitleForGuard(pageTitle);
        if (lowerTitle.includes('403') || lowerTitle.includes('forbidden') || lowerTitle.includes('access denied') || lowerTitle.includes('checking your browser') || lowerTitle.includes('attention required') || lowerTitle.includes('privacy error')) {
            console.log(`  🛡️ Access blocked (Cloudflare/403 page) — "${pageTitle}".`);
            return { live: false, status: 'expired', atsText: '', rejectReason: `Blocked page title: "${pageTitle}"` };
        }
        // Generic ATS/careers portal titles — not a specific job page
        if (isGenericPortalTitle(pageTitle)) {
            console.log(`  🏢 Generic careers portal page, not a job ("${pageTitle}") — marking EXPIRED.`);
            return { live: false, status: 'expired', atsText: '', rejectReason: `Generic portal title: "${pageTitle}"` };
        }
        
        // Smart Wait: Wait for actual job content — 800 chars minimum so nav menus
        // don't fire the snapshot early before the real job status/body content renders via JavaScript.
        await page.waitForFunction(() => {
            const main = document.querySelector('main, article, [data-automation-id="jobPostingSection"], #content, .job-description, [role="main"]');
            if (main && (main as HTMLElement).innerText.trim().length > 150) return true;
            return document.body && document.body.innerText.trim().length > 800;
        }, { timeout: 10000 }).catch(() => {});
        
        // Wait for network idle to allow cross-origin iframes (like ICIMS on custom domains) to finish loading
        await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});

        const finalUrl = page.url();
        const finalUrlLower = finalUrl.toLowerCase();
        if (finalUrlLower.includes('not_found') || finalUrlLower.includes('jobnotfound') || finalUrlLower.includes('job-not-found') || finalUrlLower.includes('/jobnotfound') || finalUrlLower.includes('/job-not-found') || finalUrlLower.includes('/expired') || finalUrlLower.includes('error=true') || finalUrlLower.endsWith('/error') || finalUrlLower.includes('/error-page/')) {
            console.log(`  🔗 Redirected to a not-found / portal page: ${finalUrl} — marking EXPIRED.`);
            return { live: false, status: 'expired', atsText: '', rejectReason: `URL pattern indicates job not found (${finalUrl})` };
        }

        // Generic redirect check: if it redirected to a parent/careers list path of the original URL, it's expired
        try {
            const origUrlObj = new URL(url);
            const finalUrlObj = new URL(finalUrl);
            
            // Only flag if we are on the same domain (e.g. company portal)
            if (origUrlObj.hostname === finalUrlObj.hostname) {
                const cleanPath = (p: string) => p.replace(/\/$/, '').replace(/^\/(en-us|en-gb|en)\b/i, '').toLowerCase();
                const cOrig = cleanPath(origUrlObj.pathname);
                const cFinal = cleanPath(finalUrlObj.pathname);
                
                if (cOrig !== cFinal && cOrig.startsWith(cFinal) && cFinal.length < cOrig.length) {
                    console.log(`  🔗 Redirected to parent listing page (${cOrig} → ${cFinal}) — marking EXPIRED.`);
                    return { live: false, status: 'expired', atsText: '', rejectReason: `Redirected to parent portal path (${finalUrl})` };
                }
            }
        } catch {}

        // Target main content containers first to avoid false positives from sidebars/footers
        let mainText = "";
        const contentSelectors = [
            '[data-automation-id="jobPostingSection"]',
            '#careers-portal',
            '.job-description',
            'article',
            'main',
            '[role="main"]',
            '#content',
            '#main'
        ];
        for (const selector of contentSelectors) {
            const text = await page.locator(selector).first().innerText({ timeout: 100 }).catch(() => "");
            if (text && text.trim().length > 200) {
                mainText = text;
                break;
            }
        }

        // Extract raw body text
        const rawBody = await page.locator('body').innerText({ timeout: 5000 }).catch(() => "");
        
        // Also extract text from any iframes IN PARALLEL (Playwright handles cross-origin iframes natively)
        const frameTexts = await Promise.all(page.frames().map(async (frame) => {
            if (frame === page.mainFrame()) return "";
            return await frame.locator('body').innerText({ timeout: 2000 }).catch(() => "");
        }));

        let iframeText = "";
        for (const text of frameTexts) {
            if (text && text.trim().length > 0) {
                iframeText += '\n' + text.trim();
            }
        }

        let bodyText = mainText || (rawBody + iframeText);
        
        if (!bodyText || bodyText.trim().length < 100) {
            if (loadFailed) {
                console.log(`  ❌ Navigation failed and page body is empty — marking FAILED.`);
                return { live: false, status: 'failed', atsText: '', rejectReason: `Navigation failed and short body` };
            }
            // Retry: wait 3 more seconds for JS-heavy pages to render
            await page.waitForTimeout(3000);
            const retryBody = await page.locator('body').innerText({ timeout: 3000 }).catch(() => '');
            bodyText = mainText || (retryBody + iframeText);
            if (!bodyText || bodyText.trim().length < 100) {
                console.log(`  ❌ Page body still too short after retry (${bodyText?.trim().length || 0} chars) — marking FAILED.`);
                return { live: false, status: 'failed', atsText: '', rejectReason: `Body too short after retry: ${bodyText?.trim().length || 0} chars` };
            }
        }

        // Always check the FULL raw body for expired phrases
        const checkText = (rawBody + iframeText).toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ');

        for (const pattern of EXPIRED_REGEXES) {
            if (pattern.test(checkText)) {
                return { live: false, status: 'expired', atsText: '', rejectReason: `Found expired pattern: ${pattern.toString()}` };
            }
        }

        const scoreResult = scoreJobDescription(pageTitle || '', bodyText);
        
        logDecision(scoreResult, finalUrl, 'ATS Verifier');

        if (scoreResult.verdict === 'REJECT') {
            const mainRule = scoreResult.metadata.blockingRule || scoreResult.evidence.blockers[0]?.rule || scoreResult.evidence.negative[0]?.rule || 'SCORE_TOO_LOW';
            console.log(`  ❌ Not a fresher job — rejected by scorer (score ${scoreResult.score}, reason: ${mainRule}).`);
            return { live: false, status: 'expired', atsText: '', rejectReason: `Scorer rejected (Score: ${scoreResult.score}, Reason: ${mainRule})` };
        } else if (scoreResult.verdict === 'MEDIUM') {
            console.log(`  🤔 Medium confidence (score ${scoreResult.score}) — treating as live.`);
            isReview = false;
        }

        // Capture ATS text (first 8000 chars) for use by job processor — no re-fetch needed
        const atsText = bodyText.trim().substring(0, 8000);
        return { live: true, status: 'live', atsText, finalUrl };
    } catch (err) {
        console.error("  ❌ Error checking if job is live:", (err as Error).message);
        return { live: false, status: 'failed', atsText: '', rejectReason: `Unexpected error: ${(err as Error).message}` };
    }
}
