import { apiFetch, jsonHeaders } from '../http/client.js';
import { asNonBlankText, asNumber, asTextList } from '../coerce.js';
import { readBoundedText } from '../http/readBoundedText.js';
import { buildQueryString } from '../http/queryString.js';
import { createTimeoutSignal } from '../http/timeoutSignal.js';

/**
 * The signed-in candidate's own data: profile, bookmarks, applications.
 *
 * Every call is scoped by the caller's token on the API side, so nothing here
 * takes a user id. The module deliberately narrows what the API returns:
 * `GET /api/profile` carries date of birth, gender and reservation category for
 * government eligibility, and none of that belongs in a tool result the model
 * repeats back (OpenAI review rejects unnecessary personal data).
 */

// ─── profile ─────────────────────────────────────────────────────────────────

/** The profile fields a job search actually needs. No identity or demographic data. */
export type MyProfile = {
    completionPercentage: number;
    educationLevel: string | null;
    gradCourse: string | null;
    gradSpecialization: string | null;
    gradYear: number | null;
    pgCourse: string | null;
    pgSpecialization: string | null;
    pgYear: number | null;
    tenthYear: number | null;
    twelfthYear: number | null;
    interestedIn: string[];
    preferredCities: string[];
    workModes: string[];
    availability: string | null;
    skills: string[];
    headline: string | null;
    about: string | null;
    githubUrl: string | null;
    linkedinUrl: string | null;
    portfolioUrl: string | null;
    expectedCtc: number | null;
    openToRecruiters: boolean | null;
    collegeName: string | null;
    collegeState: string | null;
    collegeId: string | null;
    firstName: string | null;
    lastName: string | null;
    currentCity: string | null;
    avatarUrl: string | null;
    profilePublishedAt: string | null;
    resumeUrl: string | null;
    willingToRelocate: boolean | null;
};

type RawProfile = Record<string, unknown> & { completionPercentage?: unknown };

// Unknown narrowing (asNonBlankText / asNumber / asTextList) lives in ../coerce.js.
// asNonBlankText is the former local text helper: whitespace-only -> null, survivors untrimmed.

/** One profile payload as the tools return it; demographic keys are dropped. */
export function toMyProfile(profile: RawProfile): MyProfile {
    return {
        completionPercentage: asNumber(profile.completionPercentage) ?? 0,
        educationLevel: asNonBlankText(profile.educationLevel),
        gradCourse: asNonBlankText(profile.gradCourse),
        gradSpecialization: asNonBlankText(profile.gradSpecialization),
        gradYear: asNumber(profile.gradYear),
        pgCourse: asNonBlankText(profile.pgCourse),
        pgSpecialization: asNonBlankText(profile.pgSpecialization),
        pgYear: asNumber(profile.pgYear),
        tenthYear: asNumber(profile.tenthYear),
        twelfthYear: asNumber(profile.twelfthYear),
        interestedIn: asTextList(profile.interestedIn),
        preferredCities: asTextList(profile.preferredCities),
        workModes: asTextList(profile.workModes),
        availability: asNonBlankText(profile.availability),
        skills: asTextList(profile.skills),
        headline: asNonBlankText(profile.headline),
        about: asNonBlankText(profile.about),
        githubUrl: asNonBlankText(profile.githubUrl),
        linkedinUrl: asNonBlankText(profile.linkedinUrl),
        portfolioUrl: asNonBlankText(profile.portfolioUrl),
        expectedCtc: asNumber(profile.expectedCtc),
        openToRecruiters: typeof profile.openToRecruiters === 'boolean' ? profile.openToRecruiters : null,
        collegeName: asNonBlankText(profile.collegeName),
        collegeState: asNonBlankText(profile.collegeState),
        collegeId: asNonBlankText(profile.collegeId),
        firstName: asNonBlankText(profile.firstName),
        lastName: asNonBlankText(profile.lastName),
        currentCity: asNonBlankText(profile.currentCity),
        avatarUrl: asNonBlankText(profile.avatarUrl),
        profilePublishedAt: asNonBlankText(profile.profilePublishedAt),
        resumeUrl: asNonBlankText(profile.resumeUrl),
        willingToRelocate: typeof profile.willingToRelocate === 'boolean' ? profile.willingToRelocate : null,
    };
}

