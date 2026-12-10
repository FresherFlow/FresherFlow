/**
 * Mapping legacy ingestion rows onto the admin listing contract.
 *
 * Extracted verbatim from promote.ts. processedJobToPayload and
 * discoveredJobToPayload are used by the cycle module; they are not
 * re-exported by the promote facade. Nothing here may import from
 * promote.ts.
 */

import { asHttpUrl, asStringArray, asTrimmedString, parseJsonColumn, readDriveFacts } from './promoteShared';
import type { DiscoveredJobCandidate, ProcessedJobCandidate } from './promoteShared';

const VALID_DEGREES = new Set(['TENTH', 'INTER', 'DIPLOMA', 'DEGREE', 'PG']);
const VALID_WORK_MODES = new Set(['ONSITE', 'HYBRID', 'REMOTE']);
const VALID_SALARY_PERIODS = new Set(['MONTHLY', 'YEARLY']);
const VALID_APPLICATION_METHODS = new Set(['DIRECT', 'FORM', 'ASSESSMENT']);

interface ListingCandidateInput {
    title: string;
    company: string;
    description: string | null;
    applyLink: string | null;
    sourceLink: string | null;
    companyWebsite: string | null;
    companyLogoUrl: string | null;
    locations: string[];
    requiredSkills: string[];
    allowedDegrees: string[];
    allowedCourses: string[];
    allowedSpecializations: string[];
    allowedPassoutYears: number[];
    workMode: string | null;
    experienceMin: number | null;
    experienceMax: number | null;
    salaryRange: string | null;
    salaryPeriod: string | null;
    employmentTypes: string | null;
    jobFunction: string | null;
    incentives: string | null;
    selectionProcess: string | null;
    notesHighlights: string | null;
    applicationDetails: Record<string, unknown> | null;
    isWalkIn: boolean;
    driveDetails: Record<string, unknown> | undefined;
}

/**
 * Map a legacy row onto the admin listing contract.
 *
 * Every field is sanitised here because `opportunitySchema` is a CLOSED
 * object: an unknown key is stripped, and an invalid value is a hard parse
 * error. A row with a malformed work mode must be dropped to DRAFT for a
 * human, not crash the whole cycle.
 */
function buildListingPayload(candidate: ListingCandidateInput) {
    const description = candidate.description && candidate.description.length >= 10
        ? candidate.description
        : null;

    const workMode = candidate.workMode
        ? candidate.workMode.toUpperCase()
        : null;

    const salaryPeriod = candidate.salaryPeriod
        ? candidate.salaryPeriod.toUpperCase()
        : null;

    const applicationDetails = sanitizeApplicationDetails(candidate.applicationDetails);

    return {
        title: candidate.title,
        company: candidate.company,
        description,
        applyLink: candidate.applyLink,
        sourceLink: candidate.sourceLink,
        companyWebsite: candidate.companyWebsite,
        companyLogoUrl: candidate.companyLogoUrl,
        locations: candidate.locations,
        requiredSkills: candidate.requiredSkills,
        allowedDegrees: candidate.allowedDegrees.filter((degree) => VALID_DEGREES.has(degree)),
        allowedCourses: candidate.allowedCourses,
        allowedSpecializations: candidate.allowedSpecializations,
        allowedPassoutYears: candidate.allowedPassoutYears,
        workMode: workMode && VALID_WORK_MODES.has(workMode) ? workMode : null,
        experienceMin: candidate.experienceMin ?? undefined,
        experienceMax: candidate.experienceMax ?? undefined,
        salaryRange: candidate.salaryRange,
        salaryPeriod: salaryPeriod && VALID_SALARY_PERIODS.has(salaryPeriod) ? salaryPeriod : null,
        employmentTypes: candidate.employmentTypes,
        jobFunction: candidate.jobFunction,
        incentives: candidate.incentives,
        selectionProcess: candidate.selectionProcess,
        notesHighlights: candidate.notesHighlights,
        applicationDetails,
        category: candidate.isWalkIn ? 'walk-in' : 'job',
        ...(candidate.driveDetails ? { driveDetails: candidate.driveDetails } : {}),
        status: 'PUBLISHED',
    };
}

function sanitizeApplicationDetails(
    value: Record<string, unknown> | null,
): Record<string, unknown> | null {
    if (!value) return null;
    const method = asTrimmedString(value.method)?.toUpperCase() ?? null;
    const platform = asTrimmedString(value.platform);
    const estimatedMinutes = typeof value.estimatedMinutes === 'number'
        && Number.isInteger(value.estimatedMinutes)
        && value.estimatedMinutes > 0
        ? value.estimatedMinutes
        : null;
    const requiredItems = asStringArray(value.requiredItems);

    const result: Record<string, unknown> = {};
    if (method && VALID_APPLICATION_METHODS.has(method)) result.method = method;
    if (platform) result.platform = platform;
    if (estimatedMinutes !== null) result.estimatedMinutes = estimatedMinutes;
    if (requiredItems.length > 0) result.requiredItems = requiredItems;

    return Object.keys(result).length > 0 ? result : null;
}

