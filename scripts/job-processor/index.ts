import { chromium } from 'playwright';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { setCdnMetadata } from '@fresherflow/parser';
import {
    loadCdnMetadata,
    CANONICAL_CITIES_MAP,
    CANONICAL_COMPANIES,
    GREENHOUSE_COMPANY_TO_SLUG,
    CANONICAL_SKILLS_MAP
} from '@fresherflow/parser/metadata';

import { extractExperience, extractSalary } from '@fresherflow/plugins';

import {
    jobSchema,
    normalizeRawJson,
    readJsonFileSafe,
    ExtractedJob,
    postProcessNormalize
} from '@fresherflow/pipeline';



import {
    applyStealth,
    extractAtsContent,
    isBotOrError,
    trimForLlm
} from '@fresherflow/plugins';

import { extractNativeAtsData } from '@fresherflow/pipeline';
import { applyRuleEngine, env } from '@fresherflow/utils';

import {
    saveJobToSupabase,
} from './src/api.js';

import { resolveCompanyWebsiteAndLogo } from '@fresherflow/utils';

import { matchFromCdn, demuxJobTitle, extractCompanyFromUrl, cleanAndResolveLocations } from '@fresherflow/parser';

/** Walk-in block as carried on a discovery row / input-file job. Only the
 *  fields this processor actually reads are typed; the JSON is otherwise
 *  passed through untouched. */
interface ProcessorWalkInDetails {
    venueAddress?: string;
    dateRange?: string;
    timeRange?: string;
    reportingTime?: string;
    contactPerson?: string;
    contactPhone?: string;
    requiredDocuments?: string[];
    dates?: string[];
}

/** One job to process: either a `discovered_jobs` row mapped in run() below
 *  or an entry from the discovery JSON file. Typed to the fields actually
 *  read in this file. */
interface ProcessorJob {
    id?: string;
    applyLink: string;
    sourceLink?: string;
    source_url?: string;
    source?: string;
    company?: string;
    companyId?: string;
    company_id?: string;
    companyUrl?: string;
    companyWebsite?: string;
    companyLogo?: string;
    companyLogoUrl?: string;
    title?: string;
    aggregatorTitle?: string;
    aggregatorUrl?: string;
    atsText?: string;
    description?: string;
    location?: string;
    locationCity?: string;
    city?: string;
    type?: string;
    isRemote?: boolean;
    workFromHomeType?: string;
    experienceYears?: number;
    experienceLevel?: string;
    employmentType?: string;
    salaryMin?: number;
    salaryMax?: number;
    salaryCurrency?: string;
    salaryInterval?: string;
    skills?: string[];
    postedAt?: string;
    batchYear?: string;
    degree?: string;
    department?: string;
    jobFunction?: string;
    atsId?: string;
    site?: string;
    venueAddress?: string;
    clusterName?: string;
    latitude?: number;
    longitude?: number;
    walkinDate?: string;
    walkinTime?: string;
    reportingTime?: string;
    contactPerson?: string;
    contactPhone?: string;
    requiredDocs?: string | string[];
    dateRange?: string;
    timeRange?: string;
    jobUrlDirect?: string;
    walkInDetails?: ProcessorWalkInDetails | null;
    _supabaseId?: string;
}

async function fileExists(filePath: string): Promise<boolean> {
    try {
        await fs.access(filePath);
        return true;
    } catch {
        return false;
    }
}

// ─── R2 helpers for processed_urls dedup state ────────────────────────────────
const R2_PROCESSED_KEY = 'processor/processed_urls.json';
const STATE_FLUSH_EVERY = Math.max(1, parseInt(env.PROCESSOR_STATE_FLUSH_EVERY || '50', 10) || 50);
const JOB_DELAY_MS = Math.max(0, parseInt(env.PROCESSOR_JOB_DELAY_MS || '3000', 10) || 0);

function getR2Client(): S3Client | null {
    const endpoint = env.R2_ENDPOINT;
    const accessKeyId = env.R2_ACCESS_KEY_ID;
    const secretAccessKey = env.R2_SECRET_ACCESS_KEY;
    if (!endpoint || !accessKeyId || !secretAccessKey) return null;
    return new S3Client({
        region: 'auto',
        endpoint,
        credentials: { accessKeyId, secretAccessKey },
    });
}

async function loadProcessedUrls(localPath: string): Promise<Set<string>> {
    const r2 = getR2Client();
    const bucket = env.R2_BUCKET_NAME;
    if (r2 && bucket) {
        try {
            const res = await r2.send(new GetObjectCommand({ Bucket: bucket, Key: R2_PROCESSED_KEY }));
            const str = await res.Body?.transformToString();
            if (str) {
                const arr = JSON.parse(str);
                console.log(`Loaded ${arr.length} processed URLs from R2.`);
                return new Set(arr);
            }
        } catch (e) {
            if ((e as Error).name !== 'NoSuchKey') console.warn('[R2] Could not load processed_urls:', (e as Error).message);
        }
    }
    // Fallback: local file
    if (await fileExists(localPath)) {
        try {
            const arr = JSON.parse(await fs.readFile(localPath, 'utf8'));
            if (Array.isArray(arr)) {
                console.log(`Loaded ${arr.length} processed URLs from local file.`);
                return new Set(arr);
            }
        } catch { /* ignore */ }
    }
    return new Set();
}