/** The caller's profile, or null when the account has not created one yet. */
export async function getMyProfile(): Promise<MyProfile | null> {
    const data = await apiFetch<{ profile?: RawProfile | null }>('/api/profile');
    return data.profile ? toMyProfile(data.profile) : null;
}

/** Fields update_my_profile may change. Demographics are deliberately absent. */
export type ProfileChanges = {
    headline?: string | null;
    educationLevel?: string;
    tenthYear?: number;
    twelfthYear?: number;
    gradCourse?: string;
    gradSpecialization?: string;
    gradYear?: number;
    pgCourse?: string;
    pgSpecialization?: string;
    pgYear?: number;
    interestedIn?: string[];
    preferredCities?: string[];
    workModes?: string[];
    availability?: string;
    skills?: string[];
    about?: string | null;
    githubUrl?: string | null;
    linkedinUrl?: string | null;
    portfolioUrl?: string | null;
    expectedCtc?: number | null;
    openToRecruiters?: boolean;
    collegeName?: string | null;
    collegeState?: string | null;
    collegeId?: string | null;
    firstName?: string;
    lastName?: string;
    currentCity?: string | null;
    avatarUrl?: string | null;
    resumeUrl?: string | null;
    willingToRelocate?: boolean;
};

/**
 * Partial profile update via the comprehensive PUT, which only writes fields
 * that are present (see profileUpdateSchema / ProfileService.updateProfile).
 * The response is narrowed through toMyProfile like every other profile read,
 * so demographic fields the API returns never reach a tool result.
 */
export async function updateMyProfile(changes: ProfileChanges): Promise<MyProfile> {
    const data = await apiFetch<{ profile?: RawProfile | null }>('/api/profile', {
        method: 'PUT',
        headers: jsonHeaders(),
        body: JSON.stringify(changes),
    });
    if (!data.profile) throw new Error('FresherFlow did not return the updated profile. Try again.');
    return toMyProfile(data.profile);
}

/** One username-check response as the tools return it; anything but strict true is unavailable. */
export function toUsernameAvailability(data: { available?: unknown; reason?: unknown }): { available: boolean; reason: string | null } {
    return { available: data.available === true, reason: asNonBlankText(data.reason) };
}

/** Username availability from the same endpoint the web profile editor uses. */
export async function checkUsername(username: string): Promise<{ available: boolean; reason: string | null }> {
    const query = buildQueryString([['username', username]]);
    const data = await apiFetch<{ available?: unknown; reason?: unknown }>(`/api/profile/username/check${query}`);
    return toUsernameAvailability(data);
}

/** One username-claim response as the tools return it; the requested username is the fallback. */
export function toClaimedUsername(data: { username?: unknown; message?: unknown }, username: string): { username: string; message: string | null } {
    return { username: asNonBlankText(data.username) ?? username, message: asNonBlankText(data.message) };
}

/** Claim a username for the caller's public profile URL. API enforces its cooldown. */
export async function claimUsername(username: string): Promise<{ username: string; message: string | null }> {
    const data = await apiFetch<{ username?: unknown; message?: unknown }>('/api/profile/username/claim', {
        method: 'POST',
        headers: jsonHeaders(),
        body: JSON.stringify({ username }),
    });
    return toClaimedUsername(data, username);
}

/** One publish response as the tools return it; a missing confirmation throws, as before. */
export function toPublishedProfile(data: { publishedAt?: unknown; boostedUntil?: unknown }): { publishedAt: string; boostedUntil: string | null } {
    const publishedAt = asNonBlankText(data.publishedAt);
    if (!publishedAt) throw new Error('FresherFlow did not confirm publishing. Try again.');
    return { publishedAt, boostedUntil: asNonBlankText(data.boostedUntil) };
}

/** POST /api/profile/publish — creates the permanent public profile URL + boost window. */
export async function publishMyProfile(): Promise<{ publishedAt: string; boostedUntil: string | null }> {
    const data = await apiFetch<{ publishedAt?: unknown; boostedUntil?: unknown }>('/api/profile/publish', { method: 'POST' });
    return toPublishedProfile(data);
}
// ─── college search (public website route, same contract as the web editor) ──

