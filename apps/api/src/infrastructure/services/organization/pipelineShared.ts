/**
 * Helpers, selects and types shared by the pipeline modules extracted
 * from pipeline.service.ts.
 *
 * Nothing here may import from pipeline.service.ts: the facade re-exports
 * the service modules, so an import back would be a cycle.
 */

import { AppError } from '../../../middleware/errorHandler';
import {
    ApplicationStage,
    RecruitmentStageKind,
    type HiringPipeline,
    type OpportunityApplication,
    type RecruitmentStage,
    type User,
} from '@fresherflow/database';
import type { Prisma } from '@prisma/client';

export const MAX_NAME_LENGTH = 120;
export const DEFAULT_APPLICATION_LIMIT = 20;
export const MAX_APPLICATION_LIMIT = 100;

export interface PipelineWithStages extends HiringPipeline {
    stages: RecruitmentStage[];
}

export type ApplicationUser = Pick<User, 'id' | 'fullName' | 'username' | 'email'>;

export interface OpportunityApplicationWithUser extends OpportunityApplication {
    user: ApplicationUser;
    currentStage: RecruitmentStage | null;
}

export interface BoardColumn {
    stage: RecruitmentStage;
    applications: OpportunityApplicationWithUser[];
}

export interface PipelineBoard {
    pipeline: PipelineWithStages;
    columns: BoardColumn[];
}

export interface PaginatedApplications {
    items: OpportunityApplicationWithUser[];
    total: number;
    page: number;
    limit: number;
    pages: number;
}

export interface ListApplicationsOptions {
    stageId?: string;
    kind?: RecruitmentStageKind;
    page?: number;
    limit?: number;
}

/** Stages always come back in pipeline order — the order IS the process. */
export const withStages = {
    stages: { orderBy: { order: 'asc' as const } },
} satisfies Prisma.HiringPipelineInclude;

export const applicationInclude = {
    user: { select: { id: true, fullName: true, username: true, email: true } },
    currentStage: true,
} satisfies Prisma.OpportunityApplicationInclude;

/**
 * Coarse funnel stage per stage kind.
 *
 * WHY a map and not a value the client picks: the employer defines what their
 * rounds mean, and the coarse `stage` is what reporting filters on. Anything
 * with no natural coarse counterpart (screening, training, onboarding, a custom
 * step) stays IN_REVIEW rather than being invented.
 */
const STAGE_KIND_TO_APPLICATION_STAGE: Partial<Record<RecruitmentStageKind, ApplicationStage>> = {
    OFFER: ApplicationStage.OFFERED,
    ASSESSMENT: ApplicationStage.ASSESSMENT,
    CASE_STUDY: ApplicationStage.ASSESSMENT,
    GROUP_EXERCISE: ApplicationStage.ASSESSMENT,
    INTERVIEW: ApplicationStage.INTERVIEW,
};

export function deriveApplicationStage(kind: RecruitmentStageKind | null | undefined): ApplicationStage {
    if (!kind) return ApplicationStage.IN_REVIEW;
    return STAGE_KIND_TO_APPLICATION_STAGE[kind] ?? ApplicationStage.IN_REVIEW;
}

/** Clamps a caller-supplied page size into 1..100 so one request cannot ask for the table. */
export function clampLimit(limit?: number): number {
    if (typeof limit !== 'number' || !Number.isFinite(limit)) return DEFAULT_APPLICATION_LIMIT;
    const rounded = Math.floor(limit);
    if (rounded < 1) return 1;
    if (rounded > MAX_APPLICATION_LIMIT) return MAX_APPLICATION_LIMIT;
    return rounded;
}

export function normalizePage(page?: number): number {
    if (typeof page !== 'number' || !Number.isFinite(page)) return 1;
    const rounded = Math.floor(page);
    return rounded < 1 ? 1 : rounded;
}

/** expectedDays is advisory metadata; a nonsensical value is dropped, not stored. */
export function normalizeExpectedDays(days?: number | null): number | null {
    if (days === undefined || days === null) return null;
    if (typeof days !== 'number' || !Number.isFinite(days)) return null;
    const rounded = Math.floor(days);
    return rounded < 0 ? null : rounded;
}

export function normalizePipelineName(name?: string): string {
    const trimmed = (name ?? '').trim();
    if (!trimmed) throw new AppError('Pipeline name is required', 400);
    if (trimmed.length > MAX_NAME_LENGTH) {
        throw new AppError(`Pipeline name must be ${MAX_NAME_LENGTH} characters or fewer`, 400);
    }
    return trimmed;
}

export function normalizeStageName(name?: string): string {
    const trimmed = (name ?? '').trim();
    if (!trimmed) throw new AppError('Every stage needs a name', 400);
    if (trimmed.length > MAX_NAME_LENGTH) {
        throw new AppError(`Stage name must be ${MAX_NAME_LENGTH} characters or fewer`, 400);
    }
    return trimmed;
}
