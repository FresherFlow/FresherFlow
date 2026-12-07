import type { WalkinDrivePeriod } from '@/features/jobs/utils/walkinMapUtils';
import { CURATED_ROLE_KEYWORDS } from '@/features/jobs/domain/taxonomy/constants';

/**
 * Shared filter-bar types and option lists.
 *
 * One home for the filter shape and the hardcoded option vocabularies used by
 * the desktop filter bar (`JobsFilterBar`), the mobile filter drawer
 * (`MobileFilterDrawer`), and the category-page state hook. These were
 * previously copy-pasted into each of those files, where the copies could
 * drift apart.
 */

export interface FilterBarFilters {
    location: string | null;
    year: number | null;
    closingSoon: boolean;
    saved: boolean;
    sector: string | null;
    qualification: string | null;
    course: string | null;
    workMode: string[] | null;
    skills: string[];
    source: string[];
    company: string[];
    role?: string[];
    experience?: string[];
    driveDate?: WalkinDrivePeriod;
}

/**
 * Explicit fresher-experience filter value (V1 A5). Matches the hook's
 * existing `matchesExperience` semantics: any value containing 'Fresher'
 * matches opportunities with `experienceMin === 0`.
 */
export const FRESHER_EXPERIENCE_VALUE = 'Fresher';

export const GOVT_SECTORS = ['Defense', 'Railways', 'Banking', 'Teaching', 'Police', 'SSC / UPSC', 'PSU'];
export const GOVT_QUALIFICATIONS = ['10th Pass', '12th Pass', 'Diploma', 'Graduate', 'Postgraduate'];
export const CORP_COURSES = ['B.Tech/B.E.', 'M.C.A.', 'MBA', 'B.Sc/B.Com/B.A', 'Diploma'];

/**
 * Role options, taken from the curated taxonomy rather than a list invented
 * here.
 *
 * `CURATED_ROLE_KEYWORDS` is the single source for what a "role" is on this
 * site: `boardFilters` puts exactly these `label`s into `?role=`, and
 * `buildTaxonomyRegistry` builds the role boards from the same slugs. The
 * filter bars used to carry their own hardcoded lists that had drifted from
 * it — "Data Scientist" and "QA / Test Engineer" were offered while the
 * taxonomy's "Data Analyst" and "Business Analyst" were not, so a filter set
 * on a bar and one arriving from a saved search or a role board were
 * different vocabularies for the same dimension.
 *
 * The chip row still renders whatever is active, so a role set from a board or
 * a saved search is always removable even when it is not one of these.
 */
export const ROLE_OPTIONS = Object.values(CURATED_ROLE_KEYWORDS).map((role) => role.label);