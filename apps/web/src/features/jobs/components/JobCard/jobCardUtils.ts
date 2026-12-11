import type { FeedOpportunityRow } from '@fresherflow/types';
import { getOpportunityDisplaySalary, normalizeSalaryInput } from '@/features/jobs/domain/opportunityDisplay';
import { getDriveMetadata, isCampusDriveOpportunity } from '@/features/jobs/domain/driveTimeline';
import { parseOpportunityLocation } from '@/features/jobs/domain/opportunityDisplay';
import { getDriveDetails, isInternshipOpportunity, isWalkinOpportunity } from '@/features/jobs/utils/walkinMapUtils';
import { getDeclaredPassoutYears } from '@/features/jobs/domain/passoutYears';

export function resolvePassoutYears(job: FeedOpportunityRow): number[] {
    const declared = getDeclaredPassoutYears(job);
    if (declared.length > 0) return declared;
    return inferPassoutYearsFromText(job);
}

/**
 * Display-only fallback: a card may show "Batch 2024" when the listing states
 * the year only in its title or description. Filtering must not infer this way
 * — that is why it lives here and not in `getDeclaredPassoutYears`.
 */
function inferPassoutYearsFromText(job: FeedOpportunityRow): number[] {
    const yearsIn = (text?: string | null): number[] => {
        const matches = text?.match(/(202[0-9]|2030)/g);
        return matches ? Array.from(new Set(matches.map(Number))).sort((a, b) => a - b) : [];
    };

    const fromTitle = yearsIn(job.title);
    return fromTitle.length > 0 ? fromTitle : yearsIn(job.description);
}

export function formatPassoutYears(years: number[]): string | null {
    if (!years || years.length === 0) return null;
    const sorted = Array.from(new Set(years)).sort((a, b) => a - b);
    if (sorted.length === 1) return `${sorted[0]}`;
    if (sorted.length === 2) return `${sorted[0]}, ${String(sorted[1]).slice(-2)}`;

    // Check if consecutive (e.g. 2024, 2025, 2026, 2027 -> 2024-27)
    const isConsecutive = sorted.every((y, idx) => idx === 0 || y === sorted[idx - 1] + 1);
    if (isConsecutive && sorted.length >= 3) {
        return `${sorted[0]}-${String(sorted[sorted.length - 1]).slice(-2)}`;
    }

    return `${sorted[0]}, ${sorted.slice(1).map((y) => String(y).slice(-2)).join(', ')}`;
}

export function formatEducationEligibility(job: FeedOpportunityRow): string | null {
    const rawDegrees = (job.allowedDegrees || []).map((d) => d.trim()).filter(Boolean);
    const rawCourses = [...(job.allowedCourses || []), ...(job.allowedSpecializations || [])].map((c) => c.trim()).filter(Boolean);

    // Clean course names (e.g. "B.Tech / B.E." -> "B.Tech/B.E", "M.Tech / M.E." -> "M.Tech/M.E")
    const cleanCourses = Array.from(
        new Set(
            rawCourses.map((c) => {
                return c.replace(/\s*\/\s*/g, '/');
            })
        )
    ).filter(Boolean);

    // If specific courses exist, they are superior to generic "DEGREE" tags
    if (cleanCourses.length > 0) {
        const branchString = cleanCourses.slice(0, 4).join(', ');
        const remaining = cleanCourses.length - 4;
        const suffix = remaining > 0 ? ` +${remaining}` : '';
        return `${branchString}${suffix}`;
    }

    // Map database enum degrees to human terms (never raw DEGREE)
    const mappedDegrees = rawDegrees
        .map((d) => {
            const upper = d.toUpperCase();
            if (upper === 'DEGREE' || upper === 'GRADUATE' || upper === 'BACHELOR') return 'Any Graduate';
            if (upper === 'PG' || upper === 'POSTGRADUATE' || upper === 'MASTERS') return 'Postgraduate';
            if (upper === 'DIPLOMA') return 'Diploma';
            if (upper === 'INTER' || upper === '12TH') return '12th Pass';
            if (upper === 'TENTH' || upper === '10TH') return '10th Pass';
            return d;
        })
        .filter(Boolean);

    const uniqueDegrees = Array.from(new Set(mappedDegrees));
    if (uniqueDegrees.length > 0) {
        return uniqueDegrees.join(', ');
    }

    return null;
}

