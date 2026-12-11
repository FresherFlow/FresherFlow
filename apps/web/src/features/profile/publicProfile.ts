/**
 * Non-UI code for the public profile page.
 *
 * The page component renders; this module holds the shape it renders, the labels it maps to,
 * and the URLs it links out to. Keeping them here means the preview and the live page can both
 * import the same definitions without importing a React component.
 */

import type { PinnedRepoItem } from './socialLinks';

export interface PublicProfile {
    userId: string;
    fullName: string | null;
    username: string | null;
    avatarUrl: string | null;
    memberSince?: string;
    headline: string | null;
    about: string | null;
    /** Full education ladder, from school to post-graduation, as the API serves it. */
    tenthYear: number | null;
    twelfthYear: number | null;
    educationLevel: string | null;
    degree: string | null;
    specialization: string | null;
    gradYear: number | null;
    collegeName: string | null;
    collegeState: string | null;
    pgCourse: string | null;
    pgSpecialization: string | null;
    pgYear: number | null;
    homeState: string | null;
    skills: string[];
    availability: string | null;
    preferredCities: string[];
    workModes: string[];
    /**
     * Owner-preview only. A downloadable resume and a CTC number are exactly the
     * fields scrapers harvest, so the anonymous payload deliberately omits them.
     */
    expectedCtc: number | null;
    resumeUrl: string | null;
    /** Public social and portfolio links, shown with icons on the profile page. */
    githubUrl: string | null;
    linkedinUrl: string | null;
    portfolioUrl: string | null;
    /** Repos the owner pinned via the GitHub picker; rendered on the GitHub card. */
    githubPinnedRepos: PinnedRepoItem[];
    willingToRelocate: boolean | null;
    openToRecruiters: boolean;
    /** Last boost stamp. Present only while the boost window is open — a freshness signal,
     *  not a lifetime: the page itself stays online either way. */
    lastActivatedAt?: string | null;
    completionPercentage?: number;
    projects: Array<{
        id: string;
        title: string;
        description: string | null;
        githubUrl: string | null;
        liveUrl: string | null;
        skills: string[];
    }>;
}

/** Last-year contribution calendar for the GitHub card (server-fetched, token-gated). */
export interface GithubContributionsData {
    totalContributions: number;
    /** Week columns (Sunday-first), each with up to 7 day cells. */
    weeks: Array<Array<{ date: string; count: number }>>;
    publicRepos: number | null;
    followers: number | null;
}

/** The database enum stored on the profile, in the words a visitor reads. */
export const AVAILABILITY_LABEL: Record<string, string> = {
    IMMEDIATE: 'Actively looking',
    DAYS_15: 'Open to offers',
    MONTH_1: 'Open to offers',
};

const PUBLIC_PROFILE_HOST = 'fresherflow.in';

/**
 * The page's canonical URL.
 *
 * Prefers the address the visitor is actually on so a preview served from a non-production
 * host does not advertise a link that does not resolve to it yet.
 */
export function resolveProfileUrl(username: string | null | undefined): string {
    if (typeof window !== 'undefined') return window.location.href;
    return `https://${PUBLIC_PROFILE_HOST}/u/${username ?? ''}`;
}

/** Pre-filled share copy. Generated once so every share channel says the same thing. */
export function buildShareText(profileUrl: string): string {
    return `Made my fresher profile — ${profileUrl.replace('https://', '')}. 2 minutes, make yours.`;
}

export function whatsappShareHref(shareText: string): string {
    return `https://wa.me/?text=${encodeURIComponent(shareText)}`;
}

export function linkedinShareHref(profileUrl: string): string {
    return `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(profileUrl)}`;
}
