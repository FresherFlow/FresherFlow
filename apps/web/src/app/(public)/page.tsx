import type { Metadata } from 'next';
import { SITE_TITLE, SITE_ORIGIN } from '../layout';
import { HeroSection } from '@/features/landing/HeroSection';
import { LiveBoard } from '@/features/landing/LiveBoard';
import { ClaimsSection } from '@/features/landing/ClaimsSection';
import { SmoothScroll } from '@/features/landing/SmoothScroll';

import { fetchFeedIndex } from '@/lib/api/feedServer';
import { toOpportunityCardDTO } from '@fresherflow/types';
import { isDriveOpportunity, isGovernmentOpportunity, isInternshipOpportunity, isWalkinOpportunity } from '@/features/jobs/utils/walkinMapUtils';

// No timer, by design — see `lib/api/feedCache.ts` for the full policy.
// Freshness arrives when the API says so: a rebuild calls /api/revalidate,
// which marks the feed tags stale, and the next request regenerates this
// page once. A worker sweep re-sends those tags if that call was lost.

const LANDING_TITLE = SITE_TITLE;
const LANDING_DESCRIPTION =
    'Off campus jobs, internships and walk in drives for freshers in India — shared by the community, linked straight to official pages.';

// Apex is the canonical host (www 301s to apex at the zone level), so
// the canonical/JSON-LD origin must be the apex as configured, never
// www \u2014 a canonical pointing at a redirecting URL is ignored.
const CANONICAL_ORIGIN = (SITE_ORIGIN || 'https://fresherflow.in').replace(/\/$/, '');

const WEBSITE_JSON_LD = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${CANONICAL_ORIGIN}/#website`,
    name: 'FresherFlow',
    url: `${CANONICAL_ORIGIN}/`,
};

export const metadata: Metadata = {
    title: { absolute: LANDING_TITLE },
    description: LANDING_DESCRIPTION,
    alternates: { canonical: `${CANONICAL_ORIGIN}/` },
    openGraph: {
        siteName: 'FresherFlow',
        title: LANDING_TITLE,
        description: LANDING_DESCRIPTION,
        type: 'website',
        images: [{ url: '/opengraph-image', width: 1200, height: 630, alt: 'FresherFlow — fresher jobs and internships in India' }],
    },
    twitter: { card: 'summary_large_image', title: LANDING_TITLE, description: LANDING_DESCRIPTION, images: ['/twitter-image'] },
};

export default async function LandingPage() {
    const feed = await fetchFeedIndex();
    const opps = feed?.opportunities ?? [];

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    // Per-type counts (same groupings as the old single-enum `type` checks,
    // expressed in the independent taxonomy dimensions).
    const jobs = opps.filter((o) => {
        const isIntern = isInternshipOpportunity(o);
        const isGov = isGovernmentOpportunity(o);
        const isWalkin = isDriveOpportunity(o);
        if (isIntern || isGov || isWalkin) return false;
        return true;
    }).length;
    const internships = opps.filter((o) => isInternshipOpportunity(o)).length;
    const walkins = opps.filter((o) => isWalkinOpportunity(o)).length;
    const govt = opps.filter((o) => isGovernmentOpportunity(o)).length;

    // New today (posted since local midnight, capped by feed freshness)
    const newToday = opps.filter((o) => new Date(o.postedAt).getTime() >= startOfToday.getTime()).length;

    // Top locations for the hero search suggestions — counted from the same
    // feed fetch, rendered as a native datalist (no extra request or JS).
    const locationCounts = new Map<string, number>();
    for (const opp of opps) {
        for (const loc of opp.locations ?? []) {
            const name = loc?.trim();
            if (name) locationCounts.set(name, (locationCounts.get(name) ?? 0) + 1);
        }
    }
    const locationSuggestions = [...locationCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 60)
        .map(([name]) => name);

    // The five most recent postings, with the board type each belongs to,
    // for the board section below the hero search.
    const latest = [...opps]
        .sort((a, b) => new Date(b.postedAt).getTime() - new Date(a.postedAt).getTime())
        .slice(0, 5)
        .map((opp) => ({
            job: toOpportunityCardDTO(opp),
            typeLabel: isGovernmentOpportunity(opp)
                ? 'Government'
                : isInternshipOpportunity(opp)
                  ? 'Internship'
                  : isWalkinOpportunity(opp)
                    ? 'Walk-in'
                    : 'Job',
        }));

    return (
        <>
            <SmoothScroll />
            {/* No Organization JSON-LD here: the root layout already emits one from
                <head>, and this block duplicated it with a conflicting shape.
                The WebSite node is homepage-only, so it belongs here. */}
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{ __html: JSON.stringify(WEBSITE_JSON_LD) }}
            />

            <HeroSection newToday={newToday} total={opps.length} locations={locationSuggestions} />
            <LiveBoard counts={{ jobs, internships, walkins, govt }} total={opps.length} latest={latest} />
            <ClaimsSection />
        </>
    );
}