export function generateJobSummaryText(job: FeedOpportunityRow, shareUrl: string): string {
    const loc = parseOpportunityLocation(job.locations).shortLabel;
    const rawMode = (job.workMode as string) || (job as { mode?: string }).mode || 'Onsite';
    const workMode = rawMode.toLowerCase().includes('remote')
        ? 'Remote'
        : rawMode.toLowerCase().includes('hybrid')
        ? 'Hybrid'
        : 'Onsite';
    const salary = getOpportunityDisplaySalary(job);
    const passoutYears = resolvePassoutYears(job);
    const formattedBatches = formatPassoutYears(passoutYears);
    const formattedEdu = formatEducationEligibility(job);

    const lines: string[] = [
        `*${job.normalizedRole || job.title}* at *${job.company ?? 'FresherFlow'}*`,
        `Location: ${loc}`,
        `Work Mode: ${workMode}`,
    ];

    if (salary) lines.push(`Salary: ${salary}`);
    if (formattedBatches) lines.push(`Batches: ${formattedBatches}`);
    if (formattedEdu) lines.push(`Eligibility: ${formattedEdu}`);

    const driveDetails = getDriveDetails(job);
    if ((isWalkinOpportunity(job) || isCampusDriveOpportunity(job)) && driveDetails) {
        if (driveDetails.dateRange) lines.push(`Dates: ${driveDetails.dateRange}`);
        if (driveDetails.venueAddress) lines.push(`Venue: ${driveDetails.venueAddress}`);
    }

    lines.push('');
    if (shareUrl) lines.push(`Apply here: ${shareUrl}`);
    lines.push('Shared on FresherFlow (fresherflow.in)');

    return lines.join('\n');
}

export function reorderSkillsBySearch(skills: string[] = [], searchQuery?: string): string[] {
    if (!skills.length || !searchQuery?.trim()) return skills;

    const normalizedQuery = searchQuery.trim().toLowerCase();
    const queryTokens = normalizedQuery
        .split(/[\s,]+/)
        .map((t) => t.trim())
        .filter((t) => t.length > 1);

    const matches: string[] = [];
    const nonMatches: string[] = [];

    for (const skill of skills) {
        const lowerSkill = skill.toLowerCase();
        const isMatch =
            lowerSkill === normalizedQuery ||
            normalizedQuery.includes(lowerSkill) ||
            lowerSkill.includes(normalizedQuery) ||
            queryTokens.some((token) => lowerSkill.includes(token) || token.includes(lowerSkill));

        if (isMatch) matches.push(skill);
        else nonMatches.push(skill);
    }

    return [...matches, ...nonMatches];
}

export function getPostedLabel(job: FeedOpportunityRow): string | null {
    const postedAt = job.postedAt ? new Date(job.postedAt) : null;
    if (!postedAt || Number.isNaN(postedAt.getTime())) return null;
    // The date the listing was posted, as a date. Not "Nov 2026" (which hid
    // the day), not "last week" (which is a guess rounded from it) — the same
    // format the detail pane prints, so the row and the page agree.
    // A day is exact at any distance; a relative label is only exact today.
    const sameYear = postedAt.getFullYear() === new Date().getFullYear();
    return postedAt.toLocaleDateString('en-GB',
        sameYear
            ? { day: 'numeric', month: 'short' }
            : { day: 'numeric', month: 'short', year: 'numeric' },
    );
}

export function isFreshlyPosted(job: FeedOpportunityRow): boolean {
    const postedAt = job.postedAt ? new Date(job.postedAt) : null;
    if (!postedAt || Number.isNaN(postedAt.getTime())) return false;
    const days = Math.max(0, Math.floor((Date.now() - postedAt.getTime()) / (24 * 60 * 60 * 1000)));
    return days <= 1;
}

export function isJobExpired(job: FeedOpportunityRow): boolean {
    if (!job.expiresAt) return false;
    return new Date(job.expiresAt) < new Date();
}

export function daysToExpiry(job: FeedOpportunityRow): number | null {
    if (!job.expiresAt) return null;
    return Math.ceil((new Date(job.expiresAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000));
}

export function getExpiryLabel(job: FeedOpportunityRow, isGovernment: boolean): string | null {
    if (!job.expiresAt) return null;
    if (isJobExpired(job)) return isGovernment ? 'Closed' : 'Expired';
    const days = daysToExpiry(job);
    if (days === null) return null;
    if (days <= 0) return 'Closing today';
    if (days === 1) return '1 day left';
    if (days <= 3) return `${days} days left`;
    if (isGovernment) {
        const dateStr = new Date(job.expiresAt).toLocaleDateString('en-US', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
        });
        return `Apply by ${dateStr}`;
    }
    return `Closes in ${days} days`;
}

export function getSalaryLabel(job: FeedOpportunityRow, isGovernment: boolean, isDrive: boolean): string | null {
    const govtMeta = job.governmentJobDetails as { payScale?: string } | undefined;
    const payScale = govtMeta?.payScale;

    if (isGovernment && payScale) return payScale;
    if (isDrive) {
        const driveMeta = getDriveMetadata(job);
        return normalizeSalaryInput(driveMeta.maxCtcLabel) ?? null;
    }
    return getOpportunityDisplaySalary(job);
}

export function getJobTypeLabel(job: FeedOpportunityRow, isDrive: boolean, isGovernment: boolean): string {
    if (isDrive) return 'Drive';
    // The type slot answers "what kind of listing is this" (Job / Intern /
    // Drive / Walk-in). A government listing used to print its first
    // `jobCategory` here — "SSC" — which is a recruiting body, not a type.
    if (isGovernment) return 'Govt';
    if (isInternshipOpportunity(job)) return 'Intern';
    if (isWalkinOpportunity(job)) return 'Walk-in';
    return 'Job';
}
