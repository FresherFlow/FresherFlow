import { Metadata } from 'next';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import PublicProfileClient from '@/features/profile/components/public/PublicProfileClient';
import { type PublicProfile } from '@/features/profile/publicProfile';
import { toPublicProfile, toPublicProfileData } from '@/features/profile/mapToPublicProfile';
import { fetchGithubContributions } from '@/features/profile/githubContributions';
import { serverApiClient } from '@/lib/api/server-client';
import { SITE_URL } from '@/lib/utils/runtimeConfig';

// Public profiles have no API→web invalidation channel, so this is the one route
// allowlisted for a time-based window (root AGENTS.md → ISR and caching policy).
// 300s keeps a profile off the hot path — visitors and crawlers get the cached
// page — while still letting an edit reach the page within five minutes.
// A fetched username is generated on demand and then cached like a job page.
export const dynamicParams = true;
export const revalidate = 300;

// No handles are known at build time. An empty, bounded list still tells Next
// this segment is on-demand ISR rather than a per-request dynamic render.
export function generateStaticParams() {
    return [];
}

interface PageProps {
    params: Promise<{ username: string }>;
}

// Shared by generateMetadata + the page, so one request fetches once.
// Returns null only for unknown handles and profiles that are not publicly
// visible (the API answers both with 404); transport failures and 5xx rethrow so
// the error boundary renders instead of the not-found copy.
//
// There is no boost or publish state here. The 300s window only governs how fast
// an edit lands, not whether the URL resolves.
type PublicProfileResponse = {
    // The live API returns `user` + `profile` directly. Older/CDN payloads may
    // still carry the flat `{ success, data }` envelope — accept both.
    success?: boolean;
    data?: PublicProfile;
    user?: Parameters<typeof toPublicProfile>[1];
    profile?: Parameters<typeof toPublicProfile>[0];
};

const getProfile = cache(async (username: string): Promise<PublicProfile | null> => {
    try {
        const res = await serverApiClient<PublicProfileResponse>(
            `/api/profile/public/${encodeURIComponent(username.toLowerCase())}`,
            // Match the page's ISR window so data and HTML refresh together. A
            // shorter fetch timer would make every page render refetch; a longer
            // one would keep serving stale data after the HTML had refreshed.
            { next: { revalidate: 300 } },
        );
        if (!res) return null;
        if (res.data) return res.data;
        if (!res.user || !res.profile) return null;
        return toPublicProfile(res.profile, res.user, {
            completionPercentage: res.profile.completionPercentage,
        });
    } catch (error) {
        if ((error as { status?: number } | null)?.status === 404) return null;
        throw error;
    }
});

function safeJsonLd(value: unknown): string {
    return JSON.stringify(value).replace(/&/g, '\\u0026').replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
}

function linkHref(value: string | null): string | null {
    if (!value) return null;
    return value.startsWith('http') ? value : `https://${value}`;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { username } = await params;
    const profile = await getProfile(username);
    if (!profile) {
        // `absolute` — the root template appended a second "| FresherFlow".
        return { title: { absolute: 'Profile not found — FresherFlow' }, robots: { index: false, follow: false } };
    }
    const name = profile.fullName || username;
    const skills = (profile.skills || []).slice(0, 5).join(', ');
    const headline = profile.headline || [profile.degree, profile.gradYear].filter(Boolean).join(' · ');
    // The person's name is the query; the root template adds "| FresherFlow".
    const description = [
        headline,
        skills ? `Skills: ${skills}.` : '',
    ].filter(Boolean).join('. ') || `${name} on FresherFlow.`;
    const socialTitle = `${name} | FresherFlow`;

    // No OG image: a profile has no shareable asset, and inheriting the site-wide
    // `/opengraph-image` would put a generic brand card on a personal URL.
    return {
        title: name,
        description,
        // Profiles are indexed by username only, so the canonical is the one URL
        // that must never be a variant. Without it, a profile reachable under two
        // casings splits its own signals.
        alternates: { canonical: `/u/${username}` },
        openGraph: {
            title: socialTitle,
            description,
            type: 'profile',
            url: `/u/${username}`,
        },
        twitter: {
            card: 'summary',
            title: socialTitle,
            description,
        },
    };
}

export default async function PublicProfilePage({ params }: PageProps) {
    const { username } = await params;
    const profile = await getProfile(username);

    if (!profile) {
        // A miss is cached for the same short window as the page. Calling noStore()
        // here would opt the whole route out of ISR (and throw E132), so the 404
        // self-heals on the next revalidation instead.
        notFound();
    }

    const name = profile.fullName || username;
    // GitHub calendar is best-effort server data (token-gated GraphQL);
    // null simply means the card does not render.
    const githubContributions = profile.githubUrl
        ? await fetchGithubContributions(profile.githubUrl)
        : null;
    const canonical = `${SITE_URL || 'https://fresherflow.in'}/u/${username}`;
    const sameAs = [profile.linkedinUrl, profile.githubUrl, profile.portfolioUrl]
        .map(linkHref)
        .filter((href): href is string => Boolean(href));
    const structuredData = {
        '@context': 'https://schema.org',
        '@type': 'ProfilePage',
        '@id': `${canonical}#webpage`,
        url: canonical,
        name: `${name} | FresherFlow`,
        mainEntity: {
            '@type': 'Person',
            '@id': `${canonical}#person`,
            name,
            url: canonical,
            ...(profile.headline ? { description: profile.headline } : {}),
            ...(profile.skills?.length ? { knowsAbout: profile.skills } : {}),
            ...(sameAs.length ? { sameAs } : {}),
            ...(profile.collegeName ? { alumniOf: { '@type': 'CollegeOrUniversity', name: profile.collegeName } } : {}),
        },
    };

    return (
        <>
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{ __html: safeJsonLd(structuredData) }}
            />
            <PublicProfileClient data={toPublicProfileData(profile)} githubContributions={githubContributions} />
        </>
    );
}
