import { Job, UnrecoverableError } from 'bullmq';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { prisma } from '@fresherflow/database';
import { env, formatLocationText, getR2CdnBaseUrl, logger, slugify } from '@fresherflow/utils';
import { companyCard, jobCard, ogCardKey } from '@fresherflow/og';
import { getOgBrandAssets, renderOgPng } from '@fresherflow/og/render';
import type { OgRenderJobData } from '../index';

let _s3: S3Client | null = null;

function getS3Client(): S3Client | null {
    if (!env.R2_ENDPOINT || !env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY) return null;
    if (!_s3) {
        _s3 = new S3Client({
            region: 'auto',
            endpoint: env.R2_ENDPOINT,
            credentials: {
                accessKeyId: env.R2_ACCESS_KEY_ID,
                secretAccessKey: env.R2_SECRET_ACCESS_KEY,
            },
        });
    }
    return _s3;
}

type OpportunityCardRow = {
    id: string;
    title: string;
    company: string;
    companyLogoUrl: string | null;
    locations: string[];
    employmentTypes: string[];
    recruitmentMethod: string | null;
    sector: string;
    allowedPassoutYears: number[];
};

/**
 * The host shown in the card footer, taken from the configured public origin.
 * No hardcoded domain: an unset origin yields no footer host rather than
 * printing a URL that may not be the one this deployment serves.
 */
function siteHost(): string {
    const raw = env.PUBLIC_SITE_URL || env.PUBLIC_WEB_URL || env.FRONTEND_URL || '';
    try {
        return new URL(raw).hostname;
    } catch {
        return '';
    }
}

async function uploadPng(key: string, png: Buffer): Promise<void> {
    const s3 = getS3Client();
    if (!s3 || !env.R2_BUCKET_NAME) {
        throw new Error('R2 is not configured');
    }

    await s3.send(new PutObjectCommand({
        Bucket: env.R2_BUCKET_NAME,
        Key: key,
        Body: png,
        ContentType: 'image/png',
        // Short, not immutable: the key is stable and overwritten on edit, so a
        // year-long cache would only pin a stale card. Social crawlers keep their
        // own copy for days anyway, so 5 minutes costs nothing and removes the
        // need to version the URL.
        CacheControl: 'public, max-age=300, stale-while-revalidate=3600',
    }));
}

/**
 * Fetch a company logo and inline it as a data URI. satori fetches every remote
 * `<img src>`; inlining removes a network dependency from the render.
 */
async function fetchLogoDataUrl(logoUrl: string): Promise<string | null> {
    try {
        let finalLogoUrl = logoUrl;
        try {
            const parsed = new URL(finalLogoUrl);
            const host = parsed.hostname.toLowerCase();
            if (host === 'logo.clearbit.com' || host.endsWith('.clearbit.com')) {
                const parts = parsed.pathname.split('/');
                const domain = parts[parts.length - 1];
                if (domain) finalLogoUrl = `https://www.google.com/s2/favicons?domain=${domain}&sz=128`;
            }
        } catch {
            // Keep the original URL when it does not parse; fetch will fail safely.
        }

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 2000);
        const res = await fetch(finalLogoUrl, { signal: controller.signal });
        clearTimeout(timer);
        if (!res.ok) return null;

        const contentType = res.headers.get('content-type') || 'image/png';
        const buf = await res.arrayBuffer();
        if (buf.byteLength < 50) return null;
        return `data:${contentType.split(';')[0]};base64,${Buffer.from(new Uint8Array(buf)).toString('base64')}`;
    } catch {
        return null;
    }
}

function isCampusDrive(row: Pick<OpportunityCardRow, 'title'>): boolean {
    const title = (row.title || '').toLowerCase();
    return title.includes('nqt') || title.includes('campus drive');
}

