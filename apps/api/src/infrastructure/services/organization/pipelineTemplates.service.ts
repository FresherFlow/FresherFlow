/**
 * The platform template pipeline and opportunity-to-pipeline resolution.
 *
 * Extracted verbatim from pipeline.service.ts (PipelineService); the
 * PipelineService facade there delegates to this class.
 */

import prisma from '../../database/prisma';
import { RecruitmentStageKind } from '@fresherflow/database';
import { PipelineCoreService } from './pipelineCore.service';
import { withStages, type PipelineWithStages } from './pipelineShared';

export class PipelineTemplatesService {
    static readonly DEFAULT_PIPELINE_NAME = 'Standard Hiring Process';

    /** The funnel every employer starts from; expectedDays is guidance, not a promise. */
    static readonly DEFAULT_STAGES: ReadonlyArray<{
        kind: RecruitmentStageKind;
        name: string;
        expectedDays: number | null;
    }> = [
        { kind: RecruitmentStageKind.SCREENING, name: 'Applied', expectedDays: 5 },
        { kind: RecruitmentStageKind.ASSESSMENT, name: 'Assessment', expectedDays: 7 },
        { kind: RecruitmentStageKind.INTERVIEW, name: 'Interview', expectedDays: 7 },
        { kind: RecruitmentStageKind.OFFER, name: 'Offer', expectedDays: 5 },
        { kind: RecruitmentStageKind.ONBOARDING, name: 'Onboarding', expectedDays: 10 },
    ];

    /**
     * The platform template, created on first use.
     *
     * Idempotent by design: every opportunity without its own pipeline reads
     * this, so a missing template must never turn a public listing into a 500.
     * A concurrent creator can win the race, so a lost race is re-read rather
     * than surfaced as an error.
     */
    static async ensurePlatformTemplate(): Promise<PipelineWithStages> {
        const existing = await this.getPlatformTemplate();
        if (existing) return existing;

        try {
            const created = await prisma.$transaction(async (tx) => {
                const pipeline = await tx.hiringPipeline.create({
                    data: {
                        name: this.DEFAULT_PIPELINE_NAME,
                        isTemplate: true,
                        isDefault: false,
                        organizationId: null,
                    },
                });

                // The template is useless without its funnel: every listing that
                // has no pipeline renders this board, so an empty stage list would
                // give all of them a blank board. `order` is 1-based because
                // @@unique([pipelineId, order]) and every board consumer assume
                // 1-based positions.
                await tx.recruitmentStage.createMany({
                    data: this.DEFAULT_STAGES.map((stage, index) => ({
                        pipelineId: pipeline.id,
                        kind: stage.kind,
                        name: stage.name,
                        expectedDays: stage.expectedDays,
                        order: index + 1,
                    })),
                });

                return pipeline;
            });

            return (await PipelineCoreService.getById(created.id)) as PipelineWithStages;
        } catch (error) {
            // Another request created it between our read and our write.
            const raced = await this.getPlatformTemplate();
            if (raced) return raced;
            throw error;
        }
    }

    static async getPlatformTemplate(): Promise<PipelineWithStages | null> {
        const template = await prisma.hiringPipeline.findFirst({
            where: { isTemplate: true },
            include: withStages,
        });
        return (template as PipelineWithStages | null) ?? null;
    }

    /**
     * The pipeline a listing's candidates move through. A listing with no
     * pipeline of its own is displayed against the platform template.
     */
    static async getForOpportunity(opportunityId: string): Promise<PipelineWithStages | null> {
        const opportunity = await prisma.opportunity.findUnique({
            where: { id: opportunityId },
            select: { pipelineId: true },
        });
        if (!opportunity) return null;
        if (!opportunity.pipelineId) return this.ensurePlatformTemplate();

        return PipelineCoreService.getById(opportunity.pipelineId);
    }
}
