/**
 * Applications against one opportunity: paginated listing, read, create
 * (idempotent upsert), stage move with cross-tenant guard, and removal.
 *
 * Extracted verbatim from pipeline.service.ts (PipelineService); the
 * PipelineService facade there delegates to this class.
 */

import prisma from '../../database/prisma';
import { AppError } from '../../../middleware/errorHandler';
import {
    ApplicationStage,
    type OpportunityApplication,
} from '@fresherflow/database';
import type { Prisma } from '@prisma/client';
import {
    applicationInclude,
    clampLimit,
    deriveApplicationStage,
    normalizePage,
    type ListApplicationsOptions,
    type OpportunityApplicationWithUser,
    type PaginatedApplications,
} from './pipelineShared';

export class PipelineApplicationsService {
    /**
     * Paginated applicants for one listing.
     *
     * count and findMany go through one batched transaction: two independent
     * reads can disagree under concurrent writes and produce a page that reports
     * a total it does not have.
     */
    static async listApplications(
        opportunityId: string,
        opts: ListApplicationsOptions = {}
    ): Promise<PaginatedApplications> {
        const page = normalizePage(opts.page);
        const limit = clampLimit(opts.limit);

        const where: Prisma.OpportunityApplicationWhereInput = { opportunityId };
        if (opts.stageId) where.currentStageId = opts.stageId;
        if (opts.kind) where.currentStageKind = opts.kind;

        const [total, items] = await prisma.$transaction([
            prisma.opportunityApplication.count({ where }),
            prisma.opportunityApplication.findMany({
                where,
                include: applicationInclude,
                orderBy: { appliedAt: 'desc' },
                skip: (page - 1) * limit,
                take: limit,
            }),
        ]);

        return {
            items: items as OpportunityApplicationWithUser[],
            total,
            page,
            limit,
            // At least 1: an empty list still reports a page count, and 0 pages
            // reads like a broken response.
            pages: Math.max(1, Math.ceil(total / limit)),
        };
    }

    static async getApplication(applicationId: string): Promise<OpportunityApplicationWithUser | null> {
        const application = await prisma.opportunityApplication.findUnique({
            where: { id: applicationId },
            include: applicationInclude,
        });
        return (application as OpportunityApplicationWithUser | null) ?? null;
    }

    /**
     * Applying is idempotent: a double-tap or a retried request against the
     * @@unique([userId, opportunityId]) key is a UI accident, not a conflict, so
     * the existing application is returned rather than a 409. `update: {}` also
     * means re-applying never resets a candidate's progress.
     */
    static async createApplication(data: {
        userId: string;
        opportunityId: string;
    }): Promise<OpportunityApplication> {
        return prisma.opportunityApplication.upsert({
            where: {
                userId_opportunityId: {
                    userId: data.userId,
                    opportunityId: data.opportunityId,
                },
            },
            create: { userId: data.userId, opportunityId: data.opportunityId },
            update: {},
        });
    }

    /**
     * Moves a candidate to a stage of THIS opportunity's own pipeline.
     *
     * The comparison is against the raw opportunity.pipelineId, not the resolved
     * template: a listing with no pipeline is displayed against the platform
     * template, but that template is not the listing's process and must not
     * accept its candidates' moves.
     */
    static async moveApplication(
        applicationId: string,
        data: {
            toStageId: string;
            stage?: ApplicationStage;
            outcome?: string | null;
            outcomeData?: Record<string, unknown> | null;
        }
    ): Promise<OpportunityApplication> {
        const application = await prisma.opportunityApplication.findUnique({
            where: { id: applicationId },
            select: { id: true, userId: true, opportunityId: true, stage: true },
        });
        if (!application) throw new AppError('Application not found', 404);

        const targetStage = await prisma.recruitmentStage.findUnique({
            where: { id: data.toStageId },
        });
        if (!targetStage) throw new AppError('Target stage not found', 404);

        // The owning pipeline is read with its own query rather than via an
        // `include`. This is a security check, and a security check must not
        // depend on a relation having been hydrated: if `application.opportunity`
        // ever came back empty the comparison would silently degrade to `null`
        // and reject every legitimate move instead of allowing a wrong one.
        const opportunity = await prisma.opportunity.findUnique({
            where: { id: application.opportunityId },
            select: { pipelineId: true },
        });
        if (!opportunity) throw new AppError('Opportunity not found', 404);

        const owningPipelineId = opportunity.pipelineId ?? null;
        if (targetStage.pipelineId !== owningPipelineId) {
            throw new AppError('Target stage does not belong to this opportunity pipeline', 400);
        }

        // One write, so the fine-grained position and the coarse funnel stage can
        // never disagree and stageEnteredAt is stamped exactly once.
        const moved = await prisma.$transaction(async (tx) =>
            tx.opportunityApplication.update({
                where: { id: applicationId },
                data: {
                    currentStageId: targetStage.id,
                    currentStageKind: targetStage.kind,
                    stage: data.stage ?? deriveApplicationStage(targetStage.kind),
                    stageEnteredAt: new Date(),
                    outcome: data.outcome ?? null,
                    outcomeData: (data.outcomeData ?? null) as Prisma.InputJsonValue,
                },
            })
        );

        // Phase 8 notification integration: every stage move emits an
        // APPLICATION_UPDATE alert to the applicant. Fire-and-forget so a
        // notification failure never fails the move itself.
        void import('../alerts/applicationAlerts.service')
            .then(({ notifyApplicationStageChange }) =>
                notifyApplicationStageChange({
                    userId: application.userId,
                    opportunityId: application.opportunityId,
                    applicationId,
                    fromStage: String(application.stage),
                    toStage: String(moved.stage),
                    outcome: moved.outcome,
                })
            )
            .catch(() => { });

        return moved;
    }

    static async removeApplication(applicationId: string): Promise<void> {
        const application = await prisma.opportunityApplication.findUnique({
            where: { id: applicationId },
            select: { id: true },
        });
        if (!application) throw new AppError('Application not found', 404);
        await prisma.opportunityApplication.delete({ where: { id: applicationId } });
    }
}