function jobCardType(row: OpportunityCardRow): string {
    if (row.sector === 'GOVERNMENT') return 'GOVT';
    if (row.recruitmentMethod === 'WALK_IN') return 'WALKIN';
    if (row.employmentTypes.includes('INTERNSHIP')) return 'INTERNSHIP';
    if (isCampusDrive(row)) return 'CAMPUS';
    return 'JOB';
}

function batchLabel(years: number[]): string | null {
    const values = (years ?? []).filter((year) => Number.isFinite(year)).sort((a, b) => a - b);
    if (values.length === 0) return null;
    return values.length === 1
        ? `${values[0]} Batch`
        : `${values[0]}\u2013${values[values.length - 1]} Batch`;
}

async function renderJobCard(id: string): Promise<string | null> {
    const opportunity = await prisma.opportunity.findUnique({
        where: { id },
        select: {
            id: true,
            title: true,
            company: true,
            companyLogoUrl: true,
            locations: true,
            employmentTypes: true,
            recruitmentMethod: true,
            sector: true,
            allowedPassoutYears: true,
        },
    });
    if (!opportunity) throw new UnrecoverableError(`Opportunity ${id} not found`);

    const [{ logo }, companyLogo] = await Promise.all([
        getOgBrandAssets(),
        opportunity.companyLogoUrl ? fetchLogoDataUrl(opportunity.companyLogoUrl) : Promise.resolve(null),
    ]);

    const png = await renderOgPng(jobCard({
        logo,
        host: siteHost(),
        company: opportunity.company || 'Company',
        title: opportunity.title || 'Open role',
        type: jobCardType(opportunity),
        location: formatLocationText(opportunity.locations, { max: 1 }) || null,
        batch: batchLabel(opportunity.allowedPassoutYears),
        companyLogo,
    }));

    const key = ogCardKey({ kind: 'job', id: opportunity.id });
    await uploadPng(key, png);
    return key;
}

async function renderCompanyCard(company: string): Promise<string | null> {
    if (!company) return null;

    const rows = await prisma.opportunity.findMany({
        where: { company, status: 'PUBLISHED' },
        select: { locations: true, companyLogoUrl: true },
        orderBy: { updatedAt: 'desc' },
        take: 100,
    });
    if (rows.length === 0) return null;

    const counts = new Map<string, number>();
    for (const row of rows) {
        for (const location of row.locations ?? []) {
            const value = location.trim();
            if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
        }
    }
    const locations = [...counts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 3)
        .map(([location]) => location);

    const slug = slugify(company);
    if (!slug) return null;

    const logoUrl = rows.find((row) => row.companyLogoUrl)?.companyLogoUrl ?? null;
    const [{ logo }, companyLogo] = await Promise.all([
        getOgBrandAssets(),
        logoUrl ? fetchLogoDataUrl(logoUrl) : Promise.resolve(null),
    ]);

    const png = await renderOgPng(companyCard({
        logo,
        host: siteHost(),
        company,
        slug,
        locations,
        companyLogo,
    }));

    const key = ogCardKey({ kind: 'company', slug });
    await uploadPng(key, png);
    return key;
}

/**
 * Render one OG card. The job payload carries only an id; the row is read here,
 * so a job can never render data that was stale at enqueue time.
 */
export async function processOgRenderJob(job: Job<OgRenderJobData>): Promise<void> {
    const { kind, id } = job.data ?? ({} as OgRenderJobData);
    if (!kind || !id) throw new UnrecoverableError('og-render job requires { kind, id }');

    if (!getS3Client() || !env.R2_BUCKET_NAME) {
        logger.warn('[og-render] R2 not configured; skipping card', { kind, id });
        return;
    }

    const key = kind === 'job' ? await renderJobCard(id) : await renderCompanyCard(id);
    if (!key) {
        logger.info('[og-render] Nothing to render', { kind, id });
        return;
    }

    logger.info('[og-render] Uploaded OG card', { kind, id, url: `${getR2CdnBaseUrl()}/${key}` });
}
