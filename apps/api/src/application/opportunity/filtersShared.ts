/**
 * Shared constants, enum allowlists, raw-input normalizers and the
 * normalized filter shape behind `./filters`.
 *
 * `./filtersParse` normalizes raw query params with the helpers here, and
 * `./filtersSql` reads the resulting `OpportunityFilters`. This module is a
 * leaf: it imports no sibling, and nothing here imports the `./filters`
 * facade, so there is no cycle.
 *
 * Helpers and constants that were private to the pre-split `filters.ts`
 * are exported from here for sibling use only; the facade deliberately
 * re-exports just the previously public names, so they do not leak.
 */

import {
    OpportunityCategory,
    EmploymentType,
    RecruitmentMethod,
    WorkMode,
    Sector,
    ExperienceLevel,
    EducationLevel,
    Availability,
    OpportunitySourceKind,
    OpportunityTrustLevel,
} from '@fresherflow/database';

/** The enums are generated from the schema; this allowlist is not. */
function enumValues<T extends Record<string, string>>(e: T): Set<string> {
    return new Set(Object.values(e));
}

export const CATEGORY_VALUES = enumValues(OpportunityCategory);
export const EMPLOYMENT_TYPE_VALUES = enumValues(EmploymentType);
export const RECRUITMENT_METHOD_VALUES = enumValues(RecruitmentMethod);
export const WORK_MODE_VALUES = enumValues(WorkMode);
export const SECTOR_VALUES = enumValues(Sector);
export const EXPERIENCE_LEVEL_VALUES = enumValues(ExperienceLevel);
export const DEGREE_VALUES = enumValues(EducationLevel);
export const AVAILABILITY_VALUES = enumValues(Availability);
export const SOURCE_KIND_VALUES = enumValues(OpportunitySourceKind);
export const TRUST_LEVEL_VALUES = enumValues(OpportunityTrustLevel);

/** Public sort keys are allowlisted so `sort` can never reach SQL as a fragment. */
export const SEARCH_SORT_KEYS = [
    'relevance',
    'newest',
    'oldest',
    'salary_high',
    'salary_low',
    'deadline',
] as const;
export type SearchSortKey = (typeof SEARCH_SORT_KEYS)[number];

export const MAX_SEARCH_LIMIT = 50;
export const MAX_SEARCH_PAGE = 100;
export const MAX_SEARCH_OFFSET = 5000;
export const MAX_SALARY = 100_000_000;
export const MAX_TAG_LENGTH = 60;
export const MAX_LIST_VALUES = 25;
export const MAX_QUERY_LENGTH = 200;

/** Rejects absurd input before it can reach the query planner. */
export const MAX_FILTER_STRING = 200;

/** Split a repeated or comma-separated query param into trimmed pieces. */
export function toList(value: unknown): string[] {
    const raw = Array.isArray(value) ? value : [value];
    const out: string[] = [];
    for (const entry of raw) {
        if (typeof entry !== 'string') continue;
        // Cap the input length before splitting so a 1MB param cannot blow up.
        if (entry.length > MAX_FILTER_STRING) continue;
        for (const piece of entry.split(',')) {
            const trimmed = piece.trim();
            if (trimmed.length > 0) out.push(trimmed);
            if (out.length >= MAX_LIST_VALUES) return out;
        }
    }
    return out;
}

/** Enum tokens are case- and separator-insensitive: `full-time` -> FULL_TIME. */
function normalizeEnumToken(value: string): string {
    return value.trim().toUpperCase().replace(/[\s-]+/g, '_');
}

export function toEnumList(value: unknown, allowed: Set<string>): string[] {
    const out: string[] = [];
    for (const piece of toList(value)) {
        const normalized = normalizeEnumToken(piece);
        if (allowed.has(normalized) && !out.includes(normalized)) out.push(normalized);
        if (out.length >= MAX_LIST_VALUES) break;
    }
    return out;
}

/**
 * Free-text list values (skills, courses, tags) are NOT enums, so they cannot
 * be allowlisted. Cap them and strip characters that would change the meaning
 * of a Postgres LIKE pattern.
 */
export function toTextList(value: unknown, maxLength: number): string[] {
    const out: string[] = [];
    for (const piece of toList(value)) {
        const cleaned = piece.replace(/[%_\\]/g, '').slice(0, maxLength).trim();
        if (cleaned.length >= 2 && !out.includes(cleaned)) out.push(cleaned);
        if (out.length >= MAX_LIST_VALUES) break;
    }
    return out;
}

