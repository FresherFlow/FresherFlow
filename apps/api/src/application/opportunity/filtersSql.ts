/**
 * SQL construction for `./filters`: turns a normalized
 * `OpportunityFilters` (from `./filtersShared`, produced by
 * `./filtersParse`) into Prisma SQL fragments.
 *
 * Extracted verbatim from `filters.ts`, including the section comment
 * below. Within one dimension values are OR'd; across dimensions they
 * are AND'd. Imports the shared filter type only; never imports the
 * `./filters` facade.
 */

import { Prisma } from '@fresherflow/database';
import type { OpportunityFilters } from './filtersShared';

const { sql, join } = Prisma;
type Sql = Prisma.Sql;

// -- SQL construction --

/**
 * Case-insensitive membership test against one array column, as a subquery.
 *
 * `columnRef` is a literal column name supplied by this module only, never by a
 * caller, so this is the one place `Prisma.raw` is safe. All *values* go
 * through bound parameters.
 */
function arrayContainsAnyText(columnRef: string, values: string[]): Sql {
    return sql`EXISTS (
        SELECT 1 FROM unnest(${Prisma.raw(columnRef)}) AS elem
        WHERE lower(elem) = ANY(${values.map((v) => v.toLowerCase())})
    )`;
}

/**
 * Build the ORDER BY fragment for a sort key.
 *
 * Allowlisted: `sort` is a client string, so it selects among these literals
 * and is never interpolated into SQL. The relevance ordering keeps the exact
 * and prefix boosts, which are what make a branded query ("swiggy") outrank a
 * long job description that merely mentions it.
 */
export function buildOpportunityOrderSql(filters: OpportunityFilters): Sql {
    switch (filters.sort) {
        case 'newest':
            return sql`"postedAt" DESC`;
        case 'oldest':
            return sql`"postedAt" ASC`;
        case 'salary_high':
            return sql`"salaryMax" DESC NULLS LAST, "postedAt" DESC`;
        case 'salary_low':
            return sql`"salaryMin" ASC NULLS LAST, "postedAt" DESC`;
        case 'deadline':
            return sql`"expiresAt" ASC NULLS LAST, "postedAt" DESC`;
        case 'relevance':
        default:
            return sql`exact_title_match DESC, exact_company_match DESC,
                        title_prefix_match DESC, company_prefix_match DESC,
                        title_similarity DESC, company_similarity DESC,
                        title_phrase_match DESC, company_phrase_match DESC,
                        rank DESC, "postedAt" DESC`;
    }
}

/**
 * Build the WHERE fragments for a filter set.
 *
 * Within one dimension the values are OR'd (`employmentType=a&employmentType=b`
 * means either), but across dimensions they are AND'd. That is what users
 * expect from a faceted filter bar.
 */
