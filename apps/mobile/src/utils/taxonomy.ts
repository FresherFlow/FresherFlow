import {
    EmploymentType,
    Opportunity,
    OpportunityCategory,
    RecruitmentMethod,
    Sector,
} from '@fresherflow/types';

/**
 * Legacy feed kinds (old `OpportunityType` values) kept as plain strings for
 * feed routing, titles, and UI branching. Filtering derives from the new
 * independent taxonomy dimensions — never read `opp.type`, which no longer
 * exists. Mirrors `apps/web/.../walkinMapUtils.ts`.
 */
export type FeedType =
    | 'JOB'
    | 'INTERNSHIP'
    | 'WALKIN'
    | 'GOVERNMENT'
    | 'REMOTE'
    | 'HACKATHONS';

export const EXPLORE_FEED_TABS: readonly FeedType[] = [
    'JOB',
    'INTERNSHIP',
    'WALKIN',
    'REMOTE',
] as const;

export const FEED_TAB_LABELS: Record<FeedType, string> = {
    JOB: 'Jobs',
    INTERNSHIP: 'Internships',
    WALKIN: 'Walk-ins',
    GOVERNMENT: 'Government',
    REMOTE: 'Remote Only',
    HACKATHONS: 'Hackathons',
};

interface DriveDetailsLike {
    dates?: unknown;
    dateRange?: string | null;
    venueAddress?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    techCluster?: string | null;
    clusterName?: string | null;
    city?: string | null;
}

export function getDriveDetails(opp: Opportunity): DriveDetailsLike | undefined {
    const raw = opp as unknown as {
        walkInDetails?: DriveDetailsLike | null;
        driveDetails?: DriveDetailsLike | null;
    };
    return raw.walkInDetails ?? raw.driveDetails ?? undefined;
}

export function isWalkinOpportunity(opp: Opportunity): boolean {
    return (
        opp.recruitmentMethod === RecruitmentMethod.WALK_IN ||
        Boolean(getDriveDetails(opp))
    );
}

export function isInternshipOpportunity(opp: Opportunity): boolean {
    if ((opp.employmentTypes || []).includes(EmploymentType.INTERNSHIP))
        return true;
    const legacy = (opp as unknown as { employmentType?: unknown })
        .employmentType;
    return (
        typeof legacy === 'string' && legacy.toUpperCase() === 'INTERNSHIP'
    );
}

export function isGovernmentOpportunity(opp: Opportunity): boolean {
    return opp.sector === Sector.GOVERNMENT || Boolean(opp.governmentJobDetails);
}

export function isRemoteOpportunity(opp: Opportunity): boolean {
    if (opp.workMode === 'REMOTE') return true;
    const locLabel = (opp.locations || []).join(' ').toLowerCase();
    if (
        locLabel.includes('remote') ||
        locLabel.includes('work from home') ||
        locLabel.includes('wfh') ||
        locLabel.includes('pan india')
    ) {
        return true;
    }
    return (opp.title || '').toLowerCase().includes('remote');
}

/** Raw single badge mirroring old `opp.type` values. */
export function getFeedBadgeLabel(opp: Opportunity): FeedType {
    if (isGovernmentOpportunity(opp)) return 'GOVERNMENT';
    if (isWalkinOpportunity(opp)) return 'WALKIN';
    if (isInternshipOpportunity(opp)) return 'INTERNSHIP';
    if (opp.category === OpportunityCategory.COMPETITION) return 'HACKATHONS';
    if (isRemoteOpportunity(opp)) return 'REMOTE';
    return 'JOB';
}

/** Display label for card/detail badges (`Full Time` / `Internship` / ...). */
export function getTypeDisplayLabel(opp: Opportunity): string {
    const badge = getFeedBadgeLabel(opp);
    switch (badge) {
        case 'JOB':
            return 'Full Time';
        case 'INTERNSHIP':
            return 'Internship';
        case 'WALKIN':
            return 'Walk-in';
        case 'GOVERNMENT':
            return 'Government';
        case 'REMOTE':
            return 'Remote';
        case 'HACKATHONS':
            return 'Hackathon';
        default:
            return badge;
    }
}

/** Whether an opportunity belongs on a feed page of the given kind. */
export function matchesFeedType(
    opp: Opportunity,
    type: FeedType | string | null | undefined,
): boolean {
    if (!type) return true;
    switch (type) {
        case 'GOVERNMENT':
            return isGovernmentOpportunity(opp);
        case 'WALKIN':
            return isWalkinOpportunity(opp);
        case 'INTERNSHIP':
            return isInternshipOpportunity(opp);
        case 'HACKATHONS':
            return opp.category === OpportunityCategory.COMPETITION;
        case 'REMOTE':
            return isRemoteOpportunity(opp);
        case 'JOB':
            return (
                opp.category === OpportunityCategory.EMPLOYMENT &&
                !isInternshipOpportunity(opp) &&
                !isWalkinOpportunity(opp) &&
                !isGovernmentOpportunity(opp) &&
                !isRemoteOpportunity(opp)
            );
        default:
            return true;
    }
}