export function toNumber(value: unknown): number | undefined {
    if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
    if (typeof value !== 'string') return undefined;
    const trimmed = value.trim();
    if (!/^-?\d+(\.\d+)?$/.test(trimmed)) return undefined;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : undefined;
}

export function toInt(value: unknown, bounds: { min: number; max: number }): number | undefined {
    const parsed = toNumber(value);
    if (parsed === undefined) return undefined;
    const rounded = Math.trunc(parsed);
    if (rounded < bounds.min || rounded > bounds.max) return undefined;
    return rounded;
}

/** A finite decimal within range. Rejects 0,0 which is a missing-coordinate artefact. */
export function toCoord(value: unknown, bound: number): number | undefined {
    const parsed = toNumber(value);
    if (parsed === undefined) return undefined;
    if (Math.abs(parsed) > bound) return undefined;
    if (parsed === 0) return undefined;
    return parsed;
}

export function toNumberInRange(
    value: unknown,
    bounds: { min: number; max: number }
): number | undefined {
    const parsed = toNumber(value);
    if (parsed === undefined) return undefined;
    if (parsed < bounds.min || parsed > bounds.max) return undefined;
    return parsed;
}

/**
 * Accepts an ISO date, or a `+7d` / `+2w` style relative deadline.
 * Returns undefined rather than an Invalid Date, because an invalid Date
 * would become `NaN` in the SQL template literal.
 */
export function toDate(value: unknown, now: Date): Date | undefined {
    if (typeof value !== 'string') return undefined;
    const trimmed = value.trim();
    if (trimmed.length === 0 || trimmed.length > 40) return undefined;

    const relative = /^\+?(\d{1,4})([hdwmy])$/i.exec(trimmed);
    if (relative) {
        const amount = Number(relative[1]);
        const unitMs: Record<string, number> = {
            h: 3600_000,
            d: 86_400_000,
            w: 604_800_000,
            m: 2_592_000_000,
            y: 31_536_000_000,
        };
        const ms = unitMs[relative[2].toLowerCase()];
        return new Date(now.getTime() + amount * ms);
    }

    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

export function toSortKey(raw: unknown): SearchSortKey {
    const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    const aliases: Record<string, SearchSortKey> = {
        '': 'relevance',
        relevance: 'relevance',
        best: 'relevance',
        newest: 'newest',
        recent: 'newest',
        latest: 'newest',
        date: 'newest',
        oldest: 'oldest',
        salary: 'salary_high',
        salary_high: 'salary_high',
        salary_desc: 'salary_high',
        salary_low: 'salary_low',
        salary_asc: 'salary_low',
        deadline: 'deadline',
        closing: 'deadline',
        closing_soon: 'deadline',
    };
    return aliases[value] ?? 'relevance';
}

/** Normalized, DB-ready filter set. Arrays are always defined, possibly empty. */
export interface OpportunityFilters {
    query: string;
    category: string[];
    employmentTypes: string[];
    recruitmentMethods: string[];
    workModes: string[];
    sectors: string[];
    experienceLevels: string[];
    degrees: string[];
    courses: string[];
    specializations: string[];
    passoutYears: number[];
    availabilities: string[];
    skills: string[];
    locations: string[];
    applicantLocations: string[];
    sourceKinds: string[];
    trustLevels: string[];
    tags: string[];
    /**
     * Drive discovery. Backed by the denormalised `nextDriveAt` / `driveCity`
     * columns on Opportunity, because `DriveDetails.dates` is an unindexable
     * `DateTime[]` and `city` sits behind a 1:1 relation.
     *
     * `driveCity` is the drive's own city, which can differ from
     * `Opportunity.locations` (a drive may list "Hyderabad, Pune" as
     * locations but be held in one physical venue).
     */
    driveCity?: string;
    /** Drives with a date on or after this instant. */
    driveFrom?: Date;
    /** Drives with a date on or before this instant. */
    driveTo?: Date;
    /** Shorthand for "next N days", applied when `driveFrom`/`driveTo` are absent. */
    driveWithinDays?: number;
    /** Origin for a radius search, paired with `driveRadiusKm`. */
    driveLat?: number;
    driveLng?: number;
    driveRadiusKm?: number;
    experienceMin?: number;
    experienceMax?: number;
    salaryMin?: number;
    salaryMax?: number;
    passoutYearMin?: number;
    passoutYearMax?: number;
    postedWithinDays?: number;
    deadlineBefore?: Date;
    expiresAfter?: Date;
    siteMode: 'private' | 'govt';
    sort: SearchSortKey;
    page: number;
    limit: number;
    offset: number;
}