async function saveProcessedUrls(urls: Set<string>, localPath: string): Promise<void> {
    const arr = Array.from(urls);
    // Always save locally
    await fs.writeFile(localPath, JSON.stringify(arr, null, 2));
    // Also persist to R2 if configured
    const r2 = getR2Client();
    const bucket = env.R2_BUCKET_NAME;
    if (r2 && bucket) {
        try {
            await r2.send(new PutObjectCommand({
                Bucket: bucket,
                Key: R2_PROCESSED_KEY,
                Body: JSON.stringify(arr),
                ContentType: 'application/json',
            }));
        } catch (e) {
            console.warn('[R2] Could not save processed_urls:', (e as Error).message);
        }
    }
}

async function loadEnv(): Promise<void> {
    let envPath = path.join(process.cwd(), '.env');
    if (!(await fileExists(envPath))) envPath = path.join(process.cwd(), '../../.env');
    if (!(await fileExists(envPath))) envPath = path.join(process.cwd(), '../.env');

    if (await fileExists(envPath)) {
        try {
            const envContent = await fs.readFile(envPath, 'utf8');
            for (const line of envContent.split('\n')) {
                const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?$/);
                if (match) {
                    let value = (match[2] || '').trim();
                    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
                    if (value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1);
                    process.env[match[1]] = value;
                }
            }
            console.log(`Loaded env from ${envPath}`);
        } catch (err) {
            console.error('Failed to read .env file:', err);
        }
    }
}

