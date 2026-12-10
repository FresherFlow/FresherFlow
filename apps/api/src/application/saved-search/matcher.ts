/**
 * Phase 7 — saved-search matcher (application layer, pure + where-builder).
 *
 * One matcher for personal queries. Search, feed, and saved-search execution
 * share filter semantics through `parseOpportunityFilters`; this module covers
 * the legacy `SavedSearchFilters` shape stored in `SavedSearch.filters` (a
 * serialized combo, not the full Phase 6 dimension set) so a saved search
 * filters identically to the live search that created it.
 *
 * Rooms NEVER use this matcher (community, not personal matching).
 */

import type { Prisma } from '@fresherflow/database';
import { EmploymentType, OpportunityStatus, RecruitmentMethod, Sector } from '@fresherflow/database';
import type { SavedSearchFilters } from '@fresherflow/types';

export interface MatchableOpportunity {
    id: string;
    company: string;
    locations: string[];
    tags?: string[] | null;
    requiredSkills?: string[] | null;
    allowedPassoutYears: number[];
    salaryMin?: number | null;
    salaryMax?: number | null;
    expiresAt?: Date | string | null;
    category?: string | null;
    sector?: string | null;
    employmentTypes?: string[] | null;
    recruitmentMethod?: string | null;
    workMode?: string | null;
    institutionIds?: string[];
}

function asDate(value: Date | string | null | undefined): Date | null {
    if (!value) return null;
    const d = value instanceof Date ? value : new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
}

function norm(value: string): string {
    return value.trim().toLowerCase();
}

/**
 * Pure predicate: does one opportunity satisfy one saved search?
 * Guards input length before any string work (CodeQL ReDoS hygiene).
 */
export function doesOpportunityMatchFilters(
    opportunity: MatchableOpportunity,
    filters: SavedSearchFilters
): boolean {
    if (filters.company && filters.company.length <= 120) {
        if (norm(opportunity.company) !== norm(filters.company)) return false;
    }

    if (filters.city && filters.city.length <= 80) {
        const want = norm(filters.city);
        const locations = (opportunity.locations ?? []).map(norm);
        if (!locations.includes(want)) return false;
    }

    if (filters.tag && filters.tag.length <= 80) {
        const want = norm(filters.tag);
        const tags = [...(opportunity.tags ?? []), ...(opportunity.requiredSkills ?? [])].map(norm);
        if (!tags.includes(want)) return false;
    }

    if (filters.batch !== undefined) {
        if (!opportunity.allowedPassoutYears.includes(filters.batch)) return false;
    }

    if (filters.minSalary !== undefined && filters.minSalary !== null) {
        const ceiling = opportunity.salaryMax ?? opportunity.salaryMin ?? null;
        // Undisclosed salary never excludes (matches search semantics).
        if (ceiling !== null && ceiling < filters.minSalary) return false;
    }

    if (filters.maxSalary !== undefined && filters.maxSalary !== null) {
        const floor = opportunity.salaryMin ?? null;
        if (floor !== null && floor > filters.maxSalary) return false;
    }

    if (filters.type) {
        const legacy = norm(filters.type);
        if (legacy === 'job' && opportunity.category !== 'EMPLOYMENT') return false;
        if (legacy === 'internship') {
            const types = opportunity.employmentTypes ?? [];
            if (opportunity.category !== 'EMPLOYMENT' || !types.includes('INTERNSHIP')) return false;
        }
        if (legacy === 'walkin' && opportunity.recruitmentMethod !== 'WALK_IN') return false;
        // Legacy 'government' never was a category (OpportunityCategory
        // has no GOVERNMENT member); it is the GOVERNMENT sector on
        // Opportunity.sector, mirroring resolveLegacyTypeFilter.
        if (legacy === 'government' && norm(opportunity.sector ?? '') !== 'government') return false;
    }

    if (filters.feedType) {
        const feed = norm(filters.feedType);
        if (feed === 'walkins' && opportunity.recruitmentMethod !== 'WALK_IN') return false;
        if (feed === 'internships') {
            const types = opportunity.employmentTypes ?? [];
            if (!types.includes('INTERNSHIP')) return false;
        }
        if (feed === 'remote' && (opportunity.workMode ?? '').toUpperCase() !== 'REMOTE') return false;
        if (feed === '2026' && !opportunity.allowedPassoutYears.includes(2026)) return false;
    }

    if (filters.closingSoon) {
        const expires = asDate(opportunity.expiresAt);
        if (!expires) return false;
        const hoursLeft = (expires.getTime() - Date.now()) / 3_600_000;
        if (hoursLeft <= 0 || hoursLeft > 72) return false;
    }

    return true;
}

/**
 * Prisma where-builder for saved-search execution. Mirrors the predicate above
 * and the feed route's where-clause for the core dimensions, so execution,
 * counting, and alerting cannot drift apart.
 *
 * Superset contract: dimensions the predicate matches trim/case-insensitively
 * on stored values (company, city, tag — tag also spans requiredSkills) have
 * no faithful Prisma encoding (scalar-list has() is exact-match), so they are
 * omitted here. Callers must post-filter with doesOpportunityMatchFilters
 * whenever savedSearchNeedsPostFilter(filters) is true; omitting the
 * post-filter silently widens results for those searches.
 */
