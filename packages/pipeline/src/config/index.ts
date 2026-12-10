import path from "node:path";
import { env, getR2CdnBaseUrl } from "@fresherflow/utils";
import { registerAggregatorDomains } from "../core/extractor.js";
import { loadEnvSync, loadEnv } from "./loadEnv.js";
import { fetchJsonWithRetry } from "../utils/resilient-json.js";

// --- LOAD ENV ---
// The loader itself lives in ./loadEnv.js (no heavy imports). Re-export here so
// existing `config/index` consumers keep working unchanged.
export { loadEnvSync, loadEnv };
loadEnvSync();

// --- CONFIGURATION ---
// `env` trims and treats an empty value as unset; quote stripping stays here
// because some deployment dashboards store values with the quotes attached.
export const CDN_SECRET = (env.CDN_SIGNATURE_SECRET || "").replace(
  /^["']|["']$/g,
  ""
);
export const TELEGRAM_BOT_TOKEN = (env.TELEGRAM_BOT_TOKEN || "")
  .replace(/^["']|["']$/g, "")
  .replace(/^bot/i, "");
export const TELEGRAM_CHAT_ID = (env.TELEGRAM_CHAT_ID || "").replace(
  /^["']|["']$/g,
  ""
);
export const CDN_URL = getR2CdnBaseUrl();
export const ATS_CDN_BASE = CDN_URL ? `${CDN_URL}/api/ats/india` : "";
export const ATS_PROVIDERS = [
  // Phase 1
  "greenhouse",
  "lever",
  "workday",
  "smartrecruiters",
  "myworkdayjobs",
  "ashby",
  "ashbyhq",
  "oracle",
  "icims",
  "successfactors",
  // Phase 2 & 3
  "bamboohr",
  "recruitee",
  "jobvite",
  "teamtailor",
  "eightfold",
  "darwinbox",
  "zohorecruit",
  "freshteam",
  "keka",
  "workable",
  // Newly verified Indian ATS targets
  "avature",
  "breezy",
  "breezyhr",
  "bullhorn",
  "mercor",
  "personio",
  "phenom",
  "pinpoint",
  "getro",
];

export const ATS_HOSTNAMES = [
  "myworkdayjobs.com",
  "greenhouse.io",
  "lever.co",
  "smartrecruiters.com",
  "ashbyhq.com",
  "oracle.com",
  "oraclecloud.com",
  "workable.com",
  "recruitee.com",
  "icims.com",
  "internshala.com",
  "wellfound.com",
  "ycombinator.com",
  "naukri.com",
  "instahyre.com",
  "cuvette.tech",
  "unstop.com",
];

export const HEAVY_DORK_QUERIES = [
  // Tier 1: Internships
  'site:boards.greenhouse.io "intern" OR "internship" "India"',
  'site:jobs.lever.co "intern" OR "internship" "India"',
  'site:myworkdayjobs.com "intern" OR "internship" "India"',
  'site:jobs.smartrecruiters.com "intern" OR "internship" "India"',
  'site:jobs.ashbyhq.com "intern" OR "internship" "India"',

  // Tier 2: Fresh Graduates
  'site:boards.greenhouse.io ("new grad" OR "fresh graduate" OR "fresher" OR "recent graduate") "India"',
  'site:jobs.lever.co ("new grad" OR "fresh graduate" OR "fresher") "India"',
  'site:myworkdayjobs.com ("new grad" OR "fresh graduate" OR "fresher" OR "recent graduate") "India"',
  'site:jobs.smartrecruiters.com ("fresher" OR "fresh graduate" OR "new grad") "India"',

  // Tier 3: Graduate Trainee
  'site:boards.greenhouse.io ("graduate trainee" OR "graduate engineer" OR "graduate program" OR "apprentice" OR "trainee") "India"',
  'site:jobs.lever.co ("graduate trainee" OR "graduate engineer" OR "apprentice" OR "trainee") "India"',
  'site:myworkdayjobs.com ("graduate trainee" OR "graduate engineer" OR "apprentice" OR "campus hire") "India"',

  // Tier 4: Entry Level / Junior
  'site:boards.greenhouse.io ("entry level" OR "entry-level" OR "junior" OR "associate engineer") "India"',
  'site:jobs.lever.co ("entry level" OR "entry-level" OR "junior" OR "associate") "India"',
  'site:myworkdayjobs.com ("entry level" OR "entry-level" OR "associate" OR "junior") "India"',
  'site:jobs.smartrecruiters.com ("entry level" OR "junior" OR "associate" OR "trainee") "India"',

  // Tier 5: SDE-1
  'site:boards.greenhouse.io ("SDE 1" OR "SDE-1" OR "SDE1" OR "software engineer 1" OR "software engineer i") "India"',
  'site:jobs.lever.co ("SDE 1" OR "SDE-1" OR "software engineer i" OR "software engineer 1") "India"',
  'site:myworkdayjobs.com ("SDE 1" OR "SDE-1" OR "software engineer 1" OR "software engineer i") "India"',

  // Tier 6: Campus
  'site:boards.greenhouse.io ("campus hire" OR "campus hiring" OR "off campus" OR "off-campus") "India"',
  'site:myworkdayjobs.com ("campus hire" OR "campus hiring" OR "off campus" OR "off-campus drive") "India"',
  'site:jobs.lever.co ("campus" OR "off-campus") "India"',

  // Tier 7: Early Career
  'site:boards.greenhouse.io "early career" "India"',
  'site:jobs.lever.co "early career" "India"',
  'site:myworkdayjobs.com "early career" "India"',

  // New Heavy Dork Queries for Non-ATS Domains
  'site:internshala.com/internship/ ("remote" OR "india") ("software" OR "developer" OR "SDE")',
  'site:wellfound.com/jobs ("intern" OR "fresher" OR "junior") "india"',
  'site:boards.greenhouse.io ("intern" OR "internship" OR "fresher" OR "junior" OR "SDE 1") ("India" OR "Remote")',
];

export type SitemapEntry =
  | string
  | { post_sitemap_range: [number, number] }
  | { wp_post_sitemaps: number[] }
  | { job_posting_range: [number, number] };

export type TargetSite = {
  name: string;
  urls: string[];
  govtUrls?: string[];
  sitemaps?: SitemapEntry[];
};

export let TARGET_SITES: TargetSite[] = [];

/**
 * Load aggregator/site/channel config from the CDN.
 *
 * Returns an empty list when the config is unavailable — callers skip the
 * aggregator stage rather than failing the run. The reason is logged and cached
 * so a config outage is visible in the logs instead of looking like "no sites
 * configured".
 */
let targetSitesLoadError: string | null = null;
let targetSitesLoadErrorReported = false;

/** Last failure reason from `fetchTargetSitesFromCdn`, or null if it last succeeded. */
export function getTargetSitesLoadError(): string | null {
    return targetSitesLoadError;
}

export async function fetchTargetSitesFromCdn(): Promise<TargetSite[]> {
    try {
        const res = await fetchJsonWithRetry(`${CDN_URL}/aggregators.json`, {
            label: 'aggregators.json',
            attempts: 3,
            timeoutMs: 15_000,
            validate: (data) => typeof data === 'object' && data !== null,
        });
        if (res.ok) {
            const raw: unknown = res.data;
            const rawObj = raw && typeof raw === 'object' ? (raw as { sites?: TargetSite[]; _rules?: Record<string, unknown> }) : null;
            const list: TargetSite[] = Array.isArray(raw) ? (raw as TargetSite[]) : (rawObj?.sites ?? []);
            // Preserve all site fields (including optional `ignore`) — never drop
            // unknown fields when normalizing.
            TARGET_SITES = list.map((s) => ({ ...s, urls: s.urls ?? [] }));
            targetSitesLoadError = null;
            // Domain lists live in JSON, never in code. Merge order: aggregators.json
            // `_rules` first (backward compat), then rules.json overrides when present.
            // Both fetches are best-effort — empty defaults mean filters stay off.
            if (rawObj?._rules && typeof rawObj._rules === "object") {
                for (const key of Object.keys(rawObj._rules)) {
                    if (Array.isArray(rawObj._rules[key])) {
                        AGGREGATOR_RULES._rules[key] = rawObj._rules[key] as string[];
                    } else {
                        AGGREGATOR_RULES[key] = rawObj._rules[key];
                    }
                }
            }
            try {
                await fetchRulesFromCdn();
            } catch {}
            // Register every aggregator site hostname (regular + govt URLs) so
            // their pages are never treated as real apply links.
            const hosts: string[] = [];
            for (const site of TARGET_SITES) {
                for (const u of [...(site.urls || []), ...(site.govtUrls || [])]) {
                    try {
                        hosts.push(new URL(u).hostname);
                    } catch {}
                }
            }
            registerAggregatorDomains(hosts);
            console.log(`[Config] Loaded ${TARGET_SITES.length} aggregator site(s) from CDN.`);
            return TARGET_SITES;
        }
        targetSitesLoadError = res.reason;
    } catch (err) {
        targetSitesLoadError = err instanceof Error ? err.message : String(err);
    }
    if (!targetSitesLoadErrorReported) {
        targetSitesLoadErrorReported = true;
        console.warn(
            `[Config] aggregators.json unavailable (${targetSitesLoadError}). ` +
            `Aggregator and channel discovery will be skipped this run.`,
        );
    }
    return TARGET_SITES;
}

export async function fetchRulesFromCdn(): Promise<void> {
    const res = await fetchJsonWithRetry(`${CDN_URL}/rules.json`, {
        label: 'rules.json',
        attempts: 2,
        timeoutMs: 10_000,
        validate: (data) => typeof data === 'object' && data !== null,
    });
    if (!res.ok) {
        // Best-effort: rules only tighten filters, so defaults stay permissive.
        console.warn(`[Config] rules.json unavailable (${res.reason}); using default filter rules.`);
        return;
    }
    const rules = res.data as Record<string, unknown>;
    for (const key of Object.keys(rules)) {
        if (Array.isArray(rules[key])) {
            AGGREGATOR_RULES._rules[key] = rules[key] as string[];
        }
    }
    console.log(`[Config] Loaded rules from rules.json`);
}

export interface AggregatorRules {
  [key: string]: unknown;
  channelConcurrency: number;
  maxUrlsPerChannelRun: number;
  maxPagesPerSite: number;
  channelCircuitBreaker: number;
  siteCircuitBreaker: number;
  navigateTimeout: number;
  selectorTimeout: number;
  preClickTimeout: number;
  pageCloseTimeout: number;
  pageCreateTimeout: number;
  contextCloseTimeout: number;
  browserCloseTimeout: number;
  pageTitleTimeout: number;
  channelFetchTimeout: number;
  _rules: {
    [key: string]: string[];
    blacklistedDomains: string[];
    govtDomainSuffixes: string[];
    govtPortalHosts: string[];
    govtPathIndicators: string[];
    noisePathPatterns: string[];
  };
}

export const AGGREGATOR_RULES: AggregatorRules = {
  channelConcurrency: 4,
  maxUrlsPerChannelRun: 200,
  maxPagesPerSite: 3,
  channelCircuitBreaker: 10,
  siteCircuitBreaker: 3,
    navigateTimeout: 10000,
    selectorTimeout: 4000,
    preClickTimeout: 5000,
    // Browser-lifecycle bounds: healthy close/newPage resolve in milliseconds
    // (p99 low seconds on loaded runners); a wedged renderer never resolves,
    // so these need only 2-3x headroom over p99. Single source of truth —
    // callers must reference these, never hardcode the same milliseconds again.
    pageCloseTimeout: 5000,
    pageCreateTimeout: 10000,
    contextCloseTimeout: 10000,
    browserCloseTimeout: 10000,
    // page.title() takes no timeout option; bound it like any lifecycle await.
    pageTitleTimeout: 5000,
    // Per-channel page fetch (Telegram web preview pages).
    channelFetchTimeout: 15000,
  _rules: {
    blacklistedDomains: [] as string[],
    govtDomainSuffixes: [] as string[],
    govtPortalHosts: [] as string[],
    govtPathIndicators: [] as string[],
    noisePathPatterns: [] as string[],
  },
};

export const VISITED_FILE = path.join(process.cwd(), "visited_urls.json");
export const REJECTED_REASONS_FILE = path.join(
  process.cwd(),
  "rejected_reasons.json",
);

export const EXPIRED_REGEXES = [
  /\b(?:job|position|posting|opportunity|vacancy|role|requisition|opening|listing|page|url)\s+(?:is|has\s+been)\s+no\s+longer\s+(?:available|active|open)\b/i,
  /\b(?:position|job|posting|opportunity|vacancy|role|requisition)\s+(?:has\s+been|has\s+now\s+been|has)\s+(?:filled|closed|expired|deactivated)\b/i,
  /no longer (accepting|taking) applications/i,
  /the page you are looking for doesn't exist/i,
  /the job you requested was not found/i,
  /the requested job could not be found/i,
  /the job that you were looking for either does not exist or is no longer open/i,
  /this vacancy has (now )?expired/i,
  /this position is not posted any longer/i,
  /is no longer accepting responses/i, // Google Forms
  /this posting has now closed/i,
  /thank you for your interest in a position with cgi/i,
  /couldn'?t find the (job|position|posting) you('re| were) looking for/i,
  /the (position|job) may have been closed/i,
  /not accepting applications for this (job|position)/i,
  /the job you are looking for is no longer open/i,
  /this job ad has been removed/i,
  /this job ad has expired/i,
  /this job listing has been (removed|deactivated|expired)/i,
  /application period has ended/i,
  /applications are no longer being accepted/i,
  /the url you have provided is invalid/i,
  /an error has occurred[\s\S]*page not found/i,
  /we are sorry this job post no longer exists/i,
  /you do not have access to this page/i,
  /job id provided may not be valid/i,
  /job posting has been removed/i,
  /unable to load the page/i,
  /join linkedin.*to view this job/i,
  /sign in to view this job/i,
];

// Phrases indicating it's a fresher job
// Phrases indicating it's a fresher job
export const FRESHER_REGEXES = [
  /\b(?:0(?:-1)?\s*years?|experience:\s*0|freshers?|entry[- ]level|intern(?:ship)?|(?:new\s+)?grad(?:uate)?\s+(?:engineer|trainee|program|hiring|scheme)|new\s+grad(?:uate)?|trainee|junior|campus\s+hiring|off[- ]campus|software\s+engineer\s+i|sde\s+1|apprentice|early\s+career)\b/i,
];

// Phrases indicating it's NOT a fresher job (we skip if we see these AND we don't see fresher phrases)
export const EXPERIENCED_REGEXES = [
  /\b(?:1\.5\+?\s*years?|(?:12|18|24)\+?\s*months?|(?:1\s*years?|1\s*year\s+of|[1-9]\d*)\+?\s*exp)\b/i,
];

export const BAD_TITLE_REGEXES = [
  /\b(senior|sr\.?|lead|manager|director|head|vp|vice president|principal|architect|staff)\b/i,
  /^(login|sign in|welcome|job details|job details page|careers|opportunities|skip to content|careers at .+|jobs at .+|error|404|403|not found|access denied|page not found)$/i,
  /\b(am -|old -)\b/i,
  // Partial-download / document filenames saved as titles (never a job title)
  /\.crdownload\b/i,
];

// ── Role Title Words (from CDN roles.json) ──────────────────────────────────
// Used to reject garbage titles from ATS scrapers (page titles, internal codes).
// Only applied to ATS plugin sources — boards, aggregators, Telegram skip this.
let _roleWords: Set<string> | null = null;
let _roleWordsPromise: Promise<Set<string>> | null = null;

export async function loadRoleWords(): Promise<Set<string>> {
  if (_roleWords) return _roleWords;
  if (_roleWordsPromise) return _roleWordsPromise;

  _roleWordsPromise = (async () => {
    const res = await fetchJsonWithRetry(`${CDN_URL}/api/meta/roles.json`, {
      label: 'roles.json',
      attempts: 2,
      timeoutMs: 8000,
      validate: (data) => Array.isArray(data),
    });
    if (res.ok) {
        const roles = res.data as string[];
        const words = new Set<string>();
        for (const role of roles) {
          for (const w of String(role).toLowerCase().split(/\s+/)) {
            if (w.length >= 2) words.add(w);
          }
        }
        _roleWords = words;
        console.log(`[RoleFilter] Loaded ${words.size} role words from CDN`);
        return words;
    }
    // Empty set disables the title filter — permissive, so a missing roles.json
    // costs precision, never correctness. Never throw here.
    console.warn(`[RoleFilter] roles.json unavailable (${res.reason}); title role-word filter disabled for this run.`);
    _roleWords = new Set();
    return _roleWords;
  })();
  return _roleWordsPromise;
}

export function titleHasValidRoleWord(
  title: string,
  roleWords: Set<string>,
): boolean {
  if (!title || roleWords.size === 0) return true;
  const titleLower = title.toLowerCase();
  const titleWords = titleLower
    .split(/[^a-z0-9\/]+/)
    .filter((w) => w.length >= 2);
  return titleWords.some((w) => roleWords.has(w));
}

export const DORKER_ENABLED = env.DORKER_ENABLED !== "false";
export const DORKER_PAGES_PER_QUERY = parseInt(
  env.DORKER_PAGES_PER_QUERY || "2",
  10,
);
