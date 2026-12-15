/**
 * Pipeline service facade.
 *
 * Each concern lives in its own sibling module; this facade re-exports
 * them and keeps the legacy PipelineService class delegating to them, so
 * existing imports from './pipeline.service' keep working unchanged:
 *
 * - ./pipelineShared (types, selects and validation helpers; not a
 *   service - only the names this module already exported are
 *   re-exported from it)
 * - ./pipelineCore.service (pipeline definitions and defaults)
 * - ./pipelineTemplates.service (platform template and resolution)
 * - ./pipelineStages.service (stage CRUD and reorder)
 * - ./pipelineApplications.service (opportunity applications)
 * - ./pipelineUserApplications.service (user-side journey)
 * - ./pipelineBoard.service (stage board)
 *
 * Nothing in those modules may import from pipeline.service.ts: this
 * facade imports them, so an import back would be a cycle.
 */

import type {
    ApplicationStage,
    OpportunityApplication,
    RecruitmentStage,
    RecruitmentStageKind,
} from '@fresherflow/database';
import { PipelineApplicationsService } from './pipelineApplications.service';
import { PipelineBoardService } from './pipelineBoard.service';
import { PipelineCoreService } from './pipelineCore.service';
import { PipelineStagesService } from './pipelineStages.service';
import { PipelineTemplatesService } from './pipelineTemplates.service';
import { PipelineUserApplicationsService } from './pipelineUserApplications.service';
import type {
    ListApplicationsOptions,
    OpportunityApplicationWithUser,
    PaginatedApplications,
    PipelineBoard,
    PipelineWithStages,
} from './pipelineShared';

// Names this module already exported before the split, re-exported from
// their new home in ./pipelineShared.
export {
    deriveApplicationStage,
    type ApplicationUser,
    type BoardColumn,
    type ListApplicationsOptions,
    type OpportunityApplicationWithUser,
    type PaginatedApplications,
    type PipelineBoard,
    type PipelineWithStages,
} from './pipelineShared';
export * from './pipelineApplications.service';
export * from './pipelineBoard.service';
export * from './pipelineCore.service';
export * from './pipelineStages.service';
export * from './pipelineTemplates.service';
export * from './pipelineUserApplications.service';

export class PipelineService {
    static readonly DEFAULT_PIPELINE_NAME = PipelineTemplatesService.DEFAULT_PIPELINE_NAME;
    static readonly DEFAULT_STAGES = PipelineTemplatesService.DEFAULT_STAGES;

    // Platform template (./pipelineTemplates.service)
    static async ensurePlatformTemplate(): Promise<PipelineWithStages> {
        return PipelineTemplatesService.ensurePlatformTemplate();
    }

    static async getPlatformTemplate(): Promise<PipelineWithStages | null> {
        return PipelineTemplatesService.getPlatformTemplate();
    }

    // Pipeline definitions (./pipelineCore.service)
    static async listForOrganization(organizationId: string): Promise<PipelineWithStages[]> {
        return PipelineCoreService.listForOrganization(organizationId);
    }

    static async getById(pipelineId: string): Promise<PipelineWithStages | null> {
        return PipelineCoreService.getById(pipelineId);
    }

    static async getForOpportunity(opportunityId: string): Promise<PipelineWithStages | null> {
        return PipelineTemplatesService.getForOpportunity(opportunityId);
    }

    static async createForOrganization(
        organizationId: string,
        data: {
            name: string;
            isDefault?: boolean;
            // Optional in the type because a validated request body is cast at the
            // route; the runtime check in PipelineCoreService is the real gate.
            stages?: Array<{ kind: RecruitmentStageKind; name: string; expectedDays?: number | null }>;
        }
    ): Promise<PipelineWithStages> {
        return PipelineCoreService.createForOrganization(organizationId, data);
    }

    static async updatePipeline(
        pipelineId: string,
        data: { name?: string; isDefault?: boolean }
    ): Promise<PipelineWithStages> {
        return PipelineCoreService.updatePipeline(pipelineId, data);
    }