export type CollegeHit = {
    id: string | null;
    name: string;
    district: string | null;
    type: string | null;
    state: string | null;
    /** Deterministic match quality vs the query, so callers never guess: exact > acronym > prefix > contains > district; 'listed' when no query was given. */
    match: 'exact' | 'acronym' | 'prefix' | 'contains' | 'district' | 'listed';
};

/** Lowercased search text with non-alphanumeric runs collapsed to one space. */
export function normalizeCollegeText(value: string): string {
    return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

/** Initials of the name's whitespace/comma/hyphen-separated words, stopwords dropped. */
export function collegeAcronym(name: string): string {
    const stopWords = new Set(['of', 'and', 'in', 'for', 'the', 'at', '&']);
    return name.toLowerCase().split(/[\s,-]+/)
        .filter((word) => word.length > 0 && !stopWords.has(word))
        .map((word) => word[0])
        .join('');
}

/** Deterministic match quality of a college name (and district) against the query. */
export function collegeMatch(name: string, district: string | null, q: string | undefined): CollegeHit['match'] {
    const query = q ? normalizeCollegeText(q) : '';
    if (!query) return 'listed';
    const nameNorm = normalizeCollegeText(name);
    if (nameNorm === query) return 'exact';
    if (collegeAcronym(name) === query) return 'acronym';
    if (nameNorm.startsWith(query)) return 'prefix';
    if (nameNorm.includes(query)) return 'contains';
    if (district && normalizeCollegeText(district).includes(query)) return 'district';
    return 'contains';
}

/** One colleges-search row as the tools return it; null when the row has no usable name. */
export function toCollegeHit(row: unknown, q: string | undefined): CollegeHit | null {
    if (row === null || typeof row !== 'object') return null;
    const record = row as Record<string, unknown>;
    const name = asNonBlankText(record.name);
    return name ? {
        id: asNonBlankText(record.id),
        name,
        district: asNonBlankText(record.district),
        type: asNonBlankText(record.type),
        state: asNonBlankText(record.state),
        match: collegeMatch(name, asNonBlankText(record.district), q),
    } : null;
}

/** The colleges-search payload as hits; a non-array payload is an empty list. */
export function toCollegeHits(rows: unknown, q: string | undefined): CollegeHit[] {
    if (!Array.isArray(rows)) return [];
    return rows.flatMap((row) => {
        const hit = toCollegeHit(row, q);
        return hit ? [hit] : [];
    });
}

/**
 * Search the colleges dataset behind the web profile editor
 * (`GET {site}/api/colleges/search`, backed by the per-state college files).
 * Public and anonymous; the MCP worker calls the configured public site origin.
 */
export async function searchColleges(
    input: { q?: string; state?: string; limit?: number },
    siteUrl: string,
): Promise<CollegeHit[]> {
    if (!siteUrl) throw new Error('Public site URL is not configured.');
    const query = buildQueryString([
        ['q', input.q || undefined],
        ['state', input.state || undefined],
        ['limit', input.limit ?? 15],
    ]);
    const url = new URL(`/api/colleges/search${query}`, siteUrl);

    const { signal, clear } = createTimeoutSignal(10_000);
    try {
        const response = await fetch(url, {
            headers: { Accept: 'application/json' },
            redirect: 'manual',
            signal,
        });
        if (response.status !== 200) {
            await response.body?.cancel();
            throw new Error(`College search failed (${response.status}).`);
        }
        const parsed = JSON.parse(await readBoundedText(response, 1_048_576)) as unknown;
        return toCollegeHits(parsed, input.q);
    } finally {
        clear();
    }
}
// ─── demographics (write-only through MCP) ───────────────────────────────────

/**
 * Government-eligibility demographics. Write-only through MCP by design:
 * get_my_profile never reads these back, so the update tool previews against
 * "not shown" instead of echoing sensitive values into tool results.
 */
export type DemographicsChanges = {
    dob?: string | null;
    gender?: string | null;
    category?: string | null;
    isPwBD?: boolean | null;
    isExServicemen?: boolean | null;
    homeState?: string | null;
};

/** PUT /api/profile/demographics. Response narrowed like every profile call. */
export async function updateDemographics(changes: DemographicsChanges): Promise<MyProfile> {
    const data = await apiFetch<{ profile?: RawProfile | null }>('/api/profile/demographics', {
        method: 'PUT',
        headers: jsonHeaders(),
        body: JSON.stringify(changes),
    });
    if (!data.profile) throw new Error('FresherFlow did not return the updated profile. Try again.');
    return toMyProfile(data.profile);
}

// ─── public profile (any candidate, by username) ─────────────────────────────

export type PublicProfileView = {
    username: string | null;
    fullName: string | null;
    profile: Record<string, unknown> | null;
    projects: Record<string, unknown>[];
};

/**
 * GET /api/profile/public/:username. The API returns an explicit public
 * allowlist (demographics and resumeUrl excluded server-side); this mapper
 * additionally strips internal ids before anything reaches a tool result.
 */
export function toPublicProfile(data: {
    user?: { username?: unknown; fullName?: unknown };
    profile?: Record<string, unknown> | null;
    projects?: unknown;
}): PublicProfileView | null {
    if (!data.profile) return null;
    const profile: Record<string, unknown> = { ...data.profile };
    delete profile.id;
    delete profile.userId;
    // Defence in depth: the public API already excludes these, but never pass
    // sensitive fields through even if an upstream shape changes.
    for (const sensitive of ['dob', 'gender', 'category', 'isPwBD', 'isExServicemen', 'resumeUrl', 'visibility', 'profilePublic']) {
        delete profile[sensitive];
    }
    const projects = (Array.isArray(data.projects) ? data.projects : [])
        .filter((row): row is Record<string, unknown> => row !== null && typeof row === 'object')
        .map((row) => {
            const clean: Record<string, unknown> = { ...row };
            delete clean.userId;
            return clean;
        });
    return {
        username: asNonBlankText(data.user?.username),
        fullName: asNonBlankText(data.user?.fullName),
        profile,
        projects,
    };
}

export async function getPublicProfile(username: string): Promise<PublicProfileView | null> {
    const data = await apiFetch<{
        user?: { username?: unknown; fullName?: unknown };
        profile?: Record<string, unknown> | null;
        projects?: unknown;
    }>(`/api/profile/public/${encodeURIComponent(username)}`);
    return toPublicProfile(data);
}

// ─── candidate projects ──────────────────────────────────────────────────────

export type MyProject = {
    id: string;
    title: string;
    description: string | null;
    githubUrl: string | null;
    liveUrl: string | null;
    skills: string[];
    order: number;
};

export type ProjectInput = {
    title?: string;
    description?: string | null;
    githubUrl?: string | null;
    liveUrl?: string | null;
    skills?: string[];
    order?: number;
};

/** One candidate-project row as the tools return it. */
export function toMyProject(row: Record<string, unknown>): MyProject {
    return {
        id: String(row.id ?? ''),
        title: asNonBlankText(row.title) ?? '',
        description: asNonBlankText(row.description),
        githubUrl: asNonBlankText(row.githubUrl),
        liveUrl: asNonBlankText(row.liveUrl),
        skills: asTextList(row.skills),
        order: asNumber(row.order) ?? 0,
    };
}

/** The projects payload as the tools return it; a non-array payload is an empty list. */
export function toMyProjects(rows: unknown): MyProject[] {
    if (!Array.isArray(rows)) return [];
    return rows
        .filter((row): row is Record<string, unknown> => row !== null && typeof row === 'object')
        .map(toMyProject);
}

/** GET /api/candidate/projects — the caller's portfolio projects, in order. */
export async function listMyProjects(): Promise<MyProject[]> {
    const data = await apiFetch<{ data?: unknown }>('/api/candidate/projects');
    return toMyProjects(data.data);
}

/** POST /api/candidate/projects */
export async function addProject(input: Required<Pick<ProjectInput, 'title'>> & ProjectInput): Promise<MyProject> {
    const data = await apiFetch<{ data?: Record<string, unknown> }>('/api/candidate/projects', {
        method: 'POST',
        headers: jsonHeaders(),
        body: JSON.stringify(input),
    });
    if (!data.data) throw new Error('FresherFlow did not return the created project. Try again.');
    return toMyProject(data.data);
}

/** PATCH /api/candidate/projects/:id — partial; returns lint-free confirmation only, callers re-list to read back. */
export async function updateProject(id: string, changes: ProjectInput): Promise<void> {
    await apiFetch<{ success?: unknown }>(`/api/candidate/projects/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: jsonHeaders(),
        body: JSON.stringify(changes),
    });
}

/** DELETE /api/candidate/projects/:id (scoped to the caller server-side). */
export async function deleteProject(id: string): Promise<void> {
    await apiFetch<unknown>(`/api/candidate/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
// ─── saved jobs ──────────────────────────────────────────────────────────────

export type SavedJob = {
    id: string;
    slug: string | null;
    title: string;
    company: string;
    locations: string[];
    employmentTypes: string[];
    workMode: string | null;
    expiresAt: string | null;
    applyLink: string | null;
    url: string | null;
};

type RawOpportunity = Record<string, unknown>;

/** One saved-listing row as the tools return it, with its canonical URL. */
export function toSavedJob(row: RawOpportunity, siteUrl: string): SavedJob {
    const slug = asNonBlankText(row.slug);
    return {
        id: String(row.id ?? ''),
        slug,
        title: asNonBlankText(row.title) ?? '',
        company: asNonBlankText(row.company) ?? '',
        locations: asTextList(row.locations),
        employmentTypes: asTextList(row.employmentTypes),
        workMode: asNonBlankText(row.workMode),
        expiresAt: asNonBlankText(row.expiresAt),
        applyLink: asNonBlankText(row.applyLink),
        url: slug ? `${siteUrl}/jobs/${encodeURIComponent(slug)}` : null,
    };
}

/** One saved-jobs page as the tools return it; a missing total falls back to the row count. */
export function toSavedJobsPage(data: {
    opportunities?: unknown;
    total?: unknown;
    hasMore?: unknown;
}, siteUrl: string): { jobs: SavedJob[]; total: number; truncated: boolean } {
    const rows = Array.isArray(data.opportunities) ? data.opportunities as RawOpportunity[] : [];
    const total = typeof data.total === 'number' ? data.total : rows.length;
    return {
        jobs: rows.map((row) => toSavedJob(row, siteUrl)),
        total,
        truncated: data.hasMore === true,
    };
}

/** Bookmarked listings, newest save first. The API caps a page at 50. */
export async function listSavedJobs(siteUrl: string): Promise<{ jobs: SavedJob[]; total: number; truncated: boolean }> {
    const data = await apiFetch<{
        opportunities?: unknown;
        total?: unknown;
        hasMore?: unknown;
    }>('/api/saved?limit=50');
    return toSavedJobsPage(data, siteUrl);
}

/** What one confirmed bookmark state should do next. Pure decision only — no fetch. */
export type BookmarkToggleDecision =
    | { action: 'return'; corrected: boolean }
    | { action: 'retry' }
    | { action: 'throw'; message: string };

/**
 * Decide after one toggle response, exactly as setJobSaved behaved inline:
 * attempt 1 throws its wording on a non-boolean, returns uncorrected on a
 * match, and retries once on a mismatch; attempt 2 throws its wording on
 * a non-boolean or mismatch and returns corrected on a match.
 */
export function decideBookmarkToggle(
    requestedSaved: boolean,
    confirmedSaved: unknown,
    attempt: 1 | 2,
): BookmarkToggleDecision {
    if (attempt === 1) {
        if (typeof confirmedSaved !== 'boolean') {
            return { action: 'throw', message: 'FresherFlow did not confirm the bookmark state. Try again.' };
        }
        return confirmedSaved === requestedSaved
            ? { action: 'return', corrected: false }
            : { action: 'retry' };
    }
    if (typeof confirmedSaved !== 'boolean' || confirmedSaved !== requestedSaved) {
        return { action: 'throw', message: 'FresherFlow could not confirm the bookmark state. Try again.' };
    }
    return { action: 'return', corrected: true };
}

/**
 * Put a bookmark in the requested state.
 *
 * `POST /api/saved/:id` is a toggle with no "set" variant and no single-item
 * read, so the first call may land on the opposite state when the user asks for
 * the one it was already in. In that case one more toggle is the correct
 * correction, and the second response is the state we report. Two calls bound
 * the work; a third would mean the API is not behaving and must be surfaced.
 */
export async function setJobSaved(
    identifier: string,
    saved: boolean,
): Promise<{ saved: boolean; corrected: boolean }> {
    const toggle = () => apiFetch<{ saved?: unknown }>(
        `/api/saved/${encodeURIComponent(identifier)}`,
        { method: 'POST' },
    );

    const first = await toggle();
    const firstDecision = decideBookmarkToggle(saved, first.saved, 1);
    if (firstDecision.action === 'throw') throw new Error(firstDecision.message);
    if (firstDecision.action === 'return') return { saved, corrected: firstDecision.corrected };

    const second = await toggle();
    const secondDecision = decideBookmarkToggle(saved, second.saved, 2);
    if (secondDecision.action === 'throw') throw new Error(secondDecision.message);
    // Attempt 2 never retries: a non-throw decision here is the corrected match.
    return { saved, corrected: true };
}

// ─── applications ────────────────────────────────────────────────────────────

export type ApplicationStage =
    | 'APPLIED' | 'REGISTERED' | 'IN_REVIEW' | 'ASSESSMENT' | 'INTERVIEW'
    | 'OFFERED' | 'ACCEPTED' | 'REJECTED' | 'WITHDRAWN' | 'SKIPPED' | 'PARTICIPATED';

export type MyApplication = {
    id: string;
    stage: string;
    appliedAt: string | null;
    updatedAt: string | null;
    opportunity: {
        id: string;
        slug: string | null;
        title: string;
        company: string;
        locations: string[];
        expiresAt: string | null;
        url: string | null;
    } | null;
};

type RawApplication = Record<string, unknown> & { opportunity?: RawOpportunity | null };

/** One application row as the tools return it, with its listing's canonical URL. */
export function toApplication(row: RawApplication, siteUrl: string): MyApplication {
    const opportunity = row.opportunity ?? null;
    const slug = opportunity ? asNonBlankText(opportunity.slug) : null;
    return {
        id: String(row.id ?? ''),
        stage: asNonBlankText(row.stage) ?? 'APPLIED',
        appliedAt: asNonBlankText(row.appliedAt),
        updatedAt: asNonBlankText(row.updatedAt),
        opportunity: opportunity
            ? {
                id: String(opportunity.id ?? ''),
                slug,
                title: asNonBlankText(opportunity.title) ?? '',
                company: asNonBlankText(opportunity.company) ?? '',
                locations: asTextList(opportunity.locations),
                expiresAt: asNonBlankText(opportunity.expiresAt),
                url: slug ? `${siteUrl}/jobs/${encodeURIComponent(slug)}` : null,
            }
            : null,
    };
}

/** One applications page as the tools return it; missing pagination defaults to page 1 of 1. */
export function toApplicationsPage(data: {
    data?: unknown;
    pagination?: { page?: unknown; pages?: unknown; total?: unknown };
}, siteUrl: string): { applications: MyApplication[]; total: number; page: number; hasMore: boolean } {
    const rows = Array.isArray(data.data) ? data.data as RawApplication[] : [];
    const pagination = data.pagination ?? {};
    const page = typeof pagination.page === 'number' ? pagination.page : 1;
    const pages = typeof pagination.pages === 'number' ? pagination.pages : 1;
    const total = typeof pagination.total === 'number' ? pagination.total : rows.length;
    return {
        applications: rows.map((row) => toApplication(row, siteUrl)),
        total,
        page,
        hasMore: page < pages,
    };
}

/** The caller's own application records, newest first. */
export async function listMyApplications(
    siteUrl: string,
    options: { stage?: ApplicationStage; limit?: number } = {},
): Promise<{ applications: MyApplication[]; total: number; page: number; hasMore: boolean }> {
    const query = buildQueryString([
        ['stage', options.stage || undefined],
        ['limit', options.limit || undefined],
    ]);

    const data = await apiFetch<{
        data?: unknown;
        pagination?: { page?: unknown; pages?: unknown; total?: unknown };
    }>(`/api/applications/me${query}`);
    return toApplicationsPage(data, siteUrl);
}
