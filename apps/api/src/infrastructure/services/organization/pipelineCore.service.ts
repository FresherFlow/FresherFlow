/**
 * Pipeline definitions: list, read, create, update, delete and default
 * handling for organisation pipelines.
 *
 * Extracted verbatim from pipeline.service.ts (PipelineService); the
 * PipelineService facade there delegates to this class.
 */

import prisma from '../../database/prisma';
import { AppError } from '../../../middleware/errorHandler';
import { RecruitmentStageKind } from '@fresherflow/database';
import type { Prisma } from '@prisma/client';
import {
    normalizeExpectedDays,
    normalizePipelineName,
    normalizeStageName,
    withStages,
    type PipelineWithStages,
} from './pipelineShared';

export class PipelineCoreService {
    static async listForOrganization(organizationId: string): Promise<PipelineWithStages[]> {
        const pipelines = await prisma.hiringPipeline.findMany({
            where: { organizationId },
            include: withStages,
            orderBy: { createdAt: 'asc' },
        });
        return pipelines as PipelineWithStages[];
    }

    static async getById(pipelineId: string): Promise<PipelineWithStages | null> {
        const pipeline = await prisma.hiringPipeline.findUnique({
            where: { id: pipelineId },
            include: withStages,
        });
        return (pipeline as PipelineWithStages | null) ?? null;
    }

    /**
     * Creating the org's default inside one transaction so two recruiters
     * clicking "set as default" at the same time cannot leave two defaults.
     */
    static async createForOrganization(
        organizationId: string,
        data: {
            name: string;
            isDefault?: boolean;
            // Optional in the type because a validated request body is cast at the
            // route; the runtime check below is the real gate.
            stages?: Array<{ kind: RecruitmentStageKind; name: string; expectedDays?: number | null }>;
        }
    ): Promise<PipelineWithStages> {
        const name = normalizePipelineName(data.name);
        if (!Array.isArray(data.stages) || data.stages.length === 0) {
            throw new AppError('A pipeline needs at least one stage', 400);
        }
        const stages = data.stages.map((stage) => ({
            kind: stage.kind,
            name: normalizeStageName(stage.name),
            expectedDays: normalizeExpectedDays(stage.expectedDays),
        }));

        const pipelineId = await prisma.$transaction(async (tx) => {
            if (data.isDefault) {
                await tx.hiringPipeline.updateMany({
                    where: { organizationId, isDefault: true },
                    data: { isDefault: false },
                });
            }
            const created = await tx.hiringPipeline.create({
                data: {
                    organizationId,
                    name,
                    isDefault: Boolean(data.isDefault),
                    isTemplate: false,
                    stages: {
                        // order starts at 1: the @@unique([pipelineId, order]) key
                        // and every consumer assume 1-based positions.
                        create: stages.map((stage, index) => ({ ...stage, order: index + 1 })),
                    },
                },
            });
            return created.id;
        });

        const pipeline = await this.getById(pipelineId);
        if (!pipeline) throw new AppError('Pipeline not found', 404);
        return pipeline;
    }

    static async updatePipeline(
        pipelineId: string,
        data: { name?: string; isDefault?: boolean }
    ): Promise<PipelineWithStages> {
        const existing = await prisma.hiringPipeline.findUnique({ where: { id: pipelineId } });
        if (!existing) throw new AppError('Pipeline not found', 404);
        if (existing.isTemplate) {
            throw new AppError('The platform default pipeline cannot be edited', 403);
        }

        const patch: Prisma.HiringPipelineUpdateInput = {};
        if (data.name !== undefined) patch.name = normalizePipelineName(data.name);
        if (data.isDefault !== undefined) patch.isDefault = data.isDefault;

        await prisma.$transaction(async (tx) => {
            if (data.isDefault === true && existing.organizationId) {
                await tx.hiringPipeline.updateMany({
                    where: {
                        organizationId: existing.organizationId,
                        isDefault: true,
                        id: { not: pipelineId },
                    },
                    data: { isDefault: false },
                });
            }
            await tx.hiringPipeline.update({ where: { id: pipelineId }, data: patch });
        });

        const pipeline = await this.getById(pipelineId);
        if (!pipeline) throw new AppError('Pipeline not found', 404);
        return pipeline;
    }

    /**
     * Opportunities are deliberately left alive: Opportunity.pipelineId is
     * onDelete SetNull, so deleting a pipeline degrades a listing to the platform
     * template instead of taking live applications down with it.
     */
    static async deletePipeline(pipelineId: string, _opts: { force?: boolean } = {}): Promise<void> {
        const existing = await prisma.hiringPipeline.findUnique({ where: { id: pipelineId } });
        if (!existing) throw new AppError('Pipeline not found', 404);
        if (existing.isTemplate) {
            throw new AppError('The platform default pipeline cannot be deleted', 403);
        }
        await prisma.hiringPipeline.delete({ where: { id: pipelineId } });
    }

    static async setDefaultPipeline(pipelineId: string): Promise<PipelineWithStages> {
        return this.updatePipeline(pipelineId, { isDefault: true });
    }
}
