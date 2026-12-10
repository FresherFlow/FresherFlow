/**
 * Legacy `?type=` resolution for `./filters`.
 *
 * Before the taxonomy split, one mixed `type` param addressed category,
 * recruitment method, employment type and sector alike. This resolver
 * expands a single legacy value into the partial dimensions object that
 * `./filtersParse` folds into the normalized filter set, with explicit
 * per-dimension params winning. Extracted verbatim from `filters.ts`;
 * imports nothing, and never imports the `./filters` facade.
 */

// -- Legacy `type` resolution --

/**
 * Resolve the legacy mixed `?type=` param across the split dimensions.
 *
 * One legacy value can select several columns at once, so this returns a
 * partial dimensions object rather than a single enum value. `government` is
 * the one case that does not fit category/recruitment/employment: it is a
 * `Sector`, so it resolves there instead.
 */
export function resolveLegacyTypeFilter(raw?: string): {
    category?: string;
    recruitmentMethod?: string;
    employmentType?: string;
    sector?: string;
} | undefined {
    if (!raw) return undefined;
    const value = raw.trim().toLowerCase();
    if (value.length === 0) return undefined;

    switch (value) {
        case 'job':
        case 'jobs':
            return { category: 'EMPLOYMENT' };
        case 'internship':
        case 'internships':
            return { category: 'EMPLOYMENT', employmentType: 'INTERNSHIP' };
        case 'walk-in':
        case 'walkin':
        case 'walkins':
        case 'walk-ins':
            return { recruitmentMethod: 'WALK_IN' };
        case 'scholarship':
        case 'scholarships':
            return { category: 'SCHOLARSHIP' };
        case 'competition':
        case 'competitions':
            return { category: 'COMPETITION' };
        case 'event':
        case 'events':
            return { category: 'EVENT' };
        case 'education':
        case 'course':
            return { category: 'EDUCATION' };
        case 'government':
        case 'govt':
        case 'government-job':
            return { sector: 'GOVERNMENT' };
        default:
            return undefined;
    }
}

// -- Filter shape --
