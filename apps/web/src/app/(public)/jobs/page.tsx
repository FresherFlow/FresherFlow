import { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { toOpportunityCardDTO, type Opportunity, type OpportunityCardDTO } from '@fresherflow/types';
import JobsPageClient from '@/features/jobs/components/JobsPageClient';
import { Skeleton } from '@/ui/Skeleton';
import { fetchCompaniesMetadata, fetchFeedIndex } from '@/lib/api/feedServer';
import { FEED_PAGE_SIZE } from '@/lib/utils/feedPageSize';
import { filterOpportunities } from '@/features/jobs/utils/filterOpportunities';
import { getOpportunityPathFromItem } from '@/features/jobs/domain/opportunityPath';
import { buildCompanyFollowMap } from '@/features/companies/utils/companyDirectory';
import { startRouteTrace } from '@/lib/routeMetrics';
import { formatJobFeedTitle } from '@/features/jobs/utils/formatJobFeedTitle';
import { parseOpportunityLocation } from '@/features/jobs/domain/opportunityDisplay';
import { isCampusDriveOpportunity } from '@/features/jobs/domain/driveTimeline';
import { isGovernmentOpportunity } from '@/features/jobs/utils/walkinMapUtils';
import {
    formatPassoutYears,
    getJobTypeLabel,
    getPostedLabel,
    getSalaryLabel,
    reorderSkillsBySearch,
    resolvePassoutYears,
} from '@/features/jobs/components/JobCard/jobCardUtils';
import MagnifyingGlassIcon from '@heroicons/react/24/outline/MagnifyingGlassIcon';
import MapPinIcon from '@heroicons/react/24/outline/MapPinIcon';
import type { FeedOpportunityRow } from '@fresherflow/types';

// No timer, by design — see `lib/api/feedCache.ts` for the full policy.
// Freshness arrives when the API says so: a rebuild calls /api/revalidate,
// which marks the feed tags stale, and the next request regenerates this
// page once. A worker sweep re-sends those tags if that call was lost.
// A number here would make every visitor and crawler pay for a full render.
export const revalidate = false;

export const metadata: Metadata = {
    // Generic hub title: /jobs is the unfiltered all-jobs feed. It must NOT
    // claim "Off-Campus" or "Walk-ins" — those words belong to /jobs/browse and
    // /drives/walk-in, and every skill/city/role board lives under /jobs/[slug]
    // with its own generateMetadata. Matching the H1 ("Jobs") keeps this page
    // the parent hub instead of competing with its own children.
    title: 'Fresher Jobs in India | All Latest Job Openings',
    description: 'Browse verified jobs for freshers across India, including full-time roles, off-campus drives, internships and walk-in interviews.',
    alternates: {
        canonical: '/jobs',
    },
    openGraph: {
        title: 'Fresher Jobs in India | All Latest Job Openings',
        description: 'Browse verified jobs for freshers across India, including full-time roles, off-campus drives, internships and walk-in interviews.',
        type: 'website',
        images: [
            {
                url: '/main.png',
                width: 1200,
                height: 630,
                alt: 'Verified fresher jobs on FresherFlow',
            },
        ],
    },
    twitter: {
        card: 'summary_large_image',
        title: 'Fresher Jobs in India | All Latest Job Openings',
        description: 'Browse verified jobs for freshers across India, including full-time roles, off-campus drives, internships and walk-in interviews.',
        images: ['/main.png'],
    },
};

/**
 * The route is statically prerendered and `JobsPageClient` reads
 * `useSearchParams`, so the whole subtree sits behind Suspense and this
 * fallback is what ships in the HTML. It was `null`: until the client bundle
 * hydrated, /jobs served an empty <main>.
 *
 * When the feed has rows the fallback renders those rows as real anchors
 * (DECISIONS W5 crawlability); hydration then replaces them in place with
 * the interactive list. The skeleton shape is kept for the empty case.
 */
function getWorkModeMetaLabel(mode: string | null): string | null {
    if (!mode) return null;
    const normalized = mode.toLowerCase().replace(/_/g, ' ');
    if (normalized === 'in office' || normalized === 'onsite' || normalized === 'in-office') return 'On-site';
    if (normalized === 'hybrid') return 'Hybrid';
    if (normalized === 'remote') return 'Remote';
    return mode.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

const FALLBACK_PILL =
    'inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-md bg-muted px-2 text-xs font-medium text-foreground/80';

/**
 * Geometry clone of the hydrated CategoryPageView header (anonymous,
 * no filters): same fixed heights so the Suspense swap does not push
 * the list down. Controls are inert spans — no tab stops, no handlers.
 */
function FallbackHeader({ total }: { total: number }) {
    return (
        <div className="relative z-30 shrink-0 border-b border-border/50 px-3 md:px-6 pt-2.5 pb-0 space-y-2">
            <div className="flex items-baseline gap-1.5 pb-1 min-w-0 lg:hidden">
                <h1 className="text-lg md:text-xl font-bold text-foreground tracking-tight leading-tight truncate">
                    {formatJobFeedTitle({ type: 'JOB' })}
                </h1>
                <span className="text-sm font-medium text-muted-foreground shrink-0 whitespace-nowrap">
                    {total} jobs
                </span>
            </div>
            <div className="flex items-center gap-2 pb-2">
                <div className="relative flex-1 min-w-0" aria-hidden="true">
                    <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <span className="flex h-9 w-full items-center rounded-xl border border-border bg-card pl-9 pr-4 text-base sm:text-xs text-muted-foreground/60">
                        Search roles, companies, skills...
                    </span>
                </div>
                <div className="relative flex-1 min-w-0" aria-hidden="true">
                    <MapPinIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <span className="flex h-9 w-full items-center rounded-xl border border-border bg-card pl-9 pr-4 text-base sm:text-xs text-muted-foreground/60">
                        City or location
                    </span>
                </div>
                <div className="flex items-center gap-2 shrink-0 ml-auto">
                    <span aria-hidden="true" className="lg:hidden h-9 flex items-center gap-2 px-3 rounded-xl border border-border bg-card text-xs font-bold capitalize tracking-widest shrink-0">
                        Filters
                    </span>
                    <span aria-hidden="true" className="hidden lg:flex" />
                </div>
            </div>
        </div>
    );
}

function JobsShellFallback({ opportunities, total }: { opportunities: OpportunityCardDTO[]; total: number }) {
    // Crawlable first page (DECISIONS W5): JobsPageClient reads
    // useSearchParams, so on a static prerender Next bails out to this
    // Suspense fallback and it is the ONLY list markup in the shipped
    // HTML. Real titles/company text behind real anchors mean curl and
    // crawlers see /jobs/<slug> links without executing JS; hydration
    // then swaps this fallback for the interactive list in place.
    // The markup below mirrors the hydrated list's geometry (header
    // heights, card/row pitch, logo box, action rows) so the swap does
    // not shift the grid. The skeleton remains only for the
    // empty/unavailable-feed case. Desktop morphing uses the same
    // pointer-fine media variant as JobCardResponsive.
    if (!opportunities.length) {
        return (
            <div className="w-full max-w-7xl mx-auto">
                <FallbackHeader total={0} />
                <div className="px-3 md:px-6 pb-2">
                    <div className="grid w-full items-start lg:ff-feed-cols-list lg:ff-reading-col">
                        <div className="min-w-0 pt-3">
                            <div role="status" aria-label="Loading jobs">
                                <div className="overflow-hidden rounded-xl border border-border/60 bg-card">
                                    {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                                        <div key={i} className="flex items-center gap-3 border-b border-border/60 px-4 py-3 last:border-b-0">
                                            <Skeleton variant="action" className="h-10 w-10 shrink-0" />
                                            <div className="min-w-0 flex-1 space-y-1.5">
                                                <Skeleton className="h-3.5 w-2/5" />
                                                <Skeleton className="h-3 w-3/5" />
                                            </div>
                                            <Skeleton className="h-5 w-5 shrink-0" />
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="w-full max-w-7xl mx-auto">
            <FallbackHeader total={total} />
            <div className="px-3 md:px-6 pb-2">
                <div className="grid w-full items-start lg:ff-feed-cols-list lg:ff-reading-col">
                    <div className="min-w-0 pt-3">
                        <nav aria-label="Latest jobs">
                            <ul className="grid grid-cols-1 gap-3 [@media(min-width:64rem)_and_(pointer:fine)]:gap-0 [@media(min-width:64rem)_and_(pointer:fine)]:divide-y [@media(min-width:64rem)_and_(pointer:fine)]:divide-border/60 [@media(min-width:64rem)_and_(pointer:fine)]:rounded-xl [@media(min-width:64rem)_and_(pointer:fine)]:border [@media(min-width:64rem)_and_(pointer:fine)]:border-border-strong [@media(min-width:64rem)_and_(pointer:fine)]:bg-card [@media(min-width:64rem)_and_(pointer:fine)]:overflow-hidden">
                                {opportunities.map((opp) => {
                                    const row = opp as unknown as FeedOpportunityRow;
                                    const isDrive = isCampusDriveOpportunity(row);
                                    const isGovernment = isGovernmentOpportunity(row);
                                    const title = opp.title?.trim() || opp.company?.trim() || 'Untitled listing';
                                    const mobileTitle = row.normalizedRole || title;
                                    const posted = getPostedLabel(row);
                                    const hasStatedLocation = (opp.locations || []).some((entry) => Boolean(entry && entry.trim()));
                                    const shortLabel = isDrive
                                        ? 'PAN India'
                                        : hasStatedLocation
                                          ? parseOpportunityLocation(opp.locations).shortLabel
                                          : '';
                                    const workMode = getWorkModeMetaLabel((row.workMode as string) || null);
                                    const typeLabel = getJobTypeLabel(row, isDrive, isGovernment);
                                    const salaryLabel = getSalaryLabel(row, isGovernment, isDrive);
                                    const batchLabel = formatPassoutYears(resolvePassoutYears(row));
                                    const orderedSkills = reorderSkillsBySearch(row.requiredSkills ?? [], '');
                                    const mobileSkills = orderedSkills.slice(0, 2);
                                    const mobileOverflow = Math.max(0, orderedSkills.length - mobileSkills.length);
                                    const textFacts: { key: string; label: string; icon: boolean }[] = [];
                                    if (shortLabel) textFacts.push({ key: 'location', label: shortLabel, icon: true });
                                    if (workMode) textFacts.push({ key: 'mode', label: workMode, icon: false });
                                    if (posted) textFacts.push({ key: 'posted', label: posted, icon: false });

                                    return (
                                        <li key={opp.id}>
                                            <Link
                                                href={getOpportunityPathFromItem(opp)}
                                                aria-label={title}
                                                className="group relative flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-card p-2.5 text-card-foreground [@media(min-width:64rem)_and_(pointer:fine)]:flex-row [@media(min-width:64rem)_and_(pointer:fine)]:items-center [@media(min-width:64rem)_and_(pointer:fine)]:gap-4 [@media(min-width:64rem)_and_(pointer:fine)]:rounded-none [@media(min-width:64rem)_and_(pointer:fine)]:border-0 [@media(min-width:64rem)_and_(pointer:fine)]:bg-transparent [@media(min-width:64rem)_and_(pointer:fine)]:px-4 [@media(min-width:64rem)_and_(pointer:fine)]:py-4"
                                            >
                                                <div className="flex items-start gap-2 [@media(min-width:64rem)_and_(pointer:fine)]:contents">
                                                    <span aria-hidden="true" className="h-10 w-10 shrink-0 rounded-md bg-muted/60" />
                                                    <div className="min-w-0 flex-1">
                                                        <span
                                                            className="block text-sm font-semibold leading-snug line-clamp-2 [@media(min-width:64rem)_and_(pointer:fine)]:hidden"
                                                            title={mobileTitle}
                                                        >
                                                            {mobileTitle}
                                                        </span>
                                                        <span
                                                            className="hidden truncate text-sm font-semibold [@media(min-width:64rem)_and_(pointer:fine)]:block"
                                                            title={title}
                                                        >
                                                            {title}
                                                        </span>
                                                        {opp.company?.trim() && (
                                                            <span className="mt-0.5 block truncate text-xs text-muted-foreground" title={opp.company} dir="auto">
                                                                {opp.company}
                                                            </span>
                                                        )}
                                                        <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground [@media(min-width:64rem)_and_(pointer:fine)]:hidden">
                                                            {shortLabel && <span className="min-w-0 truncate">{shortLabel}</span>}
                                                            {shortLabel && posted && (
                                                                <span aria-hidden="true" className="shrink-0 text-muted-foreground/50">
                                                                    ·
                                                                </span>
                                                            )}
                                                            {posted && <span className="shrink-0 whitespace-nowrap">{posted}</span>}
                                                        </span>
                                                        <span className="mt-1.5 hidden min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap text-xs text-muted-foreground [@media(min-width:64rem)_and_(pointer:fine)]:flex">
                                                            <span className="inline-flex min-w-0 items-center gap-1.5 overflow-hidden">
                                                                {textFacts.map((fact, index) => (
                                                                    <span key={fact.key} className="inline-flex min-w-0 items-center gap-1.5">
                                                                        {index > 0 && (
                                                                            <span aria-hidden="true" className="shrink-0 text-muted-foreground/50">
                                                                                ·
                                                                            </span>
                                                                        )}
                                                                        {fact.icon && (
                                                                            <MapPinIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                                                        )}
                                                                        <span className="truncate" title={fact.label}>
                                                                            {fact.label}
                                                                        </span>
                                                                    </span>
                                                                ))}
                                                            </span>
                                                            <span className="flex shrink-0 items-center gap-1.5">
                                                                <span className={FALLBACK_PILL}>{typeLabel}</span>
                                                                {salaryLabel && <span className={FALLBACK_PILL}>{salaryLabel}</span>}
                                                                {batchLabel && <span className={FALLBACK_PILL}>Batch {batchLabel}</span>}
                                                            </span>
                                                        </span>
                                                    </div>
                                                    <span
                                                        aria-hidden="true"
                                                        className="h-11 w-11 -my-1.5 -mr-1.5 shrink-0 rounded-lg [@media(min-width:64rem)_and_(pointer:fine)]:hidden"
                                                    />
                                                </div>
                                                <div className="relative z-20 flex min-w-0 items-center gap-1.5 [@media(min-width:64rem)_and_(pointer:fine)]:hidden">
                                                    <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto no-scrollbar">
                                                        {mobileSkills.map((skill) => (
                                                            <span key={skill} className="inline-flex h-6 shrink-0 items-center whitespace-nowrap px-1 text-xs">
                                                                {skill}
                                                            </span>
                                                        ))}
                                                        {mobileOverflow > 0 && (
                                                            <span className="shrink-0 whitespace-nowrap px-1.5 text-xs text-muted-foreground">
                                                                +{mobileOverflow}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <span
                                                        aria-hidden="true"
                                                        className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground"
                                                    >
                                                        Apply
                                                    </span>
                                                </div>
                                                <div className="hidden shrink-0 flex-col items-end gap-1 [@media(min-width:64rem)_and_(pointer:fine)]:flex">
                                                    <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md" />
                                                    {Boolean(opp.applyLink) && (
                                                        <span
                                                            aria-hidden="true"
                                                            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-primary bg-primary px-2.5 text-xs font-semibold text-primary-foreground"
                                                        >
                                                            Apply
                                                        </span>
                                                    )}
                                                </div>
                                            </Link>
                                        </li>
                                    );
                                })}
                            </ul>
                        </nav>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default async function JobsPage() {
    // Prerendered route: this body runs when the page is generated, not on a
    // cached hit, so the sample is a regeneration cost. That is the only CPU
    // this route can spend here — a cache hit never enters this function.
    const trace = startRouteTrace('/jobs');

    // Single page of the bootstrap feed (not the whole thing): the
    // split-view detail pane renders the job description from its list item
    // and never refetches when initialData exists. The remaining feed is
    // hydrated post-paint by useOpportunitiesFeed from the public CDN asset,
    // so this route's HTML no longer dumps the entire dataset into view-source.
    //
    // LOCKS: keep in sync with public/worker CORS + cache policy decisions
    // (docs/work/TASKS.md). The DTO map keeps the payload shape identical to
    // sibling routes and lets the pane fetch a single full detail on demand
    // instead of needing all descriptions inlined.
    // Lightweight feed-index (~565KB raw / ~100KB gzip vs ~2MB bootstrap):
    // card-rendering fields only. Detail pane upgrades descriptions on demand
    // via jobs/{id}.json shards through useOpportunityDetail.
    // Companies metadata is fetched alongside the index so the Following tab can
    // show a followed company's real name, logo and live role count — the same
    // values /companies renders (buildCompanyDirectory). Both fetches are
    // CDN-cached and shared with the companies route, so this is a cache hit in
    // production.
    const [feedIndexData, companiesMetadata] = await Promise.all([
        fetchFeedIndex(),
        fetchCompaniesMetadata(),
    ]);
    const opportunities = feedIndexData?.opportunities || [];
    const companyDirectory = buildCompanyFollowMap(opportunities, companiesMetadata || []);
    // First page only (mirrors CategoryFeedPage: filter -> slice -> DTO),
    // pre-filtered exactly as the client JOB feed shows it before hydration.
    // Serializing the whole index here was the 746 KB HTML payload; the
    // remainder still hydrates post-paint because useOpportunitiesFeed sees
    // initialData.opportunities.length (<= FEED_PAGE_SIZE) < total and walks
    // /api/public/feed via fetchFullFeedOnClient as before.
    const filteredJobs = filterOpportunities(opportunities, {
        showOnlySaved: false,
        savedIds: {},
        type: 'JOB',
        closingSoon: false,
        debouncedSearch: '',
        isLiveOverlay: false,
    });
    // Pre-sort the first page into the client's default order (expired
    // last, then recency) so hydration does not reorder painted rows.
    const firstPageRows = [...filteredJobs]
        .sort((a, b) => {
            const now = Date.now();
            const expA = a.expiresAt ? new Date(a.expiresAt).getTime() : Infinity;
            const expB = b.expiresAt ? new Date(b.expiresAt).getTime() : Infinity;
            if ((expA < now) !== (expB < now)) return expA < now ? 1 : -1;
            const timeA = a.postedAt ? new Date(a.postedAt).getTime() : 0;
            const timeB = b.postedAt ? new Date(b.postedAt).getTime() : 0;
            if (timeB !== timeA) return timeB - timeA;
            return a.id.localeCompare(b.id);
        })
        .slice(0, FEED_PAGE_SIZE)
        .map((opp) => toOpportunityCardDTO(opp as unknown as Opportunity));
    const initialData = firstPageRows.length ? {
        opportunities: firstPageRows,
        total: feedIndexData?.count ?? opportunities.length,
        cachedAt: new Date(feedIndexData?.generatedAt || Date.now()).getTime(),
        partial: false,
    } : null;

    trace.end('200');

    return (
        <Suspense fallback={<JobsShellFallback opportunities={firstPageRows} total={feedIndexData?.count ?? opportunities.length} />}>
            <JobsPageClient initialData={initialData} companyDirectory={companyDirectory} />
        </Suspense>
    );
}
