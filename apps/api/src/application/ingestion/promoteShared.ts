/**
 * Shared promote types and row-parsing helpers.
 *
 * Extracted verbatim from promote.ts. The promote facade (promote.ts)
 * re-exports the Promote* types from here; the gate, payload, publish,
 * candidates and cycle modules import the helpers. Nothing here may
 * import from promote.ts: that facade imports the cycle, so an import
 * back would be a cycle.
 */

export type PromoteSource = 'processed_jobs' | 'discovered_jobs';

/** Why a candidate was not published. */
export type PromoteHoldReason =
    | 'stale'
    | 'untrusted-host'
    | 'no-apply-link'
    | 'incomplete-listing'
    | 'drive-without-date'
    | 'drive-without-venue'
    | 'drive-without-contact'
    | 'already-published'
    | 'existing-draft';

export interface PromoteHold {
    source: PromoteSource;
    id: string;
    applyLink: string | null;
    hostname: string | null;
    reason: PromoteHoldReason;
    detail: string;
}

export interface PromoteReport {
    /** Rows read from the legacy ingestion database. */
    scanned: number;
    /** Rows that passed every gate and are now live. */
    published: number;
    /** Rows that passed the gates but were already live (idempotent re-run). */
    alreadyPublished: number;
    /** Rows held back by a gate. */
    held: number;
    /** Rows that failed to write. */
    failed: number;
    /** Rows skipped because they were not candidates (bad shape, no link). */
    skipped: number;
    holds: PromoteHold[];
    durationMs: number;
}

export interface PromoteOptions {
    /** Maximum number of rows read per source table. */
    limit?: number;
    /**
     * How old a candidate may be, in days. Defaults to
     * `PROMOTE_MAX_AGE_DAYS` (14) or 14 when the env var is unset.
     */
    maxAgeDays?: number;
    /** When true, nothing is written. The report still shows what would happen. */
    dryRun?: boolean;
}

/** A legacy `processed_jobs` row, as far as this module needs it. */
export interface ProcessedJobCandidate {
    id: string;
    title: string | null;
    company: string | null;
    description: string | null;
    type: string | null;
    apply_link: string | null;
    source_url: string | null;
    company_website: string | null;
    company_logo_url: string | null;
    locations: string[] | null;
    structured_locations: unknown;
    required_skills: string[] | null;
    allowed_degrees: string[] | null;
    allowed_courses: string[] | null;
    allowed_specializations: string[] | null;
    allowed_passout_years: number[] | null;
    work_mode: string | null;
    experience_min: number | null;
    experience_max: number | null;
    salary_range: string | null;
    salary_period: string | null;
    employment_type: string | null;
    job_function: string | null;
    incentives: string | null;
    selection_process: string | null;
    notes_highlights: string | null;
    application_details: unknown;
    walk_in_details: unknown;
    updated_at: Date | null;
    created_at: Date | null;
}

/** A legacy `discovered_jobs` row, as far as this module needs it. */
export interface DiscoveredJobCandidate {
    id: string;
    title: string | null;
    company: string | null;
    description: string | null;
    apply_link: string | null;
    source_url: string | null;
    company_url: string | null;
    company_logo_url: string | null;
    location: string | null;
    location_city: string | null;
    employment_type: string | null;
    experience_years: number | null;
    salary_min: number | null;
    salary_max: number | null;
    salary_currency: string | null;
    salary_interval: string | null;
    skills: string | null;
    posted_at: string | null;
    venue_address: string | null;
    cluster_name: string | null;
    latitude: number | null;
    longitude: number | null;
    walkin_date: string | null;
    walkin_time: string | null;
    reporting_time: string | null;
    contact_person: string | null;
    contact_phone: string | null;
    required_docs: string | null;
    updated_at: Date | null;
    created_at: Date | null;
}

/** Parse a JSONB column that node-pg may hand back as a string. */
export function parseJsonColumn(value: unknown): Record<string, unknown> {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        return value as Record<string, unknown>;
    }
    if (typeof value === 'string' && value.trim().length > 0) {
        try {
            const parsed = JSON.parse(value);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                return parsed as Record<string, unknown>;
            }
        } catch {
            return {};
        }
    }
    return {};
}

export function asStringArray(value: unknown): string[] {
    if (Array.isArray(value)) return value.map((entry) => String(entry)).filter(Boolean);
    if (typeof value === 'string' && value.trim().length > 0) {
        return value.split(',').map((entry) => entry.trim()).filter(Boolean);
    }
    return [];
}

export function asTrimmedString(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
}

/** A URL that the listing contract will accept, or null. */
export function asHttpUrl(value: unknown): string | null {
    const trimmed = asTrimmedString(value);
    if (!trimmed) return null;
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
        return parsed.toString();
    } catch {
        return null;
    }
}

/** The drive facts of a row, however they were stored. */
export interface DriveFacts {
    dates: string[];
    dateRange: string | null;
    timeRange: string | null;
    venueAddress: string | null;
    reportingTime: string | null;
    contactPerson: string | null;
    contactPhone: string | null;
    requiredDocuments: string[];
    city: string | null;
    clusterName: string | null;
    latitude: number | null;
    longitude: number | null;
}

export function readDriveFacts(
    walkInDetails: unknown,
    fallback: Partial<DriveFacts> = {},
): DriveFacts {
    const details = parseJsonColumn(walkInDetails);
    return {
        dates: asStringArray(details.dates),
        dateRange: asTrimmedString(details.dateRange) ?? fallback.dateRange ?? null,
        timeRange: asTrimmedString(details.timeRange) ?? fallback.timeRange ?? null,
        venueAddress: asTrimmedString(details.venueAddress) ?? fallback.venueAddress ?? null,
        reportingTime: asTrimmedString(details.reportingTime) ?? fallback.reportingTime ?? null,
        contactPerson: asTrimmedString(details.contactPerson) ?? fallback.contactPerson ?? null,
        contactPhone: asTrimmedString(details.contactPhone) ?? fallback.contactPhone ?? null,
        requiredDocuments: asStringArray(details.requiredDocuments ?? fallback.requiredDocuments),
        city: fallback.city ?? null,
        clusterName: fallback.clusterName ?? null,
        latitude: fallback.latitude ?? null,
        longitude: fallback.longitude ?? null,
    };
}