export function buildOpportunityFilterSql(
    filters: OpportunityFilters,
    options: {
        statuses?: string[];
        includeDeleted?: boolean;
        includeExpired?: boolean;
        now?: Date;
    } = {}
): Sql[] {
    const now = options.now ?? new Date();
    const { statuses = ['PUBLISHED'], includeDeleted = false, includeExpired = false } = options;

    const conditions: Sql[] = [];

    // Baseline visibility. Not user-selectable on a public route.
    if (!includeDeleted) conditions.push(sql`"deletedAt" IS NULL`);
    if (statuses.length > 0) conditions.push(sql`"status"::text = ANY(${statuses})`);
    if (!includeExpired) {
        // A listing is live until explicitly expired, or until its expiry has
        // passed. Either way it is not visible.
        conditions.push(
            sql`("expiredAt" IS NULL AND ("expiresAt" IS NULL OR "expiresAt" > ${now}))`
        );
        // A drive is only worth showing while it still has a date to attend.
        // Without this a walk-in whose last date passed last month keeps
        // appearing in every drive list until someone expires it by hand.
        //
        // `nextDriveAt` is null in two different cases: the listing has no
        // DriveDetails at all, and the drive's last date has already passed.
        // Only the first may pass, so a null `nextDriveAt` is only acceptable
        // alongside a missing relation.
        conditions.push(sql`(
            "nextDriveAt" >= ${now}
            OR "id" NOT IN (SELECT "opportunityId" FROM "DriveDetails")
        )`);
    }

    if (filters.category.length > 0) {
        conditions.push(sql`"category"::text = ANY(${filters.category})`);
    }
    if (filters.employmentTypes.length > 0) {
        conditions.push(
            sql`"employmentTypes" && ${filters.employmentTypes}::"EmploymentType"[]`
        );
    }
    if (filters.recruitmentMethods.length > 0) {
        // `recruitmentMethod` is nullable and REGULAR listings store null
        // rather than the literal enum, so match null as REGULAR.
        const explicit = filters.recruitmentMethods.filter((v) => v !== 'REGULAR');
        const clauses: Sql[] = [];
        if (explicit.length > 0) {
            clauses.push(sql`"recruitmentMethod"::text = ANY(${explicit})`);
        }
        if (filters.recruitmentMethods.includes('REGULAR')) {
            clauses.push(sql`"recruitmentMethod" IS NULL`);
        }
        if (clauses.length > 0) conditions.push(sql`(${join(clauses, ' OR ')})`);
    }
    if (filters.workModes.length > 0) {
        conditions.push(sql`"workMode"::text = ANY(${filters.workModes})`);
    }
    if (filters.sectors.length > 0) {
        conditions.push(sql`"sector"::text = ANY(${filters.sectors})`);
    }
    if (filters.experienceLevels.length > 0) {
        conditions.push(sql`"experienceLevel"::text = ANY(${filters.experienceLevels})`);
    }
    if (filters.sourceKinds.length > 0) {
        conditions.push(sql`"sourceKind"::text = ANY(${filters.sourceKinds})`);
    }

    // ── Drive discovery ───────────────────────────────────────────────────────
    // Backed by the denormalised `nextDriveAt` / `driveCity` columns, so each of
    // these is an indexed comparison rather than a JS pass over every walk-in.
    if (filters.driveCity) {
        conditions.push(sql`LOWER("driveCity") = LOWER(${filters.driveCity})`);
    }
    if (filters.driveFrom) {
        conditions.push(sql`"nextDriveAt" >= ${filters.driveFrom}`);
    }
    if (filters.driveTo) {
        conditions.push(sql`"nextDriveAt" <= ${filters.driveTo}`);
    }
    if (
        filters.driveLat !== undefined &&
        filters.driveLng !== undefined &&
        filters.driveRadiusKm !== undefined
    ) {
        // Bounding box first, then the exact great-circle distance. Postgres
        // has no spatial index here, so the box is what keeps the row count
        // small; the distance check then removes the box corners.
        //
        // 1 degree of latitude is ~111.32 km everywhere, so the latitude
        // delta is exact. Longitude degrees shrink with latitude, hence
        // max(0.01, ...) — a zero divisor at the equator is a 500 error.
        const latDelta = filters.driveRadiusKm / 111.32;
        const cosLat = Math.cos((filters.driveLat * Math.PI) / 180);
        const lngDelta =
            filters.driveRadiusKm / (111.32 * Math.max(0.01, Math.abs(cosLat)));

        conditions.push(sql`
            "driveDetails" IS NOT NULL
            AND "driveDetails"."latitude" IS NOT NULL
            AND "driveDetails"."longitude" IS NOT NULL
            AND "driveDetails"."latitude" BETWEEN ${filters.driveLat - latDelta} AND ${filters.driveLat + latDelta}
            AND "driveDetails"."longitude" BETWEEN ${filters.driveLng - lngDelta} AND ${filters.driveLng + lngDelta}
        `);
        // Exact metres check, same constant as the web's haversine helper.
        conditions.push(sql`
            6371 * 2 * ASIN(SQRT(
                POWER(SIN(RADIANS("driveDetails"."latitude" - ${filters.driveLat}) / 2), 2)
                + COS(RADIANS(${filters.driveLat}))
                * COS(RADIANS("driveDetails"."latitude"))
                * POWER(SIN(RADIANS("driveDetails"."longitude" - ${filters.driveLng}) / 2), 2)
            )) <= ${filters.driveRadiusKm}
        `);
    }
    if (filters.trustLevels.length > 0) {
        conditions.push(sql`"trustLevel"::text = ANY(${filters.trustLevels})`);
    }
    if (filters.degrees.length > 0) {
        conditions.push(sql`"allowedDegrees" && ${filters.degrees}::"EducationLevel"[]`);
    }
    if (filters.availabilities.length > 0) {
        conditions.push(
            sql`"allowedAvailability" && ${filters.availabilities}::"Availability"[]`
        );
    }
    if (filters.courses.length > 0) {
        conditions.push(arrayContainsAnyText('"allowedCourses"', filters.courses));
    }
    if (filters.specializations.length > 0) {
        conditions.push(
            arrayContainsAnyText('"allowedSpecializations"', filters.specializations)
        );
    }
    if (filters.skills.length > 0) {
        // A listing that declares no skills is not excluded: absence of a
        // restriction means "any candidate", matching checkEligibility.
        conditions.push(
            sql`("requiredSkills" = '{}'::text[] OR ${arrayContainsAnyText(
                '"requiredSkills"',
                filters.skills
            )})`
        );
    }
    if (filters.tags.length > 0) {
        // `tags` is a real String[] column (indexed with Gin), so this is a
        // case-insensitive array membership test. Older rows also carry tags
        // inside the JSON `attributes` bag, so match either source rather
        // than silently dropping legacy tag data.
        const lowered = filters.tags.map((v) => v.toLowerCase());
        conditions.push(
            sql`(${arrayContainsAnyText('"tags"', filters.tags)} OR EXISTS (
                SELECT 1 FROM jsonb_each(COALESCE("attributes", '{}'::jsonb)) kv
                WHERE lower(kv.key) = ANY(${lowered})
                   OR lower(COALESCE(kv.value #>> '{}', '')) = ANY(${lowered})
            ))`
        );
    }
    if (filters.passoutYears.length > 0) {
        conditions.push(sql`"allowedPassoutYears" && ${filters.passoutYears}::int[]`);
    }
    if (filters.passoutYearMin !== undefined || filters.passoutYearMax !== undefined) {
        // Overlap, not containment: a 2023-2027 listing matches a 2025
        // candidate even though 2023 is not in the candidate's own year list.
        conditions.push(
            sql`("passoutYearMax" IS NULL OR "passoutYearMax" >= ${filters.passoutYearMin ?? 1950})
                 AND ("passoutYearMin" IS NULL OR "passoutYearMin" <= ${filters.passoutYearMax ?? 2100})`
        );
    }
    if (filters.locations.length > 0) {
        // A listing with no location restriction is treated as open to all.
        conditions.push(
            sql`("locations" = '{}'::text[] OR ${arrayContainsAnyText(
                '"locations"',
                filters.locations
            )})`
        );
    }
    if (filters.applicantLocations.length > 0) {
        conditions.push(
            arrayContainsAnyText('"applicantLocationRequirements"', filters.applicantLocations)
        );
    }
    if (filters.experienceMin !== undefined) {
        conditions.push(
            sql`("experienceMax" IS NULL OR "experienceMax" >= ${filters.experienceMin})`
        );
    }
    if (filters.experienceMax !== undefined) {
        conditions.push(
            sql`("experienceMin" IS NULL OR "experienceMin" <= ${filters.experienceMax})`
        );
    }
    if (filters.salaryMin !== undefined) {
        // Undisclosed salary must not silently drop a listing from a
        // "pays at least X" search; the UI marks it undisclosed instead.
        conditions.push(sql`("salaryMax" IS NULL OR "salaryMax" >= ${filters.salaryMin})`);
    }
    if (filters.salaryMax !== undefined) {
        conditions.push(sql`("salaryMin" IS NULL OR "salaryMin" <= ${filters.salaryMax})`);
    }
    if (filters.postedWithinDays !== undefined) {
        const since = new Date(now.getTime() - filters.postedWithinDays * 86_400_000);
        conditions.push(sql`"postedAt" >= ${since}`);
    }
    if (filters.deadlineBefore !== undefined) {
        // A listing can close on any of three axes: the event/competition
        // registration deadline, the employment application deadline, or the
        // generic expiry. Match when ANY of them falls before the cutoff so a
        // `deadlineBefore` search never misses a kind it was not written for.
        conditions.push(
            sql`(("registrationDeadline" IS NOT NULL AND "registrationDeadline" <= ${filters.deadlineBefore})
                 OR ("applicationDeadline" IS NOT NULL AND "applicationDeadline" <= ${filters.deadlineBefore})
                 OR ("expiresAt" IS NOT NULL AND "expiresAt" <= ${filters.deadlineBefore}))`
        );
    }
    if (filters.expiresAfter !== undefined) {
        conditions.push(
            sql`("expiresAt" IS NOT NULL AND "expiresAt" >= ${filters.expiresAfter})`
        );
    }

    // Site mode partitions the two frontends: govt is "has government details",
    // private is "does not".
    conditions.push(
        filters.siteMode === 'govt'
            ? sql`EXISTS (SELECT 1 FROM "GovernmentJobDetails" g WHERE g."opportunityId" = "Opportunity"."id")`
            : sql`NOT EXISTS (SELECT 1 FROM "GovernmentJobDetails" g WHERE g."opportunityId" = "Opportunity"."id")`
    );

    return conditions;
}
