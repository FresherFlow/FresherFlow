/**
 * Raw query-object parsing for `./filters`: turns an unvalidated query
 * record into the normalized `OpportunityFilters` defined in
 * `./filtersShared`.
 *
 * Extracted verbatim from `filters.ts`. Bad input is dropped, never
 * thrown, so one hostile query string cannot 500 search. Imports the
 * normalizers and enum allowlists from `./filtersShared` and the legacy
 * `?type=` resolver from `./filtersLegacy`; never imports the
 * `./filters` facade.
 */

import { resolveLegacyTypeFilter } from './filtersLegacy';
import {
    AVAILABILITY_VALUES,
    CATEGORY_VALUES,
    DEGREE_VALUES,
    EMPLOYMENT_TYPE_VALUES,
    EXPERIENCE_LEVEL_VALUES,
    MAX_FILTER_STRING,
    MAX_QUERY_LENGTH,
    MAX_SALARY,
    MAX_SEARCH_LIMIT,
    MAX_SEARCH_OFFSET,
    MAX_SEARCH_PAGE,
    MAX_TAG_LENGTH,
    RECRUITMENT_METHOD_VALUES,
    SECTOR_VALUES,
    SOURCE_KIND_VALUES,
    TRUST_LEVEL_VALUES,
    WORK_MODE_VALUES,
    toCoord,
    toDate,
    toEnumList,
    toInt,
    toList,
    toNumber,
    toNumberInRange,
    toSortKey,
    toTextList,
    type OpportunityFilters,
} from './filtersShared';

const EMPTY_FILTERS: OpportunityFilters = {
    query: '',
    category: [],
    employmentTypes: [],
    recruitmentMethods: [],
    workModes: [],
    sectors: [],
    experienceLevels: [],
    degrees: [],
    courses: [],
    specializations: [],
    passoutYears: [],
    availabilities: [],
    skills: [],
    locations: [],
    applicantLocations: [],
    sourceKinds: [],
    trustLevels: [],
    tags: [],
    siteMode: 'private',
    sort: 'relevance',
    page: 1,
    limit: 20,
    offset: 0,
    driveCity: undefined,
    driveFrom: undefined,
    driveTo: undefined,
    driveWithinDays: undefined,
    driveLat: undefined,
    driveLng: undefined,
    driveRadiusKm: undefined,
};

/**
 * Parse a raw query object into validated filters.
 *
 * Shared by the public search route and (from Phase 7) the saved-search
 * matcher, so a saved search filters identically to the live search that
 * created it.
 *
 * Bad input is dropped, never thrown: a mistyped filter chip degrades to "no
 * filter" instead of a 400, so a stale share link can never break search.
 */
