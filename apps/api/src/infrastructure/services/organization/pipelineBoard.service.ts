/**
 * Pipeline board: applications grouped into one column per stage for an
 * opportunity or a pipeline.
 *
 * Extracted verbatim from pipeline.service.ts (PipelineService); the
 * PipelineService facade there delegates to this class.
 */

import prisma from '../../database/prisma';
import { AppError } from '../../../middleware/errorHandler';
import { RecruitmentStageKind, type RecruitmentStage } from '@fresherflow/database';
import type { Prisma } from '@prisma/client';
import { PipelineCoreService } from './pipelineCore.service';
import { PipelineTemplatesService } from './pipelineTemplates.service';
import {
    applicationInclude,
    type BoardColumn,
    type OpportunityApplicationWithUser,
    type PipelineBoard,
    type PipelineWithStages,
} from './pipelineShared';

export class PipelineBoardService {
    static async boardForOpportunity(opportunityId: string): Promise<PipelineBoard> {
        const pipeline = await PipelineTemplatesService.getForOpportunity(opportunityId);
        if (!pipeline) throw new AppError('Opportunity not found', 404);
        return this.buildBoard(pipeline, { opportunityId });
    }

    static async boardForPipeline(pipelineId: string): Promise<PipelineBoard> {
        const pipeline = await PipelineCoreService.getById(pipelineId);
        if (!pipeline) throw new AppError('Pipeline not found', 404);
        return this.buildBoard(pipeline, {});
    }

    /**
     * Two queries total: the pipeline with its stages, then every in-scope
     * application. Grouping happens here rather than in a per-stage query, so a
     * ten-stage board is two round trips instead of eleven.
     */
    private static async buildBoard(
        pipeline: PipelineWithStages,
        scope: { opportunityId?: string }
    ): Promise<PipelineBoard> {
        const stageIds = pipeline.stages.map((s) => s.id);

        // A candidate who has not been placed in a stage yet still belongs on the
        // board, so the filter is "in one of these stages, or in none of them".
        const scopeFilter: Prisma.OpportunityApplicationWhereInput = scope.opportunityId
            ? { opportunityId: scope.opportunityId }
            : {};
        const where: Prisma.OpportunityApplicationWhereInput = stageIds.length
            ? { ...scopeFilter, OR: [{ currentStageId: { in: stageIds } }, { currentStageId: null }] }
            : { ...scopeFilter, currentStageId: null };

        const applications = (await prisma.opportunityApplication.findMany({
            where,
            include: applicationInclude,
            orderBy: { appliedAt: 'desc' },
        })) as OpportunityApplicationWithUser[];

        const byStage = new Map<string, OpportunityApplicationWithUser[]>();
        // Every stage gets a column even when it is empty: a board whose columns
        // depend on candidate counts cannot be laid out, and a recruiter cannot
        // see that a step exists until someone reaches it.
        for (const stage of pipeline.stages) byStage.set(stage.id, []);

        const unplaced: OpportunityApplicationWithUser[] = [];
        for (const application of applications) {
            const column = byStage.get(application.currentStageId ?? '');
            if (column) column.push(application);
            else unplaced.push(application);
        }

        const columns: BoardColumn[] = pipeline.stages.map((stage) => ({
            stage,
            applications: byStage.get(stage.id) ?? [],
        }));

        // Synthetic leading column, identified by an empty stage id: it holds the
        // unplaced candidates and cannot collide with a real uuid.
        if (unplaced.length > 0) {
            columns.unshift({
                stage: {
                    id: '',
                    pipelineId: pipeline.id,
                    kind: RecruitmentStageKind.OTHER,
                    name: 'Not placed',
                    order: 0,
                    expectedDays: null,
                } as RecruitmentStage,
                applications: unplaced,
            });
        }

        return { pipeline, columns };
    }
}