/** A legacy `processed_jobs` row mapped onto the admin listing contract. */
export function processedJobToPayload(row: ProcessedJobCandidate) {
    const type = (row.type || 'JOB').toUpperCase();
    const isWalkIn = type === 'WALKIN';
    const locations = Array.isArray(row.locations)
        ? row.locations.filter((entry) => typeof entry === 'string' && entry.trim().length > 0)
        : [];
    const drive = readDriveFacts(row.walk_in_details);
    const city = locations[0] ?? null;

    const employmentTypes = type === 'INTERNSHIP'
        ? 'INTERNSHIP'
        : asTrimmedString(row.employment_type);

    return buildListingPayload({
        title: (row.title ?? '').trim(),
        company: (row.company ?? '').trim(),
        description: asTrimmedString(row.description),
        applyLink: asHttpUrl(row.apply_link),
        sourceLink: asHttpUrl(row.source_url),
        companyWebsite: asHttpUrl(row.company_website),
        companyLogoUrl: asHttpUrl(row.company_logo_url),
        locations,
        requiredSkills: asStringArray(row.required_skills),
        allowedDegrees: asStringArray(row.allowed_degrees).map((degree) => degree.toUpperCase()),
        allowedCourses: asStringArray(row.allowed_courses),
        allowedSpecializations: asStringArray(row.allowed_specializations),
        allowedPassoutYears: Array.isArray(row.allowed_passout_years)
            ? row.allowed_passout_years.filter((year) => Number.isFinite(year))
            : [],
        workMode: asTrimmedString(row.work_mode),
        experienceMin: row.experience_min,
        experienceMax: row.experience_max,
        salaryRange: asTrimmedString(row.salary_range),
        salaryPeriod: asTrimmedString(row.salary_period),
        employmentTypes,
        jobFunction: asTrimmedString(row.job_function),
        incentives: asTrimmedString(row.incentives),
        selectionProcess: asTrimmedString(row.selection_process),
        notesHighlights: asTrimmedString(row.notes_highlights),
        applicationDetails: Object.keys(parseJsonColumn(row.application_details)).length > 0
            ? parseJsonColumn(row.application_details)
            : null,
        isWalkIn,
        driveDetails: isWalkIn
            ? {
                dates: drive.dates,
                dateRange: drive.dateRange ?? undefined,
                timeRange: drive.timeRange ?? undefined,
                venueAddress: drive.venueAddress ?? undefined,
                reportingTime: drive.reportingTime ?? undefined,
                requiredDocuments: drive.requiredDocuments,
                contactPerson: drive.contactPerson ?? undefined,
                contactPhone: drive.contactPhone ?? undefined,
                city,
            }
            : undefined,
    });
}

/** A legacy `discovered_jobs` row mapped onto the admin listing contract. */
export function discoveredJobToPayload(row: DiscoveredJobCandidate) {
    const drive = readDriveFacts(null, {
        dateRange: asTrimmedString(row.walkin_date),
        timeRange: asTrimmedString(row.walkin_time),
        venueAddress: asTrimmedString(row.venue_address),
        reportingTime: asTrimmedString(row.reporting_time),
        contactPerson: asTrimmedString(row.contact_person),
        contactPhone: asTrimmedString(row.contact_phone),
        requiredDocuments: asStringArray(row.required_docs),
        city: asTrimmedString(row.location_city),
        clusterName: asTrimmedString(row.cluster_name),
        latitude: row.latitude,
        longitude: row.longitude,
    });

    // A discovered row only has drive facts when the walk-in collector
    // produced it, so the presence of a venue is the drive signal.
    const isWalkIn = Boolean(row.venue_address || row.walkin_date);
    const locations = [asTrimmedString(row.location_city), asTrimmedString(row.location)]
        .filter((entry): entry is string => Boolean(entry));

    let skills: string[] = [];
    const rawSkills = asTrimmedString(row.skills);
    if (rawSkills) {
        try {
            skills = asStringArray(JSON.parse(rawSkills));
        } catch {
            skills = [];
        }
    }

    return buildListingPayload({
        title: (row.title ?? '').trim(),
        company: (row.company ?? '').trim(),
        description: asTrimmedString(row.description),
        applyLink: asHttpUrl(row.apply_link),
        sourceLink: asHttpUrl(row.source_url),
        companyWebsite: asHttpUrl(row.company_url),
        companyLogoUrl: asHttpUrl(row.company_logo_url),
        locations,
        requiredSkills: skills,
        allowedDegrees: [],
        allowedCourses: [],
        allowedSpecializations: [],
        allowedPassoutYears: [],
        workMode: null,
        experienceMin: row.experience_years,
        experienceMax: row.experience_years,
        salaryRange: row.salary_min
            ? `${row.salary_min}${row.salary_max ? ` - ${row.salary_max}` : ''}`
            : null,
        salaryPeriod: asTrimmedString(row.salary_interval),
        employmentTypes: asTrimmedString(row.employment_type),
        jobFunction: null,
        incentives: null,
        selectionProcess: null,
        notesHighlights: null,
        applicationDetails: null,
        isWalkIn,
        driveDetails: isWalkIn
            ? {
                dates: drive.dates,
                dateRange: drive.dateRange ?? undefined,
                timeRange: drive.timeRange ?? undefined,
                venueAddress: drive.venueAddress ?? undefined,
                reportingTime: drive.reportingTime ?? undefined,
                requiredDocuments: drive.requiredDocuments,
                contactPerson: drive.contactPerson ?? undefined,
                contactPhone: drive.contactPhone ?? undefined,
                city: drive.city ?? undefined,
                clusterName: drive.clusterName ?? undefined,
                latitude: drive.latitude ?? undefined,
                longitude: drive.longitude ?? undefined,
            }
            : undefined,
    });
}