export function parseOpportunityFilters(
    query: Record<string, unknown>,
    now: Date = new Date()
): OpportunityFilters {
    // Step 1: coarse per-field bounds. Cheap, and keeps pathological input
    // (a 1MB string, a 10^9 page) from reaching the normalizers below.
    const shaped: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(query)) {
        shaped[key] =
            typeof value === 'string' && value.length > MAX_FILTER_STRING
                ? value.slice(0, MAX_FILTER_STRING)
                : value;
    }

    // Step 2: per-dimension normalization. Every helper drops bad values
    // rather than throwing, so one bad param degrades to "no filter".
    const legacy = resolveLegacyTypeFilter(
        typeof shaped.type === 'string' ? shaped.type : undefined
    );

    const page = toInt(shaped.page, { min: 1, max: MAX_SEARCH_PAGE }) ?? 1;
    const limit = toInt(shaped.limit, { min: 1, max: MAX_SEARCH_LIMIT }) ?? 20;

    const filters: OpportunityFilters = {
        ...EMPTY_FILTERS,

        query:
            typeof shaped.q === 'string'
                ? shaped.q.trim().slice(0, MAX_QUERY_LENGTH)
                : '',

        category: toEnumList(shaped.category, CATEGORY_VALUES),
        employmentTypes: toEnumList(shaped.employmentType, EMPLOYMENT_TYPE_VALUES),
        recruitmentMethods: toEnumList(shaped.recruitmentMethod, RECRUITMENT_METHOD_VALUES),
        // `mode` is an accepted alias for `workMode`: the sidebar's Remote row
        // links to /jobs?mode=remote, and reading only `workMode` made that
        // link silently return the unfiltered set.
        workModes: toEnumList(
            shaped.workMode !== undefined ? shaped.workMode : shaped.mode,
            WORK_MODE_VALUES
        ),
        sectors: toEnumList(shaped.sector, SECTOR_VALUES),
        experienceLevels: toEnumList(shaped.experienceLevel, EXPERIENCE_LEVEL_VALUES),
        degrees: toEnumList(shaped.degree, DEGREE_VALUES),
        availabilities: toEnumList(shaped.availability, AVAILABILITY_VALUES),
        sourceKinds: toEnumList(shaped.sourceKind, SOURCE_KIND_VALUES),
        trustLevels: toEnumList(shaped.trustLevel, TRUST_LEVEL_VALUES),

        courses: toTextList(shaped.course, MAX_TAG_LENGTH),
        specializations: toTextList(shaped.specialization, MAX_TAG_LENGTH),
        skills: toTextList(shaped.skills, MAX_TAG_LENGTH),
        locations: toTextList(shaped.location, MAX_TAG_LENGTH),
        applicantLocations: toTextList(shaped.applicantLocation, MAX_TAG_LENGTH),
        tags: toTextList(shaped.tags, MAX_TAG_LENGTH),

        passoutYears: toList(shaped.passoutYear)
            .map((year) => toInt(year, { min: 1950, max: 2100 }))
            .filter((year): year is number => year !== undefined),

        experienceMin: toNumber(shaped.experienceMin),
        experienceMax: toNumber(shaped.experienceMax),
        salaryMin: toInt(shaped.salaryMin, { min: 0, max: MAX_SALARY }),
        salaryMax: toInt(shaped.salaryMax, { min: 0, max: MAX_SALARY }),
        passoutYearMin: toInt(shaped.passoutYearMin, { min: 1950, max: 2100 }),
        passoutYearMax: toInt(shaped.passoutYearMax, { min: 1950, max: 2100 }),

        postedWithinDays: toInt(shaped.postedWithinDays, { min: 1, max: 365 }),
        deadlineBefore: toDate(shaped.deadlineBefore, now),
        expiresAfter: toDate(shaped.expiresAfter, now),

        siteMode:
            typeof shaped.siteMode === 'string' &&
            shaped.siteMode.trim().toLowerCase() === 'govt'
                ? ('govt' as const)
                : ('private' as const),

        sort: toSortKey(shaped.sort),
        page,
        limit,
        offset: 0,
        // Drive discovery. `shaped` is `Record<string, unknown>`, so every
        // value is narrowed here rather than trusted.
        driveCity:
            typeof shaped.driveCity === 'string' && shaped.driveCity.trim()
                ? shaped.driveCity.trim().slice(0, MAX_FILTER_STRING)
                : undefined,
        driveFrom: toDate(shaped.driveFrom, now),
        driveTo: toDate(shaped.driveTo, now),
        driveWithinDays: toInt(shaped.driveWithinDays, { min: 1, max: 365 }),
        driveLat: toCoord(shaped.driveLat, 90),
        driveLng: toCoord(shaped.driveLng, 180),
        // Capped at 500 km: beyond that a "drive near me" query is not a
        // proximity search, and an unbounded radius lets one request scan the
        // whole table.
        driveRadiusKm: toNumberInRange(shaped.driveRadiusKm, { min: 0.5, max: 500 }),
    };

    // "Next N days" is shorthand for an absolute window. Resolving it here
    // keeps the SQL builder free of arithmetic, and means an explicit
    // `driveFrom`/`driveTo` always wins over the relative form.
    if (
        filters.driveWithinDays !== undefined &&
        filters.driveFrom === undefined
    ) {
        filters.driveFrom = now;
        if (filters.driveTo === undefined) {
            filters.driveTo = new Date(now.getTime() + filters.driveWithinDays * 86_400_000);
        }
    }

    // A radius search needs both coordinates and a radius. A half-specified
    // pair (lat without lng) is dropped rather than searched from 0,0, which
    // would silently return nothing.
    if (
        filters.driveLat === undefined ||
        filters.driveLng === undefined ||
        filters.driveRadiusKm === undefined
    ) {
        filters.driveLat = undefined;
        filters.driveLng = undefined;
        filters.driveRadiusKm = undefined;
    }

    // Step 3: fold the legacy `?type=` param in. Explicit per-dimension params
    // win, so a URL carrying both is not silently overridden.
    if (legacy) {
        if (legacy.category && !filters.category.includes(legacy.category)) {
            filters.category.push(legacy.category);
        }
        if (legacy.employmentType && !filters.employmentTypes.includes(legacy.employmentType)) {
            filters.employmentTypes.push(legacy.employmentType);
        }
        if (
            legacy.recruitmentMethod &&
            !filters.recruitmentMethods.includes(legacy.recruitmentMethod)
        ) {
            filters.recruitmentMethods.push(legacy.recruitmentMethod);
        }
        if (legacy.sector && !filters.sectors.includes(legacy.sector)) {
            filters.sectors.push(legacy.sector);
        }
    }

    // An inverted range is a caller mistake, not a filter that should return
    // nothing, so normalize it instead of producing an always-false query.
    if (
        filters.salaryMin !== undefined &&
        filters.salaryMax !== undefined &&
        filters.salaryMin > filters.salaryMax
    ) {
        [filters.salaryMin, filters.salaryMax] = [filters.salaryMax, filters.salaryMin];
    }
    if (
        filters.experienceMin !== undefined &&
        filters.experienceMax !== undefined &&
        filters.experienceMin > filters.experienceMax
    ) {
        [filters.experienceMin, filters.experienceMax] = [
            filters.experienceMax,
            filters.experienceMin,
        ];
    }

    // `offset` is capped to bound the cost of deep pagination.
    const offset = (page - 1) * limit;
    filters.offset = offset > MAX_SEARCH_OFFSET ? MAX_SEARCH_OFFSET : offset;

    return filters;
}