/** First employment-type label, with legacy singular fallback. */
export function getPrimaryEmploymentType(opp: Opportunity): string | null {
    const legacy = (opp as unknown as { employmentType?: unknown })
        .employmentType;
    if (typeof legacy === 'string' && legacy.trim()) return legacy;
    return opp.employmentTypes?.[0] ?? null;
}

// ── Shared feed filtering / relevance scoring ───────────────────
// Used identically by useFeed and useExplore. The profile match itself
// stays canonical in `calculateOpportunityMatch` (@fresherflow/utils);
// these helpers only cover the mobile behavioral layer on top of it.

/**
 * Whether an opportunity is open to a single passout year. An absent or
 * empty `allowedPassoutYears` list means open to every year.
 */
export function matchesPassoutYear(
    opp: Pick<Opportunity, 'allowedPassoutYears'>,
    year: number,
): boolean {
    return (
        !opp.allowedPassoutYears ||
        opp.allowedPassoutYears.length === 0 ||
        opp.allowedPassoutYears.includes(year)
    );
}

export interface JobSignalSets {
    skills: Set<string>;
    functions: Set<string>;
}

/**
 * Summarises normalized skills/job functions from a job list — all jobs
 * (e.g. saved jobs) or only those matching `include` (e.g. opened jobs).
 */
export function buildJobSignalSets<
    T extends {
        requiredSkills?: readonly string[] | null;
        jobFunction?: string | null;
    },
>(jobs: Iterable<T>, include?: (job: T) => boolean): JobSignalSets {
    const skills = new Set<string>();
    const functions = new Set<string>();
    for (const job of jobs) {
        if (include && !include(job)) continue;
        if (job.requiredSkills) {
            job.requiredSkills.forEach((s) => skills.add(s.toLowerCase().trim()));
        }
        if (job.jobFunction) {
            functions.add(job.jobFunction.toLowerCase().trim());
        }
    }
    return { skills, functions };
}

export interface BehavioralBoostJob {
    jobFunction?: string | null;
    requiredSkills?: readonly string[] | null;
    title?: string | null;
    company?: string | null;
    locations?: readonly string[] | null;
    trendingScore?: number | null;
    isReferral?: boolean | null;
}

export interface BehavioralBoostSignals {
    saved: JobSignalSets;
    opened: JobSignalSets;
    recentKeywords: readonly string[];
}

/**
 * Applies the shared behavioral boosts (saved +30 max, recent-search +25
 * max, opened +15 max, trending +10 max, referral +10) to a base
 * `calculateOpportunityMatch` score, in that order.
 */
export function applyBehavioralBoosts(
    baseScore: number,
    job: BehavioralBoostJob,
    signals: BehavioralBoostSignals,
): number {
    const { saved, opened, recentKeywords } = signals;
    let score = baseScore;

    // 1. Saved Job Boost (max +30)
    let savedBoost = 0;
    if (job.jobFunction && saved.functions.has(job.jobFunction.toLowerCase().trim())) {
        savedBoost += 15;
    }
    if (job.requiredSkills) {
        let skillMatches = 0;
        job.requiredSkills.forEach((s) => {
            if (saved.skills.has(s.toLowerCase().trim())) {
                skillMatches++;
            }
        });
        savedBoost += Math.min(skillMatches * 3, 15);
    }
    score += savedBoost;

    // 2. Recent Search Keyword Boost (max +25)
    let searchBoost = 0;
    if (recentKeywords.length > 0) {
        const titleLower = (job.title || '').toLowerCase();
        const compLower = (job.company || '').toLowerCase();
        const funcLower = (job.jobFunction || '').toLowerCase();
        const locsLower = (job.locations || []).map((l) => l.toLowerCase());

        recentKeywords.forEach((kw) => {
            if (
                titleLower.includes(kw) ||
                compLower.includes(kw) ||
                funcLower.includes(kw) ||
                locsLower.some((l) => l.includes(kw))
            ) {
                searchBoost += 10;
            }
        });
        searchBoost = Math.min(searchBoost, 25);
    }
    score += searchBoost;

    // 3. Viewed/Opened Job Similarity Boost (max +15)
    let openedBoost = 0;
    if (job.jobFunction && opened.functions.has(job.jobFunction.toLowerCase().trim())) {
        openedBoost += 5;
    }
    if (job.requiredSkills) {
        let skillMatches = 0;
        job.requiredSkills.forEach((s) => {
            if (opened.skills.has(s.toLowerCase().trim())) {
                skillMatches++;
            }
        });
        openedBoost += Math.min(skillMatches * 2, 10);
    }
    score += openedBoost;

    // 4. Trending scaling boost (max +10)
    const trendBoost = Math.min(job.trendingScore || 0, 100) * 0.1;
    score += trendBoost;

    // 5. Referral Boost (if referral, add +10 so referrals naturally float higher)
    if (job.isReferral) {
        score += 10;
    }

    return score;
}