export function buildSavedSearchWhere(
    filters: SavedSearchFilters,
    since?: Date
): Prisma.OpportunityWhereInput {
    const andConditions: Prisma.OpportunityWhereInput[] = [];

    // type and feedType are independent dimensions: the predicate ANDs
    // them, so neither may suppress the other (no else-if chain).
    if (filters.type) {
        const legacy = norm(filters.type);
        if (legacy === 'job') andConditions.push({ category: 'EMPLOYMENT' as never });
        else if (legacy === 'internship') {
            andConditions.push({ category: 'EMPLOYMENT' as never });
            andConditions.push({ employmentTypes: { has: EmploymentType.INTERNSHIP } });
        } else if (legacy === 'walkin') {
            andConditions.push({ recruitmentMethod: RecruitmentMethod.WALK_IN });
        } else if (legacy === 'government') {
            // Sector, not category: OpportunityCategory has no GOVERNMENT
            // member (schema.prisma enum OpportunityCategory vs Sector).
            andConditions.push({ sector: Sector.GOVERNMENT });
        }
    }

    if (filters.feedType) {
        const feed = norm(filters.feedType);
        if (feed === 'walkins') andConditions.push({ recruitmentMethod: RecruitmentMethod.WALK_IN });
        else if (feed === 'internships') andConditions.push({ employmentTypes: { has: EmploymentType.INTERNSHIP } });
        else if (feed === 'remote') andConditions.push({ workMode: 'REMOTE' as never });
        else if (feed === '2026') andConditions.push({ allowedPassoutYears: { has: 2026 } });
    }

    // company/city/tag are intentionally NOT emitted here. The predicate
    // matches them trim/lower-normalised (and tag also against
    // requiredSkills); Prisma scalar-list has() is exact-match and no
    // where-clause trims stored values, so any DB condition for them
    // would drop predicate-passing rows. This builder is therefore a
    // superset for those dimensions: callers MUST post-filter candidates
    // with doesOpportunityMatchFilters whenever
    // savedSearchNeedsPostFilter(filters) is true.
    if (filters.batch !== undefined) andConditions.push({ allowedPassoutYears: { has: filters.batch } });
    if (filters.minSalary != null) {
        const minSalary = filters.minSalary;
        // Predicate ceiling rule: pass iff salaryMax >= min, or salaryMax
        // is null and (salaryMin >= min or salaryMin is null). Undisclosed
        // salary never excludes; inverted ranges fail on salaryMax alone.
        andConditions.push({
            OR: [
                { salaryMax: { gte: minSalary } },
                { AND: [{ salaryMax: null }, { salaryMin: { gte: minSalary } }] },
                { AND: [{ salaryMax: null }, { salaryMin: null }] },
            ],
        });
    }
    if (filters.maxSalary != null) {
        const maxSalary = filters.maxSalary;
        // Predicate floor rule: undisclosed salaryMin never excludes.
        andConditions.push({ OR: [{ salaryMin: { lte: maxSalary } }, { salaryMin: null }] });
    }
    if (filters.closingSoon) {
        // Predicate requires 0 < hoursLeft <= 72: bound both ends so
        // already-expired published rows cannot pass.
        const now = new Date();
        andConditions.push({
            expiresAt: { gt: now, lte: new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000) },
        });
    }

    return {
        status: OpportunityStatus.PUBLISHED,
        deletedAt: null,
        ...(since ? { postedAt: { gte: since } } : {}),
        AND: andConditions,
    };
}

/**
 * True when the builder where is only a superset and the caller must
 * post-filter candidates with doesOpportunityMatchFilters for exact
 * predicate semantics. Mirrors the predicate's length guards exactly:
 * company applies up to 120 chars, city/tag up to 80; longer values are
 * ignored by both halves.
 */
export function savedSearchNeedsPostFilter(filters: SavedSearchFilters): boolean {
    if (filters.company && filters.company.length <= 120) return true;
    if (filters.city && filters.city.length <= 80) return true;
    if (filters.tag && filters.tag.length <= 80) return true;
    return false;
}

/**
 * Institution overlap: a saved search with linked institutions only matches
 * opportunities targeting at least one of the same institutions. A search with
 * no linked institutions matches any opportunity (no campus constraint).
 */
export function hasInstitutionOverlap(
    searchInstitutionIds: string[],
    opportunityInstitutionIds: string[]
): boolean {
    if (searchInstitutionIds.length === 0) return true;
    const opp = new Set(opportunityInstitutionIds);
    return searchInstitutionIds.some((id) => opp.has(id));
}

/** Campus-drive kinds use institution targeting; everything else is NEW_JOB. */
export function selectAlertKindForMatch(opportunity: {
    recruitmentMethod?: string | null;
    institutionIds?: string[];
}): 'CAMPUS_DRIVE' | 'NEW_JOB' {
    const method = (opportunity.recruitmentMethod ?? '').toUpperCase();
    const isCampus = method === 'ON_CAMPUS' || method === 'POOL_CAMPUS' || method === 'WALK_IN';
    if (isCampus && (opportunity.institutionIds ?? []).length > 0) return 'CAMPUS_DRIVE';
    return 'NEW_JOB';
}
