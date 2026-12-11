import { Metadata } from 'next';
import { permanentRedirect, notFound } from 'next/navigation';
import { startRouteTrace } from '@/lib/routeMetrics';
import { Suspense } from 'react';
import OpportunityDetailClient from '@/features/jobs/components/detail/OpportunityDetailClient';
import GovernmentDetailSkeleton from './_components/GovernmentDetailSkeleton';
import { getOpportunityPath } from '@/features/jobs/domain/opportunityPath';
import { fetchFeedIndex, fetchGovernmentFeed, fetchCompaniesMetadata } from '@/lib/api/feedServer';
import { CompanySlugger } from '@/features/companies/utils/companySlugger';
import { getFeedBadgeLabel, isGovernmentOpportunity } from '@/features/jobs/utils/walkinMapUtils';
import { getRelatedOpportunities } from '@/features/jobs/utils/detailUtils';
import {
    fetchOpportunityForPage,
    generateOpportunityMetadata,
    generateOpportunityJsonLd,
    getExpiryState,
    ExtendedOpportunity
} from '@/features/jobs/domain/opportunitySeo';

// No ISR timer: freshness is the `government-feed`/`opportunity-*` tag bust
// from /api/revalidate. The page is cached and regenerated once per publish.
// connection() on miss paths threw DYNAMIC_SERVER_USAGE inside this ISR path,
// so bogus slugs now notFound() normally.
export const revalidate = false;
export const dynamicParams = true;


const CRAWLER_PATHS = new Set(['wp-admin', 'wp-login.php', 'xmlrpc.php', 'ads.txt', 'phpmyadmin', 'admin.php', 'demo', 'generate', 'blog', 'null', 'undefined', 'login', 'jobs', 'saved', 'tracker']);
function isInvalidSlug(slug: string): boolean {
    const lower = slug.toLowerCase();
    return CRAWLER_PATHS.has(lower) || lower.startsWith('api') || lower.includes('/') || lower.includes('.') || lower.includes('\\');
}

export async function generateStaticParams() {
    try {
        const [feed, feedIndex] = await Promise.all([
            fetchGovernmentFeed(),
            fetchFeedIndex(),
        ]);
        const opps = [
            ...(feed?.opportunities || []),
            ...(feedIndex?.opportunities?.filter(o => isGovernmentOpportunity(o)) || [])
        ];
        const slugs = new Set<string>();
        opps.forEach(opp => {
            const slug = opp.slug || opp.id;
            if (slug) slugs.add(slug);
        });
        return Array.from(slugs).map(slug => ({ slug }));
    } catch {
        return [];
    }
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
    const { slug } = await params;
    if (isInvalidSlug(slug)) notFound();
    try {
        const opp = await fetchOpportunityForPage(slug);
        if (!opp) throw new Error('Not found');
        return await generateOpportunityMetadata(opp as ExtendedOpportunity);
    } catch {
        return { title: 'Opportunity Not Found', description: 'This opportunity listing is no longer available.' };
    }
}

/** Returns true for errors thrown by notFound() or redirect()/permanentRedirect() in Next.js 15+/16. */
function isNextNavigationError(err: unknown): boolean {
    const digest = (err as { digest?: string })?.digest ?? '';
    return digest === 'NEXT_HTTP_ERROR_FALLBACK;404' || digest.startsWith('NEXT_REDIRECT');
}

export default async function GovernmentJobDetailPage({ params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    const trace = startRouteTrace('/govt/[slug]');
    if (isInvalidSlug(slug)) {
        trace.end('404');
        notFound();
    }

    let opp: ExtendedOpportunity | null = null;
    let related: ReturnType<typeof getRelatedOpportunities> = [];

    try {
        const [oppResult, govtFeed] = await Promise.all([
            fetchOpportunityForPage(slug),
            fetchGovernmentFeed()
        ]);

        opp = oppResult;

        if (!opp) {
            trace.end('404');
            notFound();
        }

        if (slug === opp.id && opp.slug) {
            trace.end('308');
            permanentRedirect(getOpportunityPath(getFeedBadgeLabel(opp), opp.slug));
        }

        if (getExpiryState(opp).pastGrace) {
            trace.end('308');
            permanentRedirect('/govt');
        }

        // The listing payload carries no company slug, so the detail links and
        // the JSON-LD breadcrumb would each guess one from the website. Resolve
        // it with the same slugger `/companies/{slug}` uses, so the link points
        // at the page that actually exists.
        const companyDirectory = await fetchCompaniesMetadata().catch(() => null);
        const companySlug = companyDirectory ? new CompanySlugger(companyDirectory).getSlug(opp) : null;
        if (companySlug) {
            opp = { ...opp, companySlug } as ExtendedOpportunity;
        }

        related = govtFeed?.opportunities ? getRelatedOpportunities(opp, govtFeed.opportunities) : [];
    } catch (err) {
        // Re-throw Next.js navigation signals (notFound, redirect) — they must propagate.
        // Only swallow genuine network/fetch failures.
        if (isNextNavigationError(err)) throw err;
        // CDN is temporarily down — fall through with null opp so the client can show retry UI.
    }

    trace.end(opp ? '200' : '500');

    return (
        <>
            {opp && !getExpiryState(opp).isExpired && (
                <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(generateOpportunityJsonLd(opp)) }} />
            )}
            <Suspense fallback={<GovernmentDetailSkeleton />}>
                <OpportunityDetailClient id={slug} initialData={opp} initialRelatedData={related} />
            </Suspense>
        </>
    );
}

