/**
 * Candidate selection for the promote step: read the legacy ingestion
 * tables.
 *
 * Extracted verbatim from promote.ts. The fetchers are used by the
 * cycle module; they are not re-exported by the promote facade.
 * Nothing here may import from promote.ts.
 */

import { pool } from '@fresherflow/pipeline/db/pool';
import type { DiscoveredJobCandidate, ProcessedJobCandidate } from './promoteShared';

const PROCESSED_JOB_COLUMNS = `
    id, title, company, description, type, apply_link, source_url,
    company_website, company_logo_url, locations, structured_locations,
    required_skills, allowed_degrees, allowed_courses, allowed_specializations,
    allowed_passout_years, work_mode, experience_min, experience_max,
    salary_range, salary_period, employment_type, job_function, incentives,
    selection_process, notes_highlights, application_details, walk_in_details,
    updated_at, created_at
`;

const DISCOVERED_JOB_COLUMNS = `
    id, title, company, description, apply_link, source_url, company_url,
    company_logo_url, location, location_city, employment_type, experience_years,
    salary_min, salary_max, salary_currency, salary_interval, skills, posted_at,
    venue_address, cluster_name, latitude, longitude, walkin_date, walkin_time,
    reporting_time, contact_person, contact_phone, required_docs,
    updated_at, created_at
`;

export async function fetchProcessedJobCandidates(limit: number): Promise<ProcessedJobCandidate[]> {
    const { rows } = await pool.query<ProcessedJobCandidate>(
        `SELECT ${PROCESSED_JOB_COLUMNS}
           FROM processed_jobs
          WHERE status IN ('DRAFT', 'PENDING_REVIEW')
            AND apply_link IS NOT NULL
            AND apply_link <> ''
          ORDER BY GREATEST(updated_at, created_at) DESC NULLS LAST
          LIMIT $1`,
        [limit],
    );
    return rows;
}

export async function fetchDiscoveredJobCandidates(limit: number): Promise<DiscoveredJobCandidate[]> {
    const { rows } = await pool.query<DiscoveredJobCandidate>(
        `SELECT ${DISCOVERED_JOB_COLUMNS}
           FROM discovered_jobs d
          WHERE d.status IN ('PENDING', 'APPROVED')
            AND d.apply_link IS NOT NULL
            AND d.apply_link <> ''
            AND NOT EXISTS (
                SELECT 1 FROM processed_jobs p WHERE p.discovered_job_id = d.id
            )
          ORDER BY GREATEST(d.updated_at, d.created_at) DESC NULLS LAST
          LIMIT $1`,
        [limit],
    );
    return rows;
}