    static async deletePipeline(pipelineId: string, _opts: { force?: boolean } = {}): Promise<void> {
        return PipelineCoreService.deletePipeline(pipelineId, _opts);
    }

    static async setDefaultPipeline(pipelineId: string): Promise<PipelineWithStages> {
        return PipelineCoreService.setDefaultPipeline(pipelineId);
    }

    // Stages (./pipelineStages.service)
    static async addStage(
        pipelineId: string,
        data: { kind: RecruitmentStageKind; name: string; expectedDays?: number | null }
    ): Promise<PipelineWithStages> {
        return PipelineStagesService.addStage(pipelineId, data);
    }

    static async updateStage(
        stageId: string,
        data: { name?: string; kind?: RecruitmentStageKind; expectedDays?: number | null }
    ): Promise<RecruitmentStage> {
        return PipelineStagesService.updateStage(stageId, data);
    }

    static async deleteStage(stageId: string, opts: { force?: boolean } = {}): Promise<void> {
        return PipelineStagesService.deleteStage(stageId, opts);
    }

    static async reorderStages(pipelineId: string, stageIds: string[]): Promise<RecruitmentStage[]> {
        return PipelineStagesService.reorderStages(pipelineId, stageIds);
    }

    // Opportunity applications (./pipelineApplications.service)
    static async listApplications(
        opportunityId: string,
        opts: ListApplicationsOptions = {}
    ): Promise<PaginatedApplications> {
        return PipelineApplicationsService.listApplications(opportunityId, opts);
    }

    static async getApplication(applicationId: string): Promise<OpportunityApplicationWithUser | null> {
        return PipelineApplicationsService.getApplication(applicationId);
    }

    static async createApplication(data: {
        userId: string;
        opportunityId: string;
    }): Promise<OpportunityApplication> {
        return PipelineApplicationsService.createApplication(data);
    }

    static async moveApplication(
        applicationId: string,
        data: {
            toStageId: string;
            stage?: ApplicationStage;
            outcome?: string | null;
            outcomeData?: Record<string, unknown> | null;
        }
    ): Promise<OpportunityApplication> {
        return PipelineApplicationsService.moveApplication(applicationId, data);
    }

    static async removeApplication(applicationId: string): Promise<void> {
        return PipelineApplicationsService.removeApplication(applicationId);
    }

    // User-side journey (./pipelineUserApplications.service)
    static async listApplicationsForUser(
        userId: string,
        opts: { stage?: ApplicationStage; page?: number; limit?: number } = {}
    ): Promise<PaginatedApplications> {
        return PipelineUserApplicationsService.listApplicationsForUser(userId, opts);
    }

    static async getUserApplicationSummary(userId: string): Promise<{
        total: number;
        byStage: Record<string, number>;
        outcomes: { accepted: number; rejected: number; withdrawn: number; active: number };
    }> {
        return PipelineUserApplicationsService.getUserApplicationSummary(userId);
    }

    static async getApplicationHistory(
        applicationId: string,
        actorId: string
    ): Promise<{
        application: OpportunityApplicationWithUser;
        history: Array<{ id: string; kind: string; sentAt: Date; metadata: string | null }>;
    }> {
        return PipelineUserApplicationsService.getApplicationHistory(applicationId, actorId);
    }

    static async withdrawApplication(
        applicationId: string,
        userId: string,
        outcome?: string | null
    ): Promise<OpportunityApplication> {
        return PipelineUserApplicationsService.withdrawApplication(applicationId, userId, outcome);
    }

    // Board (./pipelineBoard.service)
    static async boardForOpportunity(opportunityId: string): Promise<PipelineBoard> {
        return PipelineBoardService.boardForOpportunity(opportunityId);
    }

    static async boardForPipeline(pipelineId: string): Promise<PipelineBoard> {
        return PipelineBoardService.boardForPipeline(pipelineId);
    }
}
