/**
 * Recruitment stages within a pipeline: add, update, delete with
 * candidate guard, and transactional reorder.
 *
 * Extracted verbatim from pipeline.service.ts (PipelineService); the
 * PipelineService facade there delegates to this class.
 */

import prisma from '../../database/prisma';
import { AppError } from '../../../middleware/errorHandler';
import { RecruitmentStageKind, type RecruitmentStage } from '@fresherflow/database';
import type { Prisma } from '@prisma/client';
import { PipelineCoreService } from './pipelineCore.service';
import {
    normalizeExpectedDays,
    normalizeStageName,
    withStages,
    type PipelineWithStages,
} from './pipelineShared';

async function assertNotTemplatePipeline(pipelineId: string): Promise<void> {
    const pipeline = await prisma.hiringPipeline.findUnique({
        where: { id: pipelineId },
        select: { isTemplate: true },
    });
    if (pipeline?.isTemplate) {
        throw new AppError('The platform default pipeline cannot be edited', 403);
    }
}

export class PipelineStagesService {
    static async addStage(
        pipelineId: string,
        data: { kind: RecruitmentStageKind; name: string; expectedDays?: number | null }
    ): Promise<PipelineWithStages> {
        const pipeline = await prisma.hiringPipeline.findUnique({
            where: { id: pipelineId },
            include: withStages,
        });
        if (!pipeline) throw new AppError('Pipeline not found', 404);
        if (pipeline.isTemplate) {
            throw new AppError('The platform default pipeline cannot be edited', 403);
        }

        const name = normalizeStageName(data.name);
        const last = pipeline.stages[pipeline.stages.length - 1];
        await prisma.recruitmentStage.create({
            data: {
                pipelineId,
                kind: data.kind,
                name,
                // Append to the end: an existing candidate's position never moves
                // because someone added a step.
                order: (last?.order ?? 0) + 1,
                expectedDays: normalizeExpectedDays(data.expectedDays),
            },
        });

        const updated = await PipelineCoreService.getById(pipelineId);
        if (!updated) throw new AppError('Pipeline not found', 404);
        return updated;
    }

    static async updateStage(
        stageId: string,
        data: { name?: string; kind?: RecruitmentStageKind; expectedDays?: number | null }
    ): Promise<RecruitmentStage> {
        const stage = await prisma.recruitmentStage.findUnique({ where: { id: stageId } });
        if (!stage) throw new AppError('Stage not found', 404);
        // Fix: template guard in-service, mirroring addStage/reorderStages —
        // previously only the routes happened to guard update/delete.
        await assertNotTemplatePipeline(stage.pipelineId);

        const patch: Prisma.RecruitmentStageUpdateInput = {};
        if (data.name !== undefined) patch.name = normalizeStageName(data.name);
        if (data.kind !== undefined) patch.kind = data.kind;
        if (data.expectedDays !== undefined) {
            patch.expectedDays = normalizeExpectedDays(data.expectedDays);
        }

        return prisma.recruitmentStage.update({ where: { id: stageId }, data: patch });
    }

    /**
     * A stage that still holds candidates is a 409, not a silent data loss on
     * someone's application. A caller that means it opts in with force.
     */
    static async deleteStage(stageId: string, opts: { force?: boolean } = {}): Promise<void> {
        const stage = await prisma.recruitmentStage.findUnique({ where: { id: stageId } });
        if (!stage) throw new AppError('Stage not found', 404);
        // Fix: template guard in-service, mirroring addStage/reorderStages.
        await assertNotTemplatePipeline(stage.pipelineId);

        if (!opts.force) {
            const held = await prisma.opportunityApplication.count({
                where: { currentStageId: stageId },
            });
            if (held > 0) {
                throw new AppError('Cannot delete a stage that has candidates', 409);
            }
        }

        await prisma.$transaction(async (tx) => {
            // Candidates that survive a forced delete must not keep pointing at a
            // row that no longer exists, nor keep a stale "entered stage" date.
            await tx.opportunityApplication.updateMany({
                where: { currentStageId: stageId },
                data: { currentStageId: null, currentStageKind: null, stageEnteredAt: null },
            });
            await tx.recruitmentStage.delete({ where: { id: stageId } });
        });
    }

    /**
     * Rewrites stage order to 1..N in the submitted sequence.
     *
     * WHY the exact-set check: a partial list would silently drop the omitted
     * stages off the end of the process, and a foreign stage id would reorder
     * another tenant's pipeline. Both are rejected before any write.
     */
    static async reorderStages(pipelineId: string, stageIds: string[]): Promise<RecruitmentStage[]> {
        const pipeline = await prisma.hiringPipeline.findUnique({
            where: { id: pipelineId },
            select: { id: true, isTemplate: true },
        });
        if (!pipeline) throw new AppError('Pipeline not found', 404);
        if (pipeline.isTemplate) {
            throw new AppError('The platform default pipeline cannot be edited', 403);
        }
        if (!Array.isArray(stageIds) || stageIds.length === 0) {
            throw new AppError('Stage list must contain every stage in this pipeline exactly once', 400);
        }

        // The owned-stage list is read with its own query rather than an
        // `include`. Validation must not depend on a relation being hydrated:
        // if `include` ever comes back empty the exact-set check would compare
        // against zero stages and reject every reorder, including a valid one.
        const existing = await prisma.recruitmentStage.findMany({
            where: { pipelineId },
            select: { id: true },
        });
        const owned = new Set(existing.map((s) => s.id));
        const exact =
            stageIds.length === owned.size && new Set(stageIds).size === owned.size && stageIds.every((id) => owned.has(id));
        if (!exact) {
            throw new AppError('Stage list must contain every stage in this pipeline exactly once', 400);
        }

        // The full stage rows are needed for the parking pass, which offsets each
        // stage's CURRENT order rather than assuming the submitted sequence.
        const current = await prisma.recruitmentStage.findMany({
            where: { pipelineId },
            orderBy: { order: 'asc' },
        });

        await prisma.$transaction(async (tx) => {
            // Two passes: @@unique([pipelineId, order]) means writing 1..N
            // directly collides with the orders still held by the other stages.
            // Parking every stage above the real range first makes the rewrite
            // collision free, still in one transaction.
            for (const stage of current) {
                await tx.recruitmentStage.update({
                    where: { id: stage.id },
                    data: { order: stage.order + 1000 },
                });
            }
            for (const [index, stageId] of stageIds.entries()) {
                await tx.recruitmentStage.update({
                    where: { id: stageId },
                    data: { order: index + 1 },
                });
            }
        });

        return prisma.recruitmentStage.findMany({
            where: { pipelineId },
            orderBy: { order: 'asc' },
        });
    }
}
