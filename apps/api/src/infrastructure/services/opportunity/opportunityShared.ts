/**
 * Shared opportunity-edit helpers: the editable-field allowlist and
 * the payload builder for admin edits.
 *
 * Extracted verbatim from opportunity.service.ts; the OpportunityService
 * facade there re-exports buildOpportunityUpdateData. The lifecycle
 * module imports the builder from here too - nothing in this module
 * imports the facade.
 */

import { Prisma } from '../../database/prisma';
import { generateCompanyLogoUrl, generateSlug } from '@fresherflow/utils';

/**
 * Fields an admin may edit on an existing opportunity.
 *
 * Spreading the request body straight into `Prisma.OpportunityUpdateInput` lets a
 * caller write columns that are derived or privileged: `deletedAt` (un-delete a
 * soft-deleted row), `savesCount`/`clicksCount`/`trendingScore` (denormalized
 * counters owned by engagement.ts), `slug`, `createdAt` and `id`. Everything the
 * route actually accepts has to be named here.
 *
 * Phase 5: covers every independent taxonomy dimension plus the eligibility,
 * compensation-projection, deadline, trust, provenance, and org-ownership
 * columns. Counters, `deletedAt`, `postedByUserId`, and `search_vector` stay
 * off this list on purpose.
 *
 * Fix: `status` is deliberately NOT editable here. Allowing it let
 * updateOpportunity flip a row's lifecycle state, bypassing
 * publishOpportunity's DRAFT-only and owner checks. No production
 * caller passes status through this builder (admin edits go through
 * application/opportunity/listingWrite.ts, which applies its own
 * permission-gated status transitions), so status transitions stay
 * with publish/delete/expire and the listingWrite path.
 */
const EDITABLE_OPPORTUNITY_FIELDS = [
    'title',
    'description',
    'company',
    'companyWebsite',
    'companyLogoUrl',
    'companyStage',
    'companySize',
    'companyIndustry',
    'companyTopics',
    'location',
    'city',
    'state',
    'category',
    'employmentTypes',
    'recruitmentMethod',
    'workMode',
    'sector',
    'experienceLevel',
    'experienceMin',
    'experienceMax',
    'sourceKind',
    'sourceExternalId',
    'sourceLink',
    'applyLink',
    'allowedDegrees',
    'allowedCourses',
    'allowedSpecializations',
    'allowedPassoutYears',
    'passoutYearMin',
    'passoutYearMax',
    'allowedAvailability',
    'requiredSkills',
    'locations',
    'structuredLocations',
    'applicantLocationRequirements',
    'eligibleGrades',
    'minimumAge',
    'maximumAge',
    'applyUrl',
    'applyEmail',
    'applyPhone',
    'externalApplyUrl',
    'applicationStartDate',
    'applicationDeadline',
    'registrationDeadline',
    'startsAt',
    'endsAt',
    'deadline',
    'expiresAt',
    'postedAt',
    'publishedAt',
    'organizationId',
    'trustLevel',
    'linkHealth',
    'walkInDate',
    'walkInTime',
    'walkInVenue',
    'contactPerson',
    'contactEmail',
    'contactPhone',
    'stipend',
    'ctc',
    'salaryMin',
    'salaryMax',
    'salaryRange',
    'salaryPeriod',
    'incentives',
    'jobFunction',
    'selectionProcess',
    'notesHighlights',
    'documentsRequired',
    'numberOfOpenings',
    'isFeatured',
    'isUrgent',
    'isVerified',
    'sourceUrl',
    'sourceName',
    'notes',
    'tags',
    'attributes',
    'applicationDetails',
    'driveDetails',
] as const;

/**
 * Build the Prisma update payload for an opportunity edit from a request body,
 * dropping any key that is not explicitly editable.
 */
export function buildOpportunityUpdateData(
    data: Record<string, unknown>,
    existing: { id: string; title: string; company: string }
): Prisma.OpportunityUpdateInput {
    const updateData: Record<string, unknown> = {};

    for (const field of EDITABLE_OPPORTUNITY_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(data, field) && data[field] !== undefined) {
            updateData[field] = data[field];
        }
    }

    updateData.lastVerified = new Date();

    if (data.companyLogoUrl !== undefined) {
        updateData.companyLogoUrl = (data.companyLogoUrl as string) || null;
    } else if (data.companyWebsite !== undefined) {
        updateData.companyLogoUrl = generateCompanyLogoUrl(data.companyWebsite as string);
    }

    if (data.title || data.company) {
        const newTitle = (data.title || existing.title) as string;
        const newCompany = (data.company || existing.company) as string;
        updateData.slug = generateSlug(newTitle, newCompany, existing.id as string);
    }

    return updateData as Prisma.OpportunityUpdateInput;
}

/**
 * Fields stripped from a create payload even though they are editable
 * on update: trust-pipeline outputs a brand-new row must not claim.
 * Counters, `deletedAt`, `expiredAt` and `status` never reach this
 * function - they are absent from EDITABLE_OPPORTUNITY_FIELDS, and
 * status is resolved server-side in createOpportunity.
 */
const CREATE_EXCLUDED_FIELDS = new Set(['trustLevel', 'linkHealth']);

/**
 * Build the Prisma create payload from caller-supplied opportunity
 * data, keeping only allowlisted editable fields (minus the
 * create-excluded trust fields above). Anything else the caller sent
 * - counters, `deletedAt`, `id`/`slug`/`postedByUserId`, unknown
 * keys - is dropped instead of being spread into prisma.create.
 */
export function buildOpportunityCreateData(
    data: Record<string, unknown>
): Record<string, unknown> {
    const createData: Record<string, unknown> = {};

    for (const field of EDITABLE_OPPORTUNITY_FIELDS) {
        if (CREATE_EXCLUDED_FIELDS.has(field)) continue;
        if (Object.prototype.hasOwnProperty.call(data, field) && data[field] !== undefined) {
            createData[field] = data[field];
        }
    }

    return createData;
}
