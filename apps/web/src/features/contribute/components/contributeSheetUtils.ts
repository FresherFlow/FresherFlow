import type { WorkMode } from '@fresherflow/types';

export const csv = (v: string) =>
    v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 30);

export const numOrNull = (v: string) => {
    if (v.trim() === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
};

export function extractOpportunitySlug(input: string): { slug: string; error: string | null } {
    const raw = input.trim();
    if (!raw) return { slug: '', error: null };

    if (raw.includes('://') || raw.startsWith('www.')) {
        try {
            const urlStr = raw.startsWith('www.') ? `https://${raw}` : raw;
            const url = new URL(urlStr);
            const validHosts = ['fresherflow.in', 'www.fresherflow.in', 'fresherflow.in'];
            const isAllowed = validHosts.some((h) => url.hostname === h || url.hostname.endsWith('.' + h));
            if (!isAllowed) {
                return { slug: '', error: 'Only fresherflow.in links are allowed.' };
            }
            const parts = url.pathname.split('/').filter(Boolean);
            const slug = parts.length ? parts[parts.length - 1] : '';
            if (!slug) return { slug: '', error: 'Could not extract slug from URL.' };
            return { slug, error: null };
        } catch {
            return { slug: '', error: 'Invalid URL format.' };
        }
    }

    if (raw.startsWith('/jobs/') || raw.startsWith('/govt/')) {
        const parts = raw.split('/').filter(Boolean);
        const slug = parts.length ? parts[parts.length - 1] : '';
        return { slug, error: null };
    }

    const parts = raw.split('/').filter(Boolean);
    return { slug: parts.length ? parts[parts.length - 1] : raw, error: null };
}

// ─── Client-side validation helpers (mirror API limits, keys frozen) ─────────

export function isValidHttpUrl(v: string): boolean {
    try {
        const u = new URL(v);
        return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname.includes('.');
    } catch {
        return false;
    }
}

export function todayLocalISO(): string {
    const d = new Date();
    const m = `${d.getMonth() + 1}`.padStart(2, '0');
    const day = `${d.getDate()}`.padStart(2, '0');
    return `${d.getFullYear()}-${m}-${day}`;
}

// Pure client string parsing — no fetch, no endpoint. Skips ATS / job-board
// hosts (lever, greenhouse, …) where the hostname is the platform, not the
// hirer, and generic TLD-second-levels (co in acme.co.uk).
const ATS_HOSTS = new Set([
    'lever',
    'greenhouse',
    'workday',
    'myworkday',
    'jobvite',
    'bamboohr',
    'ashby',
    'workable',
    'smartrecruiters',
    'icims',
    'taleo',
    'successfactors',
    'zoho',
    'naukri',
    'linkedin',
    'indeed',
    'foundit',
    'internshala',
    'cutshort',
]);

export function guessCompanyFromUrl(raw: string): string {
    const v = (raw ?? '').trim();
    if (!v || v.length > 2000 || (!v.includes('://') && !v.startsWith('www.'))) return '';
    try {
        const url = new URL(v.startsWith('www.') ? `https://${v}` : v);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
        const parts = url.hostname.replace(/^www\./i, '').toLowerCase().split('.').filter(Boolean);
        if (parts.length === 0) return '';
        const secondLevelSuffix = new Set(['co', 'com', 'org', 'net', 'gov', 'edu', 'ac', 'io', 'dev']);
        const candidate =
            parts.length >= 3 && secondLevelSuffix.has(parts[parts.length - 2])
                ? parts[parts.length - 3]
                : parts.length >= 2
                  ? parts[parts.length - 2]
                  : parts[0];
        if (!candidate || ATS_HOSTS.has(candidate)) return '';
        return candidate
            .split('-')
            .filter(Boolean)
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(' ');
    } catch {
        return '';
    }
}

// Generic path words that never make a title on their own (…/jobs/…, /apply).
const GENERIC_SEGMENTS = new Set([
    'job', 'jobs', 'career', 'careers', 'opening', 'openings', 'apply', 'applied',
    'details', 'detail', 'view', 'posting', 'position', 'positions', 'search',
    'results', 'opportunity', 'opportunities', 'hiring', 'role', 'roles', 'vacancy',
    'vacancies', 'work', 'join', 'us', 'listing', 'listings', 'detailpage',
]);

function humanizeSegment(segment: string): string {
    let decoded = segment;
    try {
        decoded = decodeURIComponent(segment);
    } catch {
        // Malformed escape sequences keep the raw segment.
    }
    return decoded
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .split(/[-_]+/)
        .map((t) => t.trim())
        .filter((t) => {
            if (t.length < 2 || /^\d+$/.test(t)) return false;
            // Long alnum IDs (abc12345, 100123456) are not title words.
            if (t.length >= 6 && /\d/.test(t)) return false;
            return true;
        })
        .map((t) =>
            t.length <= 4 && t === t.toUpperCase()
                ? t
                : t.charAt(0).toUpperCase() + t.slice(1),
        )
        .join(' ')
        .trim();
}

/**
 * Best-effort title for a link-only share, derived purely from the URL:
 * a title-like query param first, then the last meaningful path segment
 * humanised (…/software-development-engineer → "Software Development
 * Engineer"), then "<Company> Job Opening" / "Job Opening". Never empty
 * — the submit API requires a title, and a moderator verifies/edits it
 * before anything goes live, so a derived placeholder beats making the
 * contributor invent one. The manual form shows this derived value in the
 * Title field, editable, when the link step completes.
 */
export function deriveTitleFromUrl(raw: string): string {
    const v = (raw ?? '').trim();
    if (!v || v.length > 2000) return 'Job Opening';
    try {
        const url = new URL(v.startsWith('www.') ? `https://${v}` : v);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'Job Opening';
        for (const key of ['title', 'jobTitle', 'job_title', 'position', 'positionTitle']) {
            const q = url.searchParams.get(key)?.trim().replace(/\s+/g, ' ');
            if (q) return (q.includes(' ') ? q : humanizeSegment(q) || q).slice(0, 120);
        }
        const segments = url.pathname.split('/').filter(Boolean);
        for (let i = segments.length - 1; i >= 0; i -= 1) {
            const segment = segments[i];
            if (/^\d+$/.test(segment)) continue;
            const cleaned = humanizeSegment(segment);
            if (!cleaned || cleaned.length < 4) continue;
            if (cleaned.toLowerCase().split(' ').every((t) => GENERIC_SEGMENTS.has(t))) continue;
            return cleaned.slice(0, 120);
        }
        const company = guessCompanyFromUrl(v);
        return company ? `${company} Job Opening` : 'Job Opening';
    } catch {
        return 'Job Opening';
    }
}

// ─── JobFields link derivations (pure decisions behind its hooks) ──────────
// Parameterized so the component keeps only the timing: the same useMemo /
// useEffect deps decide *when* these run, these decide *what* they return.

/** Company guessed from the link host, but only while company is empty. */
export function resolveGuessedCompany(input: {
    company?: string | null;
    sourceUrl?: string | null;
}): string {
    return (input.company ?? '').trim() ? '' : guessCompanyFromUrl(input.sourceUrl ?? '');
}

/**
 * Title to auto-fill from the link, or null when nothing should be written:
 * the link must be a valid http(s) URL and the title still empty — a typed
 * title is never overwritten.
 */
export function resolveDerivedTitle(input: {
    sourceUrl?: string | null;
    title?: string | null;
}): string | null {
    const sourceUrl = input.sourceUrl ?? '';
    if (!isValidHttpUrl(sourceUrl)) return null;
    if ((input.title ?? '').trim()) return null;
    return deriveTitleFromUrl(sourceUrl);
}

// A draft counts only when at least one field holds non-blank text. Without
// this, typing one character and deleting it saves `{field: ''}` — keys
// exist but the form is empty — and the sheet nags "Resume your draft?"
// forever for a form the user never filled.
export function isBlankDraft(data: Record<string, string> | null | undefined): boolean {
    if (!data) return true;
    return !Object.values(data).some((v) => (v ?? '').trim() !== '');
}

export function stripBlankDraft(data: Record<string, string>): Record<string, string> {
    return Object.fromEntries(Object.entries(data).filter(([, v]) => (v ?? '').trim() !== ''));
}

// ─── Scroll to first field error ─────────────────────────────────────────────
// fieldError key → element id, in the order the form reads. Drives
// scroll-to-first-error without touching the frozen payload keys
// (drive pickers surface under dateRange/timeRange).
// Parameterized by document (defaults to the global one) so the ordering is
// testable without a DOM; call sites pass only the errors, as before.

const FIELD_ELEMENT_ID: Record<string, string> = {
    sourceUrl: 'cs-sourceUrl',
    opportunitySlug: 'cs-iex-opp',
    title: 'cs-title',
    iexRole: 'cs-iex-role',
    dateRange: 'cs-driveStartDate',
    timeRange: 'cs-driveStartTime',
    venueAddress: 'cs-venueAddress',
    salaryMax: 'cs-salaryMax',
    experienceMax: 'cs-experienceMax',
    experienceMin: 'cs-experienceMin',
    allowedPassoutYears: 'cs-allowedPassoutYears',
    expiresAt: 'cs-expiresAt',
    iexBatch: 'cs-iex-batch',
    rounds: 'cs-iex-round-0-name',
};

const FIELD_ERROR_ORDER = [
    'sourceUrl',
    'opportunitySlug',
    'title',
    'iexRole',
    'dateRange',
    'timeRange',
    'venueAddress',
    'salaryMax',
    'experienceMin',
    'experienceMax',
    'allowedPassoutYears',
    'expiresAt',
    'iexBatch',
    'rounds',
];

export function scrollToFirstError(
    errors: Record<string, string>,
    doc?: Pick<Document, 'getElementById'>,
) {
    const targetDoc = doc ?? (typeof document !== 'undefined' ? document : undefined);
    if (!targetDoc) return;
    const ordered = [
        ...FIELD_ERROR_ORDER.filter((k) => errors[k]),
        ...Object.keys(errors).filter((k) => !FIELD_ERROR_ORDER.includes(k)),
    ];
    const first = ordered[0];
    if (!first) return;
    const el = targetDoc.getElementById(FIELD_ELEMENT_ID[first] ?? '');
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    (el as HTMLElement).focus?.({ preventScroll: true });
}

// ─── Submit payload builders (pure: values + type/rounds in, payload out) ────
// No fetch, toast, navigation or setState here — ContributeSheet keeps every
// side effect and passes its rounds state explicitly as a parameter.

export function buildSubmissionPayload(
    values: Record<string, string>,
    type: 'JOB' | 'WALKIN' | 'INTERVIEW_EXPERIENCE' | null,
) {
    const years = csv(values.allowedPassoutYears ?? '')
        .map(Number)
        .filter((y) => Number.isInteger(y) && y >= 1990 && y <= 2100);
    // Independent taxonomy dimensions (v2): the submit API resolves
    // `category` onto category/recruitmentMethod/employmentTypes. A walk-in
    // is a recruitment method (venue fields below carry the drive), an
    // internship is an employment type — never a single `type` enum.
    const isWalkIn = type === 'WALKIN';
    const oppType = isWalkIn ? 'WALKIN' : ((values.oppType ?? 'JOB').trim().toUpperCase());
    // No free-text employment-type input: the Type selector above is the
    // single source (INTERNSHIP maps directly, else a moderator sets it).
    // Same for the removed "Salary range" box — min/max carry the pay, and
    // stale keys from old drafts are deliberately never sent.
    // Walk-in pickers (driveStartDate/driveEndDate/driveStartTime/
    // driveEndTime) derive the same free-text dateRange/timeRange string
    // keys the submit API validates (max 120 chars). Empty pickers fall
    // back to legacy text so old drafts and resubmits still validate.
    const driveStartDate = (values.driveStartDate ?? '').trim();
    const driveEndDate = (values.driveEndDate ?? '').trim();
    const driveStartTime = (values.driveStartTime ?? '').trim();
    const driveEndTime = (values.driveEndTime ?? '').trim();
    const pickerDateRange = driveStartDate
        ? driveEndDate && driveEndDate !== driveStartDate
            ? `${driveStartDate} \u2013 ${driveEndDate}`
            : driveStartDate
        : '';
    const pickerTimeRange = driveStartTime
        ? driveEndTime && driveEndTime !== driveStartTime
            ? `${driveStartTime} \u2013 ${driveEndTime}`
            : driveStartTime
        : '';
    return {
        sourceUrl: (values.sourceUrl ?? '').trim(),
        // No apply-link input: the server falls back to the job link
        // (community.service.ts: applyLink = applyUrl ?? sourceUrl), and
        // stale keys from old drafts must never submit invisibly.
        applyUrl: undefined,
        title: (values.title ?? '').trim(),
        company: (values.company ?? '').trim() || undefined,
        category: 'EMPLOYMENT',
        recruitmentMethod: isWalkIn ? 'WALK_IN' : 'REGULAR',
        employmentTypes: oppType === 'INTERNSHIP' ? 'INTERNSHIP' : null,
        description: (values.description ?? '').trim() || undefined,
        locations: (values.locations ?? '').trim() ? csv(values.locations).slice(0, 15) : undefined,
        workMode: (values.workMode ?? '') as WorkMode | '' as WorkMode | null,
        salaryRange: null,
        salaryMin: numOrNull(values.salaryMin ?? ''),
        salaryMax: numOrNull(values.salaryMax ?? ''),
        stipend: (values.stipend ?? '').trim() || null,
        experienceMin: (values.experienceMin ?? '').trim() === '' ? null : Number(values.experienceMin),
        experienceMax: (values.experienceMax ?? '').trim() === '' ? null : Number(values.experienceMax),
        requiredSkills: (values.requiredSkills ?? '').trim() ? csv(values.requiredSkills) : undefined,
        tags: (values.tags ?? '').trim() ? csv(values.tags).slice(0, 20) : undefined,
        allowedCourses: (values.allowedCourses ?? '').trim() ? csv(values.allowedCourses).slice(0, 20) : undefined,
        allowedPassoutYears: years.length ? years : undefined,
        jobFunction: (values.jobFunction ?? '').trim() || null,
        selectionProcess: (values.selectionProcess ?? '').trim() || null,
        notesHighlights: (values.notesHighlights ?? '').trim() || null,
        expiresAt: (values.expiresAt ?? '').trim() || null,
        dateRange: pickerDateRange || (values.dateRange ?? '').trim() || null,
        timeRange: pickerTimeRange || (values.timeRange ?? '').trim() || null,
        venueAddress: (values.venueAddress ?? '').trim() || null,
        submitterName: (values.submitterName ?? '').trim() || null,
        contact: (values.contact ?? '').trim() || null,
    };
}

export function buildInterviewExperiencePayload(
    values: Record<string, string>,
    rounds: Array<{ name: string; questions: string }>,
) {
    const { slug: iexSlug } = extractOpportunitySlug(values.opportunitySlug ?? '');
    return {
        opportunityId: iexSlug,
        role: (values.iexRole ?? '').trim(),
        batch: values.iexBatch ? Number(values.iexBatch) : undefined,
        difficulty: (values.iexDifficulty || undefined) as
            | 'EASY'
            | 'MEDIUM'
            | 'HARD'
            | 'VERY_HARD'
            | undefined,
        result: (values.iexResult || undefined) as
            | 'SELECTED'
            | 'REJECTED'
            | 'WAITING'
            | 'WITHDRAWN'
            | undefined,
        overallNotes: (values.iexNotes ?? '').trim() || undefined,
        rounds: rounds
            .filter((r) => r.name.trim())
            .map((r) => ({
                name: r.name.trim(),
                questions: r.questions.split('\n').map((q) => q.trim()).filter(Boolean),
            })),
    };
}
