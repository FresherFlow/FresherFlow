/**
 * User-side application journey: the caller's own funnel records,
 * summary counts, derived history and self-withdrawal.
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
    normalizePage,
    type OpportunityApplicationWithUser,
    type PaginatedApplications,
} from './pipelineShared';

export class PipelineUserApplicationsService {
    /* ------------------------------------------------------------------ */
    /* Phase 8 — user-side journey (dashboard queries + history)           */
    /*                                                                     */
    /* UserAction stays the lightweight signal (VIEWED / SHARED / PLANNED / */
    /* OA — one row per user+opportunity, overwritten). Opportunity-       */
    /* Application is the funnel record (stage, currentStage, outcome).    */
    /* These queries read ONLY the funnel record; they never touch         */
    /* UserAction, so the distinction cannot blur.                         */
    /* ------------------------------------------------------------------ */

    /**
     * Paginated funnel records for one user (dashboard "my applications").
     * Ownership is the filter: `userId` comes from the access token, never a
     * query param.
     */
    static async listApplicationsForUser(
        userId: string,
        opts: { stage?: ApplicationStage; page?: number; limit?: number } = {}
    ): Promise<PaginatedApplications> {
        const page = normalizePage(opts.page);
        const limit = clampLimit(opts.limit);
        const where: Prisma.OpportunityApplicationWhereInput = { userId };
        if (opts.stage) where.stage = opts.stage;

        const [total, items] = await prisma.$transaction([
            prisma.opportunityApplication.count({ where }),
            prisma.opportunityApplication.findMany({
                where,
                include: {
                    ...applicationInclude,
                    opportunity: {
                        select: {
                            id: true,
                            slug: true,
                            title: true,
                            company: true,
                            category: true,
                            locations: true,
                            expiresAt: true,
                            applicationDeadline: true,
                            registrationDeadline: true,
                        },
                    },
                },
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
            pages: Math.max(1, Math.ceil(total / limit)),
        };
    }

    /** Counts by coarse stage + terminal outcome buckets for the dashboard. */
    static async getUserApplicationSummary(userId: string): Promise<{
        total: number;
        byStage: Record<string, number>;
        outcomes: { accepted: number; rejected: number; withdrawn: number; active: number };
    }> {
        const groups = await prisma.opportunityApplication.groupBy({
            by: ['stage'],
            where: { userId },
            _count: { _all: true },
        });
        const byStage: Record<string, number> = {};
        let total = 0;
        for (const g of groups) {
            byStage[g.stage] = g._count._all;
            total += g._count._all;
        }
        const accepted = byStage['ACCEPTED'] ?? 0;
        const rejected = byStage['REJECTED'] ?? 0;
        const withdrawn = byStage['WITHDRAWN'] ?? 0;
        return { total, byStage, outcomes: { accepted, rejected, withdrawn, active: total - accepted - rejected - withdrawn } };
    }

    /**
     * Stage history for one application. The schema has no history table by
     * design (frozen), so history is derived: the current record (stage,
     * currentStage, stageEnteredAt, outcome, appliedAt/updatedAt) plus the
     * APPLICATION_UPDATE alert deliveries in chronological order.
     */
    static async getApplicationHistory(
        applicationId: string,
        actorId: string
    ): Promise<{
        application: OpportunityApplicationWithUser;
        history: Array<{ id: string; kind: string; sentAt: Date; metadata: string | null }>;
    }> {
        const application = await prisma.opportunityApplication.findUnique({
            where: { id: applicationId },
            include: applicationInclude,
        });
        if (!application) throw new AppError('Application not found', 404);
        if ((application as { userId: string }).userId !== actorId) {
            throw new AppError('You do not have access to this application', 403);
        }
        const updates = await prisma.alertDelivery.findMany({
            where: {
                userId: actorId,
                opportunityId: application.opportunityId,
                kind: 'APPLICATION_UPDATE',
            },
            orderBy: { sentAt: 'asc' },
            select: { id: true, kind: true, sentAt: true, metadata: true },
        });
        return {
            application: application as OpportunityApplicationWithUser,
            history: updates.map((u) => ({
                id: u.id,
                kind: String(u.kind),
                sentAt: u.sentAt,
                metadata: u.metadata,
            })),
        };
    }

    /**
     * Candidate self-withdrawal: sets the coarse stage to WITHDRAWN with an
     * outcome, leaves the fine-grained currentStage pointer intact for audit,
     * and emits the APPLICATION_UPDATE alert. Ownership enforced here, not just
     * at the route, so the check survives router refactors.
     */
    static async withdrawApplication(
        applicationId: string,
        userId: string,
        outcome?: string | null
    ): Promise<OpportunityApplication> {
        const application = await prisma.opportunityApplication.findUnique({
            where: { id: applicationId },
            select: { id: true, userId: true, opportunityId: true, stage: true },
        });
        if (!application) throw new AppError('Application not found', 404);
        if (application.userId !== userId) {
            throw new AppError('You do not have access to this application', 403);
        }
        if (application.stage === ApplicationStage.WITHDRAWN) return application as OpportunityApplication;

        const updated = await prisma.opportunityApplication.update({
            where: { id: applicationId },
            data: {
                stage: ApplicationStage.WITHDRAWN,
                outcome: outcome ?? 'Withdrawn by candidate',
            },
        });

        void import('../alerts/applicationAlerts.service')
            .then(({ notifyApplicationStageChange }) =>
                notifyApplicationStageChange({
                    userId,
                    opportunityId: application.opportunityId,
                    applicationId,
                    fromStage: String(application.stage),
                    toStage: String(ApplicationStage.WITHDRAWN),
                    outcome: outcome ?? 'Withdrawn by candidate',
                })
            )
            .catch(() => { });

        return updated;
    }
}
