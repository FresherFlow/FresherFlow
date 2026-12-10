/**
 * Opportunity lifecycle writes: create, publish, update, soft-delete
 * and expire for a single opportunity.
 *
 * Extracted verbatim from opportunity.service.ts (OpportunityService);
 * the OpportunityService facade there delegates to this class.
 */

import prisma, { Prisma, OpportunityStatus as DbOpportunityStatus, OpportunityCategory as DbOpportunityCategory, EmploymentType as DbEmploymentType } from '../../database/prisma';
import { OpportunityStatus, OpportunityCategory, EmploymentType, Opportunity } from '@fresherflow/types';
import { generateSlug, generateCompanyLogoUrl } from '@fresherflow/utils';
import { buildOpportunityUpdateData, buildOpportunityCreateData } from './opportunityShared';
import { AppError } from '../../../middleware/errorHandler';

export class OpportunityLifecycleService {

    /**
     * Create new opportunity.
     *
     * Status contract: PUBLISHED by default - the value this facade
     * has always forced, preserved for callers that pass no status.
     * An explicit DRAFT or PUBLISHED from the caller is honored (so
     * a draft can flow into publishOpportunity), mirroring the
     * 'PUBLISHED' | 'DRAFT' create options in
     * application/opportunity/listingWrite.ts; any other status
     * falls back to PUBLISHED. No production caller currently goes
     * through this method (admin create uses listingWrite), so this
     * changes behaviour for no live flow.
     *
     * Only allowlisted fields reach prisma.create (see
     * buildOpportunityCreateData): caller-supplied counters,
     * deletedAt, trust fields, unknown keys, and id/slug/owner are
     * stripped or server-overridden below.
     */
    static async createOpportunity(data: Partial<Opportunity>, adminId: string) {
        // Generate unique slug
        const tempId = crypto.randomUUID();
        const slug = generateSlug(data.title || '', data.company || '', tempId);

        const createData = buildOpportunityCreateData(data as Record<string, unknown>);
        const status = data.status === OpportunityStatus.DRAFT || data.status === OpportunityStatus.PUBLISHED
            ? data.status
            : OpportunityStatus.PUBLISHED;

        const created = await prisma.opportunity.create({
            data: {
                ...(createData as Prisma.OpportunityUncheckedCreateInput),
                companyLogoUrl: data.companyLogoUrl || generateCompanyLogoUrl(data.companyWebsite),
                id: tempId,
                slug,
                postedByUserId: adminId,
                status: status as unknown as DbOpportunityStatus,
                category: (data.category || OpportunityCategory.EMPLOYMENT) as unknown as DbOpportunityCategory,
                employmentTypes: (data.employmentTypes?.length
                    ? data.employmentTypes
                    : [EmploymentType.FULL_TIME]) as unknown as DbEmploymentType[],
                recruitmentMethod: data.recruitmentMethod,
                title: data.title || '',
                company: data.company || '',
                description: data.description || '',
            },
            include: {
                driveDetails: true,
            },
        });


        return created;
    }

    /**
     * Publish opportunity (DRAFT → ACTIVE)
     */
    static async publishOpportunity(id: string, adminId: string) {
        const opportunity = await prisma.opportunity.findFirst({
            where: { id, deletedAt: null },
        });

        if (!opportunity) {
            throw new AppError('Opportunity not found', 404);
        }

        if (opportunity.postedByUserId !== adminId) {
            throw new AppError('Unauthorized', 403);
        }

        if (opportunity.status !== OpportunityStatus.DRAFT) {
            throw new AppError('Can only publish draft opportunities', 400);
        }

        const published = await prisma.opportunity.update({
            where: { id },
            data: {
                status: OpportunityStatus.PUBLISHED as unknown as DbOpportunityStatus,
                lastVerified: new Date(),
            },
        });

        // discoveryEmitter.trigger(); // Commented out to prevent automatic builds on publish
        return published;
    }

    /**
     * Update opportunity
     */
    static async updateOpportunity(id: string, data: Partial<Opportunity>, adminId: string) {
        const existing = await prisma.opportunity.findFirst({
            where: { id, deletedAt: null },
        });

        if (!existing) {
            throw new AppError('Opportunity not found', 404);
        }

        if (existing.postedByUserId !== adminId) {
            throw new AppError('Unauthorized', 403);
        }

        const updateData = buildOpportunityUpdateData(
            data as Record<string, unknown>,
            existing as unknown as { id: string; title: string; company: string }
        );

        const updated = await prisma.opportunity.update({
            where: { id },
            data: updateData,
            include: {
                driveDetails: true,
            },
        });

        // discoveryEmitter.trigger();
        return updated;
    }

    /**
     * Soft delete opportunity (sets deletedAt)
     */
    static async deleteOpportunity(id: string, adminId: string, reason: string) {
        // Only live rows are eligible: re-deleting an already-deleted row would
        // refresh deletedAt and erase the original deletion timestamp.
        const existing = await prisma.opportunity.findFirst({
            where: { id, deletedAt: null },
        });

        if (!existing) {
            throw new AppError('Opportunity not found', 404);
        }

        if (existing.postedByUserId !== adminId) {
            throw new AppError('Unauthorized', 403);
        }

        // Soft delete
        const deleted = await prisma.opportunity.update({
            where: { id },
            data: {
                status: OpportunityStatus.ARCHIVED as unknown as DbOpportunityStatus,
                deletedAt: new Date(),
                deletionReason: reason,
            },
        });


        // discoveryEmitter.trigger();
        return deleted;
    }

    /**
     * Expire opportunity (manual or automated).
     *
     * Guarded like its siblings: only live rows (deletedAt null) can
     * be expired, and a missing or soft-deleted id throws AppError
     * 404 instead of surfacing a raw Prisma P2025. No status guard -
     * neither the admin expire route nor bulk EXPIRE filters on
     * status, and no production caller goes through this method.
     */
    static async expireOpportunity(id: string) {
        const existing = await prisma.opportunity.findFirst({
            where: { id, deletedAt: null },
        });

        if (!existing) {
            throw new AppError('Opportunity not found', 404);
        }

        const expired = await prisma.opportunity.update({
            where: { id },
            data: {
                expiredAt: new Date(),
            },
        });

        // discoveryEmitter.trigger();
        return expired;
    }
}