async function run(): Promise<void> {
    console.log('Starting Job Processor...');

    await loadEnv();
    await loadCdnMetadata();

    setCdnMetadata({
        cities: CANONICAL_CITIES_MAP,
        companies: CANONICAL_COMPANIES,
        skills: CANONICAL_SKILLS_MAP
    });

    const API_BASE_URL = (env.API_BASE_URL || '').trim().replace(/\/$/, '');
    const ENABLE_API_UPLOAD = env.ENABLE_API_UPLOAD === 'true';


    const statePath = path.join(process.cwd(), 'processed_urls.json');
    const processedUrls = await loadProcessedUrls(statePath);

    const args = process.argv.slice(2);
    const positionalArgs = args.filter((arg, idx) =>
        !arg.startsWith('--') &&
        !['--chunk', '--limit', '--batch-size', '--batch-delay'].includes(args[idx - 1])
    );

    const { fetchUnprocessedFromSupabase, markDiscoveredJobStatus, deleteDiscoveredJob } = await import('@fresherflow/pipeline');
    const { isJobLive } = await import('./src/liveness.js');

    let jobs: ProcessorJob[] = [];
    const fromSupabase = args.includes('--from-supabase');

    if (fromSupabase) {
        const limitArg = args.includes('--limit') ? parseInt(args[args.indexOf('--limit') + 1], 10) : 200;
        console.log(`Fetching up to ${limitArg} unprocessed jobs from Supabase discovered_jobs...`);

        try {
            const rows = await fetchUnprocessedFromSupabase(limitArg);
            if (!Array.isArray(rows) || rows.length === 0) {
                console.log('No unprocessed jobs in discovered_jobs. Exiting.');
                process.exit(0);
            }
            
            // Mark all as PROCESSING so parallel runs don't double-pick them
            const ids = rows.map(r => r.id);
            if (ids.length > 0) {
                // Using dynamic import of supabase to bulk update
                const { pool } = await import('@fresherflow/pipeline');
                if (pool) {
                    await pool.query(`UPDATE public.discovered_jobs SET status = 'PROCESSING' WHERE id = ANY($1)`, [ids]);
                }
            }

            jobs = rows.map(r => ({
                id: r.id,
                applyLink: r.apply_link,
                sourceLink: r.source_url || r.apply_link,
                source: r.source,
                company: r.company,
                title: r.title,
                atsText: r.description || '',
                description: r.description || '',
                location: r.location || r.location_city || '',
                locationCity: r.location_city,
                isRemote: r.is_remote,
                experienceYears: r.experience_years,
                experienceLevel: r.experience_level,
                employmentType: r.employment_type,
                workFromHomeType: r.work_from_home_type,
                salaryMin: r.salary_min,
                salaryMax: r.salary_max,
                salaryCurrency: r.salary_currency,
                salaryInterval: r.salary_interval,
                skills: r.skills ? (Array.isArray(r.skills) ? r.skills : typeof r.skills === 'string' && r.skills.startsWith('[') ? JSON.parse(r.skills) : [r.skills]) : [],
                postedAt: r.posted_at,
                batchYear: r.batch_year,
                degree: r.degree,
                department: r.department,
                jobFunction: r.job_function,
                atsId: r.ats_id,
                site: r.site,
                // Walk-in fields. The discovery row carries the venue, the drive
                // window and the contact block; without them a drive arrives
                // here with no venue, so no DriveDetails row is created and the
                // listing can never appear in the walk-in feed.
                venueAddress: r.venue_address ?? undefined,
                clusterName: r.cluster_name ?? undefined,
                latitude: r.latitude ?? undefined,
                longitude: r.longitude ?? undefined,
                walkinDate: r.walkin_date ?? undefined,
                walkinTime: r.walkin_time ?? undefined,
                reportingTime: r.reporting_time ?? undefined,
                contactPerson: r.contact_person ?? undefined,
                contactPhone: r.contact_phone ?? undefined,
                requiredDocs: r.required_docs ?? undefined,
                _supabaseId: r.id,
            })).filter(j => !processedUrls.has(j.applyLink));

            console.log(`Loaded ${jobs.length} unprocessed jobs from Supabase.`);
        } catch (e) {
            console.error('❌ Failed to fetch from Supabase:', (e as Error).message);
            process.exit(1);
        }
    } else if (positionalArgs[0]) {
        // A missing or malformed artifact is expected when the upstream discovery
        // run produced nothing. Report it precisely and exit cleanly instead of
        // crashing on a raw fs/JSON error.
        const inputPath = positionalArgs[0];
        if (!(await fileExists(inputPath))) {
            console.warn(`Input file not found: ${inputPath}`);
            console.warn('No discovered jobs to process (upstream discovery likely found nothing). Exiting.');
            process.exit(0);
        }

        const parsedData = await readJsonFileSafe<ProcessorJob[] | { jobs?: ProcessorJob[] }>(inputPath);
        if (parsedData === null) {
            console.error(`Input file is not valid JSON: ${inputPath}`);
            process.exit(1);
        }

        console.log(`Reading jobs from file: ${inputPath}`);
        jobs = Array.isArray(parsedData) ? parsedData : (parsedData.jobs || []);
        jobs = jobs.filter((j) => !processedUrls.has(j.applyLink));
    } else {
        console.error(`❌ No input file provided. Usage: pnpm start <discovered_jobs.json> OR pnpm start --from-supabase`);
        process.exit(1);
    }

    console.log(`Loaded ${jobs.length} unprocessed jobs remaining to process.`);

    // --limit / --chunk
    const limitIndex = process.argv.findIndex(a => a === '--limit' || a === '--chunk');
    let limit = limitIndex !== -1 ? parseInt(process.argv[limitIndex + 1], 10) : undefined;
    if (env.LIMIT) limit = parseInt(env.LIMIT, 10);
    if (env.CHUNK) limit = parseInt(env.CHUNK, 10);
    if (limit && !isNaN(limit)) {
        console.log(`Limiting to first ${limit} unprocessed jobs.`);
        jobs = jobs.slice(0, limit);
    }

    // Batch config
    const batchSizeIndex = process.argv.indexOf('--batch-size');
    let batchSize = batchSizeIndex !== -1 ? parseInt(process.argv[batchSizeIndex + 1], 10) : 15;
    if (env.BATCH_SIZE) batchSize = parseInt(env.BATCH_SIZE, 10);

    const batchDelayIndex = process.argv.indexOf('--batch-delay');
    let batchDelay = batchDelayIndex !== -1 ? parseInt(process.argv[batchDelayIndex + 1], 10) : 5;
    if (env.BATCH_DELAY) batchDelay = parseInt(env.BATCH_DELAY, 10);

    console.log(`Batch config: size=${batchSize} (legacy cooldown=${batchDelay}s disabled), state flush every=${STATE_FLUSH_EVERY} jobs, job delay=${JOB_DELAY_MS}ms`);
    console.log(`Processing ${jobs.length} jobs...`);

    if (jobs.length === 0) {
        console.log('Zero unprocessed jobs remaining. Exiting.');
        process.exit(0);
    }

    // Persist dedup state in batches. The old implementation rewrote the whole
    // array to disk *and* R2 after every job — O(n²) I/O for a 200-job run.
    let pendingStateSaves = 0;
    const saveState = async (url: string, status: string = 'PROCESSED') => {
        processedUrls.add(url);
        pendingStateSaves += 1;
        if (pendingStateSaves >= STATE_FLUSH_EVERY) {
            await saveProcessedUrls(processedUrls, statePath);
            pendingStateSaves = 0;
        }
    };

    const successList: { title: string; company: string; url: string }[] = [];
    const failureList: { url: string; reason: string }[] = [];
    const allExtracted: ExtractedJob[] = [];

    const browser = await chromium.launch({ 
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu']
    });
    try {
        const context = await browser.newContext({
            userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            viewport: { width: 1280, height: 720 }
        });

        for (let i = 0; i < jobs.length; i++) {
            const job = jobs[i];
            console.log(`\n--- [${i + 1}/${jobs.length}] ${job.applyLink} ---`);
            const source = job.source || '';

            try {
                // ─────────────────────────────────────────────────────────
                // STEP 1: CONTENT EXTRACTION — second pass over discovery output
                // Discovery already fetched the page/API at level 1 and stored
                // the extracted content in the DB. This bot only re-processes
                // that content. Browser/API are fallbacks for rows that have none.
                // Priority order:
                //   1. Pre-supplied atsText/description from discovery phase
                //   2. Structured discovery fields (title + company + skills)
                //   3. Native JSON API (Lever, Greenhouse, Ashby, SmartRecruiters)
                //   4. ATS-specific Playwright adapter (Workday, Oracle, iCIMS, etc.)
                //   5. Generic Playwright scrape
                //   6. Aggregator text fallback
                // ─────────────────────────────────────────────────────────

                // Always recheck liveness here: discovery's native-API path
                // trusts cached ATS JSON and does not perform a HEAD request,
                // so a listing can go stale between the two stages.
                const liveness = await isJobLive(job.applyLink);
                if (liveness === 'DEAD') {
                    console.log(`[DEAD] ${job.applyLink} — skipping`);
                    failureList.push({ url: job.applyLink, reason: 'Dead link (404)' });
                    await saveState(job.applyLink, 'REJECTED');
                    if (job._supabaseId) await deleteDiscoveredJob(job._supabaseId);
                    continue;
                }

                let atsContent: { title: string; text: string; html: string; externalApplyUrl?: string | null } = { title: '', text: '', html: '', externalApplyUrl: null };
                let nativeData = null;

                // Priority 1: Pre-supplied ATS text from discovery.
                // Only trust discovery text over the ATS adapters when it is genuinely rich AND
                // the row already knows its company. A thin (51-500 char) or company-less discovery
                // listing used to short-circuit the adapter dispatch entirely, so structured
                // company/location from the plugins never filled — the main source of blank fields.
                const discoveryTextLength = Math.max((job.atsText || '').length, (job.description || '').length);
                if (discoveryTextLength > 500 && job.company) {
                    atsContent.text = job.atsText || job.description || '';
                    atsContent.title = job.title || '';
                    console.log(`[Discovery Content] ${atsContent.text.length} chars. Skipping browser + native API.`);
                } else if (job.title && job.company && ((job.skills && job.skills.length > 0) || (job.source || '').toLowerCase().includes('getro') || (job.source || '').toLowerCase().includes('consider') || (job.source || '').toLowerCase().includes('vc'))) {
                    // Priority 2: Direct structured discovery
                    atsContent.text = job.description || job.title;
                    atsContent.title = job.title;
                    console.log(`[Structured Discovery] ${job.title} @ ${job.company}. Skipping Playwright.`);
                } else {
                    // Priority 3: Native ATS JSON API (Greenhouse, Lever, Ashby, SmartRecruiters)
                    const companySlug = GREENHOUSE_COMPANY_TO_SLUG.get((job.company || '').toLowerCase().trim())
                        ?? CANONICAL_COMPANIES.get((job.company || '').toLowerCase().trim())?.slug;

                    nativeData = await extractNativeAtsData(job.applyLink, source, undefined, companySlug);

                    if (nativeData?.text === '{"error":"Job not found"}' || nativeData?.title === 'Job not found') {
                        console.log(`[DEAD] Native ATS API returned not found — skipping`);
                        failureList.push({ url: job.applyLink, reason: 'Native ATS API - Job not found' });
                        await saveState(job.applyLink, 'REJECTED');
                        if (job._supabaseId) await deleteDiscoveredJob(job._supabaseId);
                        continue;
                    }

                    if (nativeData && (nativeData.html.length > 200 || nativeData.text.length > 200 || nativeData.title)) {
                        atsContent = { title: nativeData.title, text: nativeData.text, html: nativeData.html };
                        console.log(`[Native ATS API] ${source || 'detected'}: ${atsContent.text.length} chars.`);
                    } else {
                        // Priority 4/5: Playwright browser fallback
                        let page = null;
                        try {
                            page = await context.newPage();
                            await applyStealth(page);

                            nativeData = await extractNativeAtsData(job.applyLink, source, page, companySlug);

                            if (nativeData && (nativeData.html.length > 200 || nativeData.text.length > 200 || nativeData.title)) {
                                atsContent = { title: nativeData.title, text: nativeData.text, html: nativeData.html };
                                console.log(`[ATS Adapter] ${source || 'detected'}: ${atsContent.text.length} chars.`);
                            } else {
                                atsContent = await extractAtsContent(page, job.applyLink);
                                const blocked = isBotOrError(atsContent.text, atsContent.title);
                                if (blocked || atsContent.text.length < 600) {
                                    console.log(`Generic scrape thin/blocked (${atsContent.text.length} chars).`);
                                    atsContent.title = job.aggregatorTitle || job.title || '';
                                    // Fix A floor: thin-discovery rows skipped Priority 1, so keep whatever
                                    // description discovery captured instead of dropping it on a thin scrape.
                                    const discoveryText = job.atsText || job.description || '';
                                    if (discoveryText.length > atsContent.text.length) {
                                        atsContent.text = discoveryText;
                                    }
                                } else {
                                    console.log(`Generic Playwright succeeded (${atsContent.text.length} chars).`);
                                }
                            }
                        } catch (pageErr) {
                            console.error(`[WARNING] Playwright failed: ${(pageErr as Error).message}`);
                            atsContent.title = job.aggregatorTitle || job.title || '';
                        } finally {
                            if (page) await page.close();
                        }
                    }
                }

                const rawText = atsContent.text || '';
                const textForLlm = trimForLlm(rawText);

                // Fix C: an adapter can return a valid structured job with a short description.
                // Don't drop it when the structured identity (title + company/locations) is present.
                const hasStructuredNativeIdentity = !!nativeData?.title &&
                    (!!nativeData?.company || (nativeData?.locations?.length ?? 0) > 0);
                if (!textForLlm || textForLlm.length < 50) {
                    if ((job.title && job.company && job.applyLink) || hasStructuredNativeIdentity) {
                        console.log(`[Structured Metadata] Proceeding for ${nativeData?.title || job.title} @ ${nativeData?.company || job.company}`);
                    } else {
                        console.error('Insufficient job description text obtained.');
                        failureList.push({ url: job.applyLink, reason: 'Insufficient page text extracted' });
                        await saveState(job.applyLink, 'FAILED');
                        if (job._supabaseId) await deleteDiscoveredJob(job._supabaseId);
                        continue;
                    }
                }

                // ─────────────────────────────────────────────────────────
                // STEP 2: DETERMINISTIC FIELD MAPPING
                // Native ATS data + Rule Engine → build job object
                // No LLM at this stage.
                // ─────────────────────────────────────────────────────────

                // 2a0. Title demux: split polluted titles like
                //   "Intern at Infosys — Bangalore Urban, Karnataka, India"
                //   "Junior Developer - EPM - Datavail Career Site"
                // into clean title + company + location (deterministic regex tiers).
                const rawTitleForDemux = nativeData?.title || atsContent.title || job.title || '';
                const demuxed = demuxJobTitle(rawTitleForDemux);
                const finalTitle = demuxed.title || rawTitleForDemux;
                const demuxedCompany = demuxed.company || extractCompanyFromUrl(job.applyLink) || '';
                const demuxedLocation = demuxed.location ? [demuxed.location] : [];

                // 2a. Rule engine: title → type, experience, workMode
                const rules = applyRuleEngine({
                    title: finalTitle,
                    department: nativeData?.department,
                    description: textForLlm,
                    location: nativeData?.locations.join(', ') || demuxed.location || '',
                    employmentType: nativeData?.employmentType,
                });

                let parsedLocation: string[] = [];
                if (job.location) {
                    let rawLocations: string[] = [];
                    if (job.location.startsWith('[')) {
                        try {
                            const parsed = JSON.parse(job.location);
                            rawLocations = Array.isArray(parsed) ? parsed.map(String) : [job.location];
                        } catch { rawLocations = [job.location]; }
                    } else {
                        rawLocations = [job.location];
                    }
                    parsedLocation = cleanAndResolveLocations(rawLocations).locations;
                }
                const dbLocations = parsedLocation.length > 0 ? parsedLocation : (job.locationCity ? [job.locationCity] : []);
                const dbSalary = job.salaryMin ? `${job.salaryCurrency || 'INR'} ${job.salaryMin}${job.salaryMax ? '-' + job.salaryMax : ''} / ${job.salaryInterval || 'year'}` : '';
                const dbWorkMode = job.workFromHomeType ? (job.workFromHomeType.toUpperCase().includes('REMOTE') ? 'REMOTE' : job.workFromHomeType.toUpperCase().includes('HYBRID') ? 'HYBRID' : 'ONSITE') : (job.isRemote ? 'REMOTE' : null);

                const extractedExp = extractExperience(textForLlm);
                const extractedSal = extractSalary(textForLlm);
                const pluginSalary = extractedSal ? `${extractedSal.currency || 'INR'} ${extractedSal.minSalary || ''}${extractedSal.maxSalary ? '-' + extractedSal.maxSalary : ''} / ${extractedSal.interval || 'year'}` : '';

                // 2b. Build job from native structured data + local pipeline.db enriched data + rules
                // Track whether data came from a Native/ATS API or was pre-supplied
                const isNativeAtsData = !!nativeData;

                // `sourceType === 'AGGREGATOR'` used to be a walk-in signal. It
                // is not one: an aggregator republishes ordinary postings too,
                // so that clause classified a large share of normal jobs as
                // walk-ins, which then got a venue, a reporting time and a
                // document checklist they do not have. Walk-in now requires an
                // actual walk-in signal.
                const hasWalkInVenue = Boolean(
                    job.venueAddress || job.walkInDetails?.venueAddress
                );
                const isWalkIn = rules.type === 'WALKIN' ||
                                 job.type === 'WALKIN' ||
                                 !!job.walkInDetails ||
                                 hasWalkInVenue ||
                                 /walk[\s-]*in/i.test(job.title || '') ||
                                 /walk[\s-]*in/i.test(nativeData?.title || atsContent.title || '') ||
                                 (job.source || '').toLowerCase().includes('walkin');

                let jobCompany = nativeData?.company || job.company || '';
                if (!jobCompany || /^(corporate\s*walk\s*in|freshers?|ar\s*voice\s*freshers?|job\s*opportunity|walk\s*in)$/i.test(jobCompany)) {
                    const rawTitle = rawTitleForDemux;
                    const compMatch = rawTitle.match(/^([^|–—\-]+?)(?:\s+(?:Walk\s*in|Walkin|Recruitment|Off\s*Campus|Hiring|Drive|for\s+Freshers))/i) ||
                                      rawTitle.match(/(?:at|for|by)\s+([^|–—\-]+)/i);
                    if (compMatch && compMatch[1].trim().length > 1) {
                        const cleaned = compMatch[1].trim().replace(/^(New|Latest|Direct)\s+/i, '');
                        if (!/^(walk\s*in|freshers?)$/i.test(cleaned)) {
                            jobCompany = cleaned;
                        }
                    }
                }
                // Final fallback: demux-extracted company ("... at Infosys") or URL host
                if (!jobCompany) {
                    jobCompany = demuxedCompany;
                }

                const walkInDetails = isWalkIn ? (job.walkInDetails || {
                    // No invented venue. The old default was the literal string
                    // 'Hyderabad', which meant an unparsed drive was published
                    // as if it happened in Hyderabad regardless of its real
                    // location, and poisoned both the city page and the map.
                    // `DriveDetails.venueAddress` is non-nullable, so an empty
                    // string is the honest value when the source omitted it.
                    venueAddress: job.venueAddress || '',
                    dateRange: job.walkinDate || job.dateRange || 'Active Walk-in',
                    timeRange: job.walkinTime || job.timeRange || '10:00 AM - 1:00 PM',
                    reportingTime: job.reportingTime || '9:30 AM',
                    contactPerson: job.contactPerson || '',
                    contactPhone: job.contactPhone || '',
                    requiredDocuments: job.requiredDocs ? (typeof job.requiredDocs === 'string' ? JSON.parse(job.requiredDocs) : job.requiredDocs) : [
                        'Updated Resume (2 Copies)',
                        'Government Photo ID (Aadhaar / PAN / Passport)',
                        'Passport Size Photographs (2)',
                        'Academic Marksheets / Degree Certificates'
                    ]
                }) : null;

                // Prefer an explicit city, then a recognised city mentioned in
                // the venue text, then whatever location text we already parsed.
                // Falling back to 'Hyderabad' here stamped every drive in India
                // with Hyderabad.
                const CITY_PATTERN = /\b(Hyderabad|Secunderabad|Bengaluru|Bangalore|Mumbai|Pune|Delhi|Noida|Gurugram|Gurgaon|Chennai|Kolkata|Ahmedabad|Surat|Jaipur|Lucknow|Nagpur|Indore|Bhopal|Patna|Kochi|Coimbatore|Madurai|Visakhapatnam|Vijayawada|Mysuru|Mysore|Chandigarh|Ludhiana|Bhubaneswar|Guwahati|Trivandrum|Thiruvananthapuram|Goa|Ranchi|Dehradun)\b/i;
                const venueCity = walkInDetails?.venueAddress?.match(CITY_PATTERN)?.[1] || '';
                const walkInCity = job.city
                    || job.locationCity
                    || (walkInDetails?.venueAddress
                        ? (venueCity || dbLocations[0] || demuxedLocation?.[0] || '')
                        : (dbLocations[0] || demuxedLocation?.[0] || ''));
                const initialLocations = isWalkIn ? [walkInCity] : ((nativeData?.locations && nativeData.locations.length > 0) ? nativeData.locations : (dbLocations.length > 0 ? dbLocations : demuxedLocation));
                const initialWorkMode = isWalkIn ? 'ONSITE' : (nativeData?.workplaceType ?? dbWorkMode ?? rules.workMode ?? null);
                const initialType = isWalkIn ? 'WALKIN' : (rules.type ?? 'JOB');

                let expMin = nativeData?.experienceMin ?? (typeof job.experienceYears === 'number' ? job.experienceYears : (rules.experienceMin ?? extractedExp?.minExperienceYears ?? 0));
                let expMax = nativeData?.experienceMax ?? (typeof job.experienceYears === 'number' ? job.experienceYears + 2 : (rules.experienceMax ?? extractedExp?.maxExperienceYears ?? (isWalkIn ? 1 : 0)));
                if (isWalkIn) {
                    expMin = Math.min(1, expMin || 0);
                    expMax = Math.min(2, Math.max(expMin, expMax || 1));
                }

                const nativeJob: Record<string, unknown> = {
                    type: initialType,
                    title: finalTitle,
                    company: jobCompany,
                    companyId: job.companyId || job.company_id || null,
                    companyWebsite: job.companyUrl || job.companyWebsite || '',
                    companyLogoUrl: job.companyLogo || job.companyLogoUrl || '',
                    applyLink: nativeData?.applyLink || atsContent.externalApplyUrl || job.applyLink,
                    sourceLink: job.sourceLink || job.source_url || job.aggregatorUrl || job.jobUrlDirect || job.applyLink,
                    locations: initialLocations,
                    requiredSkills: (nativeData?.nativeSkills && nativeData.nativeSkills.length > 0) ? nativeData.nativeSkills : (Array.isArray(job.skills) ? job.skills : []),
                    workMode: initialWorkMode,
                    descriptionSource: isNativeAtsData ? 'API' : (atsContent.text ? 'HTML' : 'NONE'),
                    experienceMin: expMin,
                    experienceMax: expMax,
                    employmentType: rules.employmentType || nativeData?.employmentType || job.employmentType || (isWalkIn ? 'Full Time' : ''),
                    salaryRange: nativeData?.salaryRange || dbSalary || pluginSalary || '',
                    allowedPassoutYears: rules.inferredBatches ?? (job.batchYear ? [parseInt(job.batchYear, 10)].filter(n => !isNaN(n)) : []),
                    allowedDegrees: nativeData?.allowedDegrees ?? (job.degree ? [job.degree] : []),
                    allowedCourses: nativeData?.allowedCourses ?? [],
                    incentives: nativeData?.incentives ?? '',
                    selectionProcess: nativeData?.selectionProcess ?? (isWalkIn ? 'Direct In-person Interview & Technical Discussion' : ''),
                    jobFunction: job.jobFunction || job.department || null,
                    description: nativeData?.text || atsContent.text || job.atsText || textForLlm,
                    walkInDetails: walkInDetails,
                    venueAddress: walkInDetails?.venueAddress || job.venueAddress || '',
                    dateRange: walkInDetails?.dateRange || job.walkinDate || '',
                    timeRange: walkInDetails?.timeRange || job.walkinTime || '',
                    reportingTime: walkInDetails?.reportingTime || job.reportingTime || '',
                    contactPerson: walkInDetails?.contactPerson || job.contactPerson || '',
                    contactPhone: walkInDetails?.contactPhone || job.contactPhone || '',
                    requiredDocuments: walkInDetails?.requiredDocuments || [],
                };

                // 2c. CDN matcher: fill remaining fields using CDN JSON data
                //     Runs BEFORE LLM to reduce tokens spent.
                const cdnMatch = matchFromCdn(textForLlm, nativeJob.locations as string[]);

                if (!(nativeJob.requiredSkills as string[]).length && cdnMatch.requiredSkills.length)
                    nativeJob.requiredSkills = cdnMatch.requiredSkills;
                if (!(nativeJob.allowedDegrees as string[]).length && cdnMatch.allowedDegrees.length)
                    nativeJob.allowedDegrees = cdnMatch.allowedDegrees;
                if (!(nativeJob.allowedCourses as string[]).length && cdnMatch.allowedCourses.length)
                    nativeJob.allowedCourses = cdnMatch.allowedCourses;
                if (!(nativeJob.allowedPassoutYears as number[]).length && cdnMatch.allowedPassoutYears.length)
                    nativeJob.allowedPassoutYears = cdnMatch.allowedPassoutYears;
                if (!nativeJob.salaryRange && cdnMatch.salaryRange)
                    nativeJob.salaryRange = cdnMatch.salaryRange;
                if (!isWalkIn) {
                    if (!nativeJob.workMode && cdnMatch.workMode)
                        nativeJob.workMode = cdnMatch.workMode;
                    if ((nativeJob.experienceMin === undefined || nativeJob.experienceMin === 0) && cdnMatch.experienceMin !== undefined)
                        nativeJob.experienceMin = cdnMatch.experienceMin;
                    if ((nativeJob.experienceMax === undefined || nativeJob.experienceMax === 0) && cdnMatch.experienceMax !== undefined)
                        nativeJob.experienceMax = cdnMatch.experienceMax;
                    // Overwrite native locations with the fully cleaned CDN locations for non-walkin jobs
                    if (cdnMatch.locations.length > 0) {
                        nativeJob.locations = cdnMatch.locations;
                    }
                }

                // Identify what's still missing after CDN matching (for logging)
                const missingFields: string[] = [];
                if (!(nativeJob.requiredSkills as string[]).length) missingFields.push('requiredSkills');
                
                // Only ask the LLM for salary/incentives if we are truly lacking data or it's a raw page scrape.
                // If it's a native ATS JSON job, it's a massive waste of LLM quota to ask for optional fields.
                if (nativeJob.descriptionSource !== 'API') {
                    if (!nativeJob.salaryRange) missingFields.push('salaryRange');
                    if (!nativeJob.incentives) missingFields.push('incentives');
                    if (!nativeJob.selectionProcess) missingFields.push('selectionProcess');
                }

                console.log(`CDN match done. Missing ${missingFields.length} fields: [${missingFields.join(', ')}]`);

                // No LLM enrichment — plugins + CDN matcher are the source of truth.

                // ─────────────────────────────────────────────────────────
                // STEP 4: VALIDATE + NORMALIZE
                // ─────────────────────────────────────────────────────────
                let extracted: ExtractedJob | null = null;
                try {
                    extracted = jobSchema.parse(normalizeRawJson(nativeJob));
                } catch (parseErr) {
                    console.warn('Zod validation failed:', (parseErr as Error).message);
                    failureList.push({ url: job.applyLink, reason: 'Zod validation failed' });
                    if (job._supabaseId) await deleteDiscoveredJob(job._supabaseId);
                    continue;
                }

                extracted = postProcessNormalize(extracted, textForLlm);



                // India/Remote filter
                if (extracted.structuredLocations && extracted.structuredLocations.length > 0) {
                    const hasIndia = extracted.structuredLocations.some(
                        (loc) => loc.country === 'IN' || loc.name.toLowerCase() === 'pan india'
                    );
                    const hasRemote = extracted.structuredLocations.some(
                        (loc) => loc.type === 'remote'
                    );
                    // Any unmapped fallback string (e.g. "Austin, TX", "Hybrid") is considered foreign
                    const hasForeign = extracted.structuredLocations.some(
                        (loc) => !loc.country && loc.type !== 'remote' && loc.name.toLowerCase() !== 'pan india'
                    );

                    // Accept if it explicitly has an Indian location.
                    // If no Indian location, but has Remote, accept ONLY if it doesn't have an explicit foreign location.
                    const ok = hasIndia || (hasRemote && !hasForeign);

                    if (!ok) {
                        console.log(`[FILTER] International job skipped: ${JSON.stringify(extracted.structuredLocations)}`);
                        failureList.push({ url: job.applyLink, reason: 'International/unsupported location' });
                        if (job._supabaseId) await deleteDiscoveredJob(job._supabaseId);
                        continue;
                    }
                }

                // Fresher-only gate: strictly 0-1 year experience
                const minExp = extracted.experienceMin ?? 0;
                const maxExp = extracted.experienceMax ?? minExp;
                if (minExp > 1 || (minExp >= 1 && maxExp > 1) || maxExp > 2) {
                    console.log(`[FILTER] Non-fresher skipped: experience=${minExp}-${maxExp} yr`);
                    failureList.push({ url: job.applyLink, reason: `Non-fresher (experience=${minExp}-${maxExp} yr)` });
                    if (job._supabaseId) await deleteDiscoveredJob(job._supabaseId);
                    continue;
                }

                // Domain scorer gate
                const { scoreJobDescription } = await import('@fresherflow/utils');
                const scoreResult = scoreJobDescription(extracted.title || '', extracted.description || '');
                if (scoreResult.verdict === 'REJECT') {
                    console.log(`[FILTER] Domain Scorer rejected: ${scoreResult.metadata.blockingRule || 'Low Score'}`);
                    failureList.push({ url: job.applyLink, reason: `Domain Scorer rejected: ${scoreResult.metadata.blockingRule || 'Low Score'}` });
                    if (job._supabaseId) await deleteDiscoveredJob(job._supabaseId);
                    continue;
                }

                console.log('Job extracted:', {
                    title: extracted.title,
                    company: extracted.company,
                    type: extracted.type,
                    category: extracted.category,
                    employmentTypes: extracted.employmentTypes,
                    recruitmentMethod: extracted.recruitmentMethod,
                    skills: extracted.requiredSkills.slice(0, 5),
                    locations: extracted.locations,
                    workMode: extracted.workMode,
                    exp: `${extracted.experienceMin}-${extracted.experienceMax}yr`,
                });

                const { website, logoUrl } = resolveCompanyWebsiteAndLogo(extracted.company, extracted.applyLink, extracted.companyWebsite);
                extracted.companyWebsite = website || extracted.companyWebsite;
                extracted.companyLogoUrl = logoUrl || extracted.companyLogoUrl;

                allExtracted.push(extracted);
                
                if (ENABLE_API_UPLOAD) {
                    const sourceUrl = job.sourceLink || job.source_url || job.aggregatorUrl || job.jobUrlDirect || extracted.sourceLink || extracted.applyLink;
                    const apiSuccess = await saveJobToSupabase(extracted, sourceUrl, extracted.applyLink);
                    if (apiSuccess) {
                        successList.push({ title: extracted.title, company: extracted.company, url: extracted.applyLink });
                        await saveState(job.applyLink, 'PROCESSED');
                        if (job._supabaseId) await markDiscoveredJobStatus(job._supabaseId, 'PROCESSED');
                    } else {
                        failureList.push({ url: job.applyLink, reason: 'Supabase API insert rejected' });
                        await saveState(job.applyLink, 'FAILED');
                        if (job._supabaseId) await deleteDiscoveredJob(job._supabaseId);
                    }
                } else {
                    console.log('Dry-run: skipping API upload.');
                    successList.push({ title: extracted.title, company: extracted.company, url: job.applyLink });
                    await saveState(job.applyLink, 'PROCESSED');
                    if (job._supabaseId) await markDiscoveredJobStatus(job._supabaseId, 'PROCESSED');
                }

            } catch (jobErr) {
                console.error(`[CRITICAL] Error processing ${job.applyLink}:`, jobErr);
                failureList.push({ url: job.applyLink, reason: `Crash: ${(jobErr as Error).message}` });
                await saveState(job.applyLink, 'FAILED');
                if (job._supabaseId) await deleteDiscoveredJob(job._supabaseId);
            }

            // Pacing is configurable but stays on by default so a batch never
            // hammers upstream ATS endpoints; set PROCESSOR_JOB_DELAY_MS=0 to
            // disable it for local dry runs.
            const nextJobIndex = i + 1;
            if (nextJobIndex < jobs.length && nextJobIndex % batchSize === 0) {
                console.log(`\n[BATCH COOLDOWN] Waiting ${batchDelay}s...`);
                await new Promise(r => setTimeout(r, batchDelay * 1000));
            } else if (JOB_DELAY_MS > 0 && i < jobs.length - 1) {
                await new Promise(r => setTimeout(r, JOB_DELAY_MS));
            }
        }
    } finally {
        await browser.close();
        // Flush anything added since the last batch flush.
        await saveProcessedUrls(processedUrls, statePath);
    }

    console.log(`\n=== Done === Success: ${successList.length} | Failures: ${failureList.length}`);

    // GitHub Actions summary
    if (env.GITHUB_STEP_SUMMARY) {
        let summary = `# ⚙️ Job Processing Bot Results\n\n`;
        summary += `| Metric | Value |\n`;
        summary += `|---|---|\n`;
        summary += `| **Total Input Candidates** | **${jobs.length}** |\n`;
        summary += `| **✅ Successfully Processed & Saved** | **${successList.length}** |\n`;
        summary += `| **❌ Processing Failures** | ${failureList.length} |\n\n`;

        if (successList.length > 0) {
            summary += `## 🎯 Successfully Processed Jobs (${successList.length})\n\n`;
            summary += `| # | Role Title | Company | Status | Apply Link |\n`;
            summary += `|---|---|---|---|---|\n`;
            successList.forEach((s, idx) => {
                const title = (s.title || 'Job Opportunity').replace(/\|/g, '&#124;');
                const company = (s.company || 'Company').replace(/\|/g, '&#124;');
                summary += `| ${idx + 1} | ${title} | ${company} | ✅ Saved to DB | [Apply Link](${s.url}) |\n`;
            });
            summary += `\n`;
        }

        if (failureList.length > 0) {
            summary += `## ⚠️ Failures (${failureList.length})\n\n`;
            summary += `| # | URL | Failure Reason |\n`;
            summary += `|---|---|---|\n`;
            failureList.forEach((f, idx) => {
                summary += `| ${idx + 1} | [Job URL](${f.url}) | \`${f.reason}\` |\n`;
            });
            summary += `\n`;
        }

        await fs.appendFile(env.GITHUB_STEP_SUMMARY, summary);
    }

    // Save output for local inspection
    const scriptDir = path.dirname(fileURLToPath(import.meta.url));
    const rootDocsPath = path.resolve(scriptDir, '../../docs');
    await fs.mkdir(rootDocsPath, { recursive: true });
    await fs.writeFile(
        path.join(rootDocsPath, 'parsed_jobs_output.json'),
        JSON.stringify(allExtracted, null, 2),
        'utf8'
    );

}

run().then(() => {
    console.log('Process completed safely. Exiting.');
    process.exit(0);
}).catch((err) => {
    console.error(err);
    process.exit(1);
});
