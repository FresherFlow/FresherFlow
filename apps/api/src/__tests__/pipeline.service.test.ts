import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RecruitmentStageKind } from './helpers/dbEnums';
import { db, ORG_A, ORG_B, prismaMock, resetPrismaMock, TEMPLATE_ID } from './helpers/pipelineFixtures';
import type { Row } from './helpers/pipelineFixtures';

vi.mock('@fresherflow/database', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@fresherflow/database')>();
    return { ...actual, prisma: prismaMock, redis: {} };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: prismaMock,
    prisma: prismaMock,
}));

import { ApplicationStage } from '@fresherflow/types';

// Unit tests for the Phase 12 ATS / Hiring Pipeline service layer. No HTTP here —
// the route suite owns the HTTP surface.
//
// The service reads Prisma through `src/infrastructure/database/prisma`, which
// itself re-exports `@fresherflow/database`. Mocking the database package covers
// BOTH import shapes, so the test does not depend on which one the service picks.
// The local barrel is mocked too, for the same reason.



// ---------------------------------------------------------------------------
// Fixtures — rebuilt from scratch in every beforeEach, never shared
// ---------------------------------------------------------------------------

interface Column {
    stage: Row;
    applications: Row[];
}

interface PipelineServiceShape {
    DEFAULT_PIPELINE_NAME: string;
    DEFAULT_STAGES: ReadonlyArray<{ kind: string; name: string; expectedDays: number | null }>;
    ensurePlatformTemplate: () => Promise<Row>;
    getPlatformTemplate: () => Promise<Row | null>;
    listForOrganization: (organizationId: string) => Promise<Row[]>;
    getById: (pipelineId: string) => Promise<Row | null>;
    getForOpportunity: (opportunityId: string) => Promise<Row | null>;
    createForOrganization: (
        organizationId: string,
        data: {
            name: string;
            isDefault?: boolean;
            stages: Array<{ kind: string; name: string; expectedDays?: number | null }>;
        },
    ) => Promise<Row>;
    updatePipeline: (pipelineId: string, data: { name?: string; isDefault?: boolean }) => Promise<Row>;
    deletePipeline: (pipelineId: string) => Promise<unknown>;
    reorderStages: (pipelineId: string, stageIds: string[]) => Promise<unknown>;
    addStage: (pipelineId: string, data: { kind: string; name: string; expectedDays?: number | null }) => Promise<Row>;
    updateStage: (stageId: string, data: { name?: string; expectedDays?: number | null }) => Promise<Row>;
    deleteStage: (stageId: string) => Promise<unknown>;
    listApplications: (
        opportunityId: string,
        options?: { page?: number; limit?: number },
    ) => Promise<{ applications: Row[]; pagination: { page: number; limit: number; total: number; pages: number } }>;
    createApplication: (
        userId: string,
        opportunityId: string,
        data?: { pipelineId?: string; stageId?: string },
    ) => Promise<Row>;
    moveApplication: (userId: string, applicationId: string, data: { stageId: string; stage?: string }) => Promise<Row>;
    removeApplication: (userId: string, applicationId: string) => Promise<unknown>;
    boardForOpportunity: (opportunityId: string) => Promise<{ columns: Column[] }>;
    boardForPipeline: (pipelineId: string) => Promise<{ columns: Column[] }>;
}

let PipelineService: PipelineServiceShape;

function seedTemplatePipeline(): void {
    db.hiringPipeline.push({
        id: TEMPLATE_ID,
        organizationId: null,
        name: 'Standard Hiring Process',
        isDefault: false,
        isTemplate: true,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    const stageRows: Array<[string, string, number]> = [
        ['stage-screen', RecruitmentStageKind.SCREENING, 1],
        ['stage-assess', RecruitmentStageKind.ASSESSMENT, 2],
        ['stage-interview', RecruitmentStageKind.INTERVIEW, 3],
        ['stage-offer', RecruitmentStageKind.OFFER, 4],
        ['stage-onboard', RecruitmentStageKind.ONBOARDING, 5],
    ];
    for (const [id, kind, order] of stageRows) {
        db.recruitmentStage.push({
            id,
            pipelineId: TEMPLATE_ID,
            kind,
            name: kind,
            order,
            expectedDays: null,
        });
    }
}

function seedOrgPipeline(id: string, organizationId: string, isDefault: boolean): void {
    db.hiringPipeline.push({
        id,
        organizationId,
        name: `Pipeline ${id}`,
        isDefault,
        isTemplate: false,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    db.recruitmentStage.push(
        {
            id: `${id}-s1`,
            pipelineId: id,
            kind: RecruitmentStageKind.SCREENING,
            name: 'Applied',
            order: 1,
            expectedDays: null,
        },
        {
            id: `${id}-s2`,
            pipelineId: id,
            kind: RecruitmentStageKind.INTERVIEW,
            name: 'Interview',
            order: 2,
            expectedDays: 3,
        },
    );
}

/** Resolves to the thrown AppError statusCode, or 0 if the call succeeded. */
async function statusOf(p: Promise<unknown>): Promise<number> {
    try {
        await p;
        return 0;
    } catch (err) {
        return (err as { statusCode?: number }).statusCode ?? 0;
    }
}

beforeEach(async () => {
    resetPrismaMock();

    if (!PipelineService) {
        const mod = await import('../infrastructure/services/organization/pipeline.service');
        PipelineService = (mod as unknown as { PipelineService: PipelineServiceShape }).PipelineService;
    }
});

// ---------------------------------------------------------------------------
// 1. Platform template
// ---------------------------------------------------------------------------

describe('PipelineService.ensurePlatformTemplate', () => {
    it('is idempotent: the second call reuses the existing template and creates no second pipeline', async () => {
        seedTemplatePipeline();

        const first = await PipelineService.ensurePlatformTemplate();
        const second = await PipelineService.ensurePlatformTemplate();

        expect(first.id).toBe(TEMPLATE_ID);
        expect(second.id).toBe(TEMPLATE_ID);
        expect(db.hiringPipeline.filter((p) => p.isTemplate === true)).toHaveLength(1);
        expect(prismaMock.hiringPipeline.create).not.toHaveBeenCalled();
    });

    it('creates the template with ordered stages when none exists yet', async () => {
        const template = await PipelineService.ensurePlatformTemplate();

        expect(db.hiringPipeline.filter((p) => p.isTemplate === true)).toHaveLength(1);
        expect(template.organizationId).toBeNull();
        const stages = db.recruitmentStage.filter((s) => s.pipelineId === template.id);
        expect(stages.length).toBeGreaterThan(0);
        expect(stages.map((s) => s.order)).toEqual(stages.map((_s, i) => i + 1));
    });
});

// ---------------------------------------------------------------------------
// 2. createForOrganization validation
// ---------------------------------------------------------------------------

describe('PipelineService.createForOrganization validation', () => {
    it('rejects a missing or empty name with 400', async () => {
        const stages = [{ kind: RecruitmentStageKind.SCREENING, name: 'Applied' }];
        expect(await statusOf(PipelineService.createForOrganization(ORG_A, { name: '', stages }))).toBe(400);
        expect(await statusOf(PipelineService.createForOrganization(ORG_A, { name: '   ', stages }))).toBe(400);
    });

    it('rejects a zero-stage pipeline with 400', async () => {
        expect(await statusOf(PipelineService.createForOrganization(ORG_A, { name: 'Empty', stages: [] }))).toBe(400);
        expect(db.hiringPipeline).toHaveLength(0);
    });

    it('trims the name and persists stages ordered 1..N', async () => {
        const created = await PipelineService.createForOrganization(ORG_A, {
            name: '  Campus Hiring  ',
            stages: [
                { kind: RecruitmentStageKind.SCREENING, name: 'Applied' },
                { kind: RecruitmentStageKind.OFFER, name: 'Offer', expectedDays: 7 },
            ],
        });

        expect(created.organizationId).toBe(ORG_A);
        expect(String(created.name).trim()).toBe('Campus Hiring');
        expect(db.recruitmentStage.filter((s) => s.pipelineId === created.id).map((s) => s.order)).toEqual([1, 2]);
    });
});

// ---------------------------------------------------------------------------
// 3. isDefault clears the other org defaults
// ---------------------------------------------------------------------------

describe('PipelineService.createForOrganization default handling', () => {
    it('clears the other org defaults inside a transaction when isDefault is true', async () => {
        seedOrgPipeline('pipe-a', ORG_A, true);
        seedOrgPipeline('pipe-b', ORG_A, false);

        await PipelineService.createForOrganization(ORG_A, {
            name: 'New Default',
            isDefault: true,
            stages: [{ kind: RecruitmentStageKind.SCREENING, name: 'Applied' }],
        });

        expect(prismaMock.$transaction).toHaveBeenCalled();
        expect(db.hiringPipeline.find((p) => p.id === 'pipe-a')?.isDefault).toBe(false);
        // Exactly one default survives for the org, and it is the new pipeline.
        const defaults = db.hiringPipeline.filter((p) => p.organizationId === ORG_A && p.isDefault === true);
        expect(defaults).toHaveLength(1);
        expect(defaults[0].name).toBe('New Default');
    });

    it('leaves other defaults untouched when isDefault is not requested', async () => {
        seedOrgPipeline('pipe-a', ORG_A, true);

        await PipelineService.createForOrganization(ORG_A, {
            name: 'Secondary',
            stages: [{ kind: RecruitmentStageKind.SCREENING, name: 'Applied' }],
        });

        expect(db.hiringPipeline.find((p) => p.id === 'pipe-a')?.isDefault).toBe(true);
    });
});

// ---------------------------------------------------------------------------
// 4. The platform template is immutable
// ---------------------------------------------------------------------------

describe('PipelineService template protection', () => {
    it('refuses to update the platform template with 403', async () => {
        seedTemplatePipeline();
        expect(await statusOf(PipelineService.updatePipeline(TEMPLATE_ID, { name: 'Hijacked' }))).toBe(403);
    });

    it('refuses to delete the platform template with 403', async () => {
        seedTemplatePipeline();
        expect(await statusOf(PipelineService.deletePipeline(TEMPLATE_ID))).toBe(403);
        expect(db.hiringPipeline.find((p) => p.id === TEMPLATE_ID)).toBeDefined();
    });

    it('still allows updating and deleting an organization pipeline', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);

        const updated = await PipelineService.updatePipeline('pipe-a', { name: 'Renamed' });
        expect(updated.name).toBe('Renamed');

        await PipelineService.deletePipeline('pipe-a');
        expect(db.hiringPipeline.find((p) => p.id === 'pipe-a')).toBeUndefined();
    });
});

// ---------------------------------------------------------------------------
// 5. deleteStage is blocked while applications reference the stage
// ---------------------------------------------------------------------------

describe('PipelineService.deleteStage', () => {
    it('rejects an unknown stage with 404', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);

        expect(await statusOf(PipelineService.deleteStage('stage-missing'))).toBe(404);
    });

    it('refuses with 409 while applications are still on the stage', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);
        db.opportunityApplication.push({
            id: 'app-1',
            userId: 'user-1',
            opportunityId: 'opp-1',
            currentStageId: 'pipe-a-s1',
        });

        expect(await statusOf(PipelineService.deleteStage('pipe-a-s1'))).toBe(409);
        expect(db.recruitmentStage.find((s) => s.id === 'pipe-a-s1')).toBeDefined();
    });

    it('force-delete nulls held candidates instead of refusing', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);
        db.opportunityApplication.push({
            id: 'app-held',
            userId: 'user-1',
            opportunityId: 'opp-1',
            currentStageId: 'pipe-a-s1',
            currentStageKind: RecruitmentStageKind.SCREENING,
            stageEnteredAt: new Date('2026-04-01T00:00:00.000Z'),
        });

        await (PipelineService.deleteStage as (id: string, opts?: { force?: boolean }) => Promise<unknown>)('pipe-a-s1', { force: true });

        expect(db.recruitmentStage.find((s) => s.id === 'pipe-a-s1')).toBeUndefined();
        expect(db.opportunityApplication.find((a) => a.id === 'app-held')).toMatchObject({
            currentStageId: null,
            currentStageKind: null,
            stageEnteredAt: null,
        });
    });

    it('succeeds when no application references the stage', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);

        await PipelineService.deleteStage('pipe-a-s1');

        expect(db.recruitmentStage.find((s) => s.id === 'pipe-a-s1')).toBeUndefined();
        expect(db.recruitmentStage.find((s) => s.id === 'pipe-a-s2')).toBeDefined();
    });
});

describe('PipelineService.addStage', () => {
    it('appends at last order + 1 with trimmed name and floored expectedDays, returning the updated pipeline', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);

        const result = await PipelineService.addStage('pipe-a', {
            kind: RecruitmentStageKind.OFFER,
            name: '  Offer  ',
            expectedDays: 2.9,
        });

        const created = db.recruitmentStage.find((s) => s.name === 'Offer');
        expect(created).toMatchObject({ pipelineId: 'pipe-a', kind: RecruitmentStageKind.OFFER, order: 3, expectedDays: 2 });
        expect(result.stages).toHaveLength(3);
        expect(result.stages[2]).toMatchObject({ name: 'Offer', order: 3 });
    });

    it('starts at order 1 for a pipeline with no stages yet', async () => {
        db.hiringPipeline.push({
            id: 'pipe-empty',
            organizationId: ORG_A,
            name: 'Empty',
            isDefault: false,
            isTemplate: false,
            createdAt: new Date('2026-01-01T00:00:00.000Z'),
        });

        await PipelineService.addStage('pipe-empty', { kind: RecruitmentStageKind.SCREENING, name: 'Applied' });

        expect(db.recruitmentStage.find((s) => s.pipelineId === 'pipe-empty')).toMatchObject({ order: 1, expectedDays: null });
    });

    it('normalizes a negative expectedDays to null', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);

        await PipelineService.addStage('pipe-a', { kind: RecruitmentStageKind.OFFER, name: 'Offer', expectedDays: -5 });

        expect(db.recruitmentStage.find((s) => s.name === 'Offer')?.expectedDays).toBeNull();
    });

    it('rejects an unknown pipeline with 404 and a template pipeline with 403', async () => {
        seedTemplatePipeline();

        expect(await statusOf(PipelineService.addStage('pipe-missing', { kind: RecruitmentStageKind.OFFER, name: 'X' }))).toBe(404);
        expect(await statusOf(PipelineService.addStage(TEMPLATE_ID, { kind: RecruitmentStageKind.OFFER, name: 'X' }))).toBe(403);
    });

    it('throws 404 when the pipeline vanishes between create and re-read', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);
        const pipelineRow = db.hiringPipeline.find((p) => p.id === 'pipe-a')!;
        prismaMock.hiringPipeline.findUnique
            .mockResolvedValueOnce({ ...pipelineRow, stages: db.recruitmentStage.filter((s) => s.pipelineId === 'pipe-a') })
            .mockResolvedValueOnce(null);

        expect(await statusOf(PipelineService.addStage('pipe-a', { kind: RecruitmentStageKind.OFFER, name: 'Offer' }))).toBe(404);
        // The stage was still created before the re-read failed.
        expect(db.recruitmentStage.find((s) => s.name === 'Offer')).toBeDefined();
    });

    it('rejects a blank stage name with 400', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);

        expect(await statusOf(PipelineService.addStage('pipe-a', { kind: RecruitmentStageKind.OFFER, name: '   ' }))).toBe(400);
        expect(db.recruitmentStage).toHaveLength(2);
    });
});

describe('PipelineService.updateStage', () => {
    it('patches only the provided fields (name trimmed, expectedDays floored)', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);

        const updated = await PipelineService.updateStage('pipe-a-s1', { name: '  Applied v2 ', expectedDays: 3.7 });

        expect(updated).toMatchObject({ id: 'pipe-a-s1', name: 'Applied v2', expectedDays: 3 });
    });

    it('stores kind changes and null expectedDays clearing', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);

        const updated = await PipelineService.updateStage(
            'pipe-a-s2',
            { kind: RecruitmentStageKind.ASSESSMENT, expectedDays: null } as never,
        );

        expect(updated).toMatchObject({ kind: RecruitmentStageKind.ASSESSMENT, expectedDays: null });
    });

    it('patches name only, leaving expectedDays untouched when omitted', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);

        const updated = await PipelineService.updateStage('pipe-a-s2', { name: 'Interview v2' });

        expect(updated).toMatchObject({ id: 'pipe-a-s2', name: 'Interview v2', expectedDays: 3 });
    });

    it('still updates a stage whose pipeline row is gone (template check tolerates null)', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);
        db.recruitmentStage.push({
            id: 'stage-orphan',
            pipelineId: 'pipe-gone',
            kind: RecruitmentStageKind.SCREENING,
            name: 'Orphan',
            order: 1,
            expectedDays: null,
        });

        const updated = await PipelineService.updateStage('stage-orphan', { name: 'Orphan v2' });

        expect(updated.name).toBe('Orphan v2');
    });

    it('rejects an unknown stage with 404', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);

        expect(await statusOf(PipelineService.updateStage('stage-missing', { name: 'X' }))).toBe(404);
    });

    it('Fix: refuse to update a stage of the platform template pipeline with 403', async () => {
        seedTemplatePipeline();

        expect(await statusOf(PipelineService.updateStage('stage-screen', { name: 'Renamed' }))).toBe(403);
        expect(db.recruitmentStage.find((s) => s.id === 'stage-screen')?.name).toBe(RecruitmentStageKind.SCREENING);
    });

    it('Fix: refuse to delete a stage of the platform template pipeline with 403', async () => {
        seedTemplatePipeline();

        expect(await statusOf(PipelineService.deleteStage('stage-screen'))).toBe(403);
        expect(db.recruitmentStage.find((s) => s.id === 'stage-screen')).toBeDefined();
    });
});

// ---------------------------------------------------------------------------
// 6. reorderStages validates the id set before rewriting order
// ---------------------------------------------------------------------------

describe('PipelineService.reorderStages', () => {
    it('rejects with 400 when the submitted id set does not exactly match the pipeline stages', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);

        // One id short of the two real stages.
        expect(await statusOf(PipelineService.reorderStages('pipe-a', ['pipe-a-s1']))).toBe(400);
        // A stage belonging to a different pipeline.
        expect(await statusOf(PipelineService.reorderStages('pipe-a', ['pipe-a-s1', 'pipe-b-s2']))).toBe(400);

        // Orders are untouched by the rejected calls.
        expect(db.recruitmentStage.find((s) => s.id === 'pipe-a-s1')?.order).toBe(1);
        expect(db.recruitmentStage.find((s) => s.id === 'pipe-a-s2')?.order).toBe(2);
    });

    it('rewrites order 1..N when the id set matches exactly', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);

        await PipelineService.reorderStages('pipe-a', ['pipe-a-s2', 'pipe-a-s1']);

        expect(db.recruitmentStage.find((s) => s.id === 'pipe-a-s2')?.order).toBe(1);
        expect(db.recruitmentStage.find((s) => s.id === 'pipe-a-s1')?.order).toBe(2);
    });

    it('rejects an unknown pipeline with 404', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);

        expect(await statusOf(PipelineService.reorderStages('pipe-missing', ['pipe-a-s1']))).toBe(404);
    });

    it('refuses to reorder the platform template with 403', async () => {
        seedTemplatePipeline();

        expect(
            await statusOf(PipelineService.reorderStages(TEMPLATE_ID, ['stage-assess', 'stage-screen', 'stage-interview', 'stage-offer', 'stage-onboard'])),
        ).toBe(403);
    });

    it('rejects an empty or non-array stage list with 400', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);

        expect(await statusOf(PipelineService.reorderStages('pipe-a', []))).toBe(400);
        expect(await statusOf(PipelineService.reorderStages('pipe-a', null as never))).toBe(400);
        expect(db.recruitmentStage.find((s) => s.id === 'pipe-a-s1')?.order).toBe(1);
    });

    it('rejects a duplicated stage id list with 400', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);

        expect(await statusOf(PipelineService.reorderStages('pipe-a', ['pipe-a-s1', 'pipe-a-s1']))).toBe(400);
        expect(db.recruitmentStage.find((s) => s.id === 'pipe-a-s1')?.order).toBe(1);
    });
});

// ---------------------------------------------------------------------------
// 7-9. moveApplication
// ---------------------------------------------------------------------------

describe('PipelineService.moveApplication', () => {
    beforeEach(() => {
        seedOrgPipeline('pipe-a', ORG_A, false);
        seedOrgPipeline('pipe-b', ORG_B, false);
        db.opportunity.push({ id: 'opp-1', pipelineId: 'pipe-a', organizationId: ORG_A });
        db.opportunityApplication.push({
            id: 'app-1',
            userId: 'user-1',
            opportunityId: 'opp-1',
            currentStageId: 'pipe-a-s1',
            currentStageKind: RecruitmentStageKind.SCREENING,
            stage: ApplicationStage.IN_REVIEW,
        });
    });

    it('rejects with 400 when the target stage belongs to a different pipeline than the application opportunity', async () => {
        expect(await statusOf(PipelineService.moveApplication('app-1', { toStageId: 'pipe-b-s2' }))).toBe(400);
        expect(db.opportunityApplication.find((a) => a.id === 'app-1')?.currentStageId).toBe('pipe-a-s1');
    });

    it('denormalises currentStageKind and resets stageEnteredAt from the target stage', async () => {
        const before = Date.now();
        const moved = await PipelineService.moveApplication('app-1', { toStageId: 'pipe-a-s2' });
        const after = Date.now();

        expect(moved.currentStageId).toBe('pipe-a-s2');
        expect(moved.currentStageKind).toBe(RecruitmentStageKind.INTERVIEW);
        const entered = new Date(moved.stageEnteredAt as string).getTime();
        expect(entered).toBeGreaterThanOrEqual(before - 1000);
        expect(entered).toBeLessThanOrEqual(after + 1000);
    });

    it('derives the coarse stage from the stage kind when the caller omits it', async () => {
        const cases: Array<[string, string]> = [
            [RecruitmentStageKind.OFFER, ApplicationStage.OFFERED],
            [RecruitmentStageKind.ASSESSMENT, ApplicationStage.ASSESSMENT],
            [RecruitmentStageKind.INTERVIEW, ApplicationStage.INTERVIEW],
            [RecruitmentStageKind.SCREENING, ApplicationStage.IN_REVIEW],
            [RecruitmentStageKind.TRAINING, ApplicationStage.IN_REVIEW],
        ];
        cases.forEach(([kind], i) => {
            db.recruitmentStage.push({
                id: `kind-${kind}`,
                pipelineId: 'pipe-a',
                kind,
                name: kind,
                order: 10 + i,
                expectedDays: null,
            });
        });

        for (const [kind, expected] of cases) {
            const moved = await PipelineService.moveApplication('app-1', { toStageId: `kind-${kind}` });
            expect(moved.stage).toBe(expected);
            expect(moved.currentStageKind).toBe(kind);
        }
    });
});

// ---------------------------------------------------------------------------
// 10. createApplication is idempotent
// ---------------------------------------------------------------------------

describe('PipelineService.createApplication', () => {
    beforeEach(() => {
        seedOrgPipeline('pipe-a', ORG_A, false);
        db.opportunity.push({ id: 'opp-1', pipelineId: 'pipe-a', organizationId: ORG_A });
    });

    it('is idempotent via the [userId, opportunityId] upsert: a second call updates rather than creating', async () => {
        const first = await PipelineService.createApplication({ userId: 'user-1', opportunityId: 'opp-1' });
        const second = await PipelineService.createApplication({ userId: 'user-1', opportunityId: 'opp-1' });

        expect(first.id).toBe(second.id);
        expect(db.opportunityApplication).toHaveLength(1);
        expect(prismaMock.opportunityApplication.create).not.toHaveBeenCalled();
        expect(prismaMock.opportunityApplication.upsert).toHaveBeenCalledTimes(2);
    });

    it('keeps applications for different candidates separate', async () => {
        const a = await PipelineService.createApplication({ userId: 'user-1', opportunityId: 'opp-1' });
        const b = await PipelineService.createApplication({ userId: 'user-2', opportunityId: 'opp-1' });

        expect(a.id).not.toBe(b.id);
        expect(db.opportunityApplication).toHaveLength(2);
    });
});

// ---------------------------------------------------------------------------
// 11. listApplications clamps limit and reports pagination
// ---------------------------------------------------------------------------

describe('PipelineService.listApplications', () => {
    beforeEach(() => {
        seedOrgPipeline('pipe-a', ORG_A, false);
        db.opportunity.push({ id: 'opp-1', pipelineId: 'pipe-a', organizationId: ORG_A });
        for (let i = 0; i < 150; i += 1) {
            db.opportunityApplication.push({
                id: `app-${i}`,
                userId: `user-${i}`,
                opportunityId: 'opp-1',
                currentStageId: 'pipe-a-s1',
            });
        }
    });

    it('clamps limit into 1..100 and reports a consistent pagination block', async () => {
        const over = await PipelineService.listApplications('opp-1', { page: 1, limit: 5000 });
        expect(over.limit).toBe(100);
        expect(over.total).toBe(150);
        expect(over.pages).toBe(2);
        expect(over.items.length).toBeLessThanOrEqual(100);

        const zero = await PipelineService.listApplications('opp-1', { page: 1, limit: 0 });
        expect(zero.limit).toBe(1);

        const negative = await PipelineService.listApplications('opp-1', { page: 1, limit: -25 });
        expect(negative.limit).toBe(1);
    });
});

// ---------------------------------------------------------------------------
// 12. getForOpportunity falls back to the platform template
// ---------------------------------------------------------------------------

describe('PipelineService.getForOpportunity', () => {
    it('falls back to the platform template when the opportunity has no pipelineId', async () => {
        seedTemplatePipeline();
        db.opportunity.push({ id: 'opp-bare', pipelineId: null });

        const resolved = await PipelineService.getForOpportunity('opp-bare');

        expect(resolved?.id).toBe(TEMPLATE_ID);
    });

    it('returns the opportunity pipeline when one is set', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);
        db.opportunity.push({ id: 'opp-1', pipelineId: 'pipe-a' });

        const resolved = await PipelineService.getForOpportunity('opp-1');

        expect(resolved?.id).toBe('pipe-a');
    });
});

// ---------------------------------------------------------------------------
// 13. boardForOpportunity groups applications into stage columns
// ---------------------------------------------------------------------------

describe('PipelineService.boardForOpportunity', () => {
    it('groups applications into per-stage columns', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);
        db.opportunity.push({ id: 'opp-1', pipelineId: 'pipe-a', organizationId: ORG_A });
        db.opportunityApplication.push(
            { id: 'app-1', userId: 'u1', opportunityId: 'opp-1', currentStageId: 'pipe-a-s1' },
            { id: 'app-2', userId: 'u2', opportunityId: 'opp-1', currentStageId: 'pipe-a-s1' },
            { id: 'app-3', userId: 'u3', opportunityId: 'opp-1', currentStageId: 'pipe-a-s2' },
        );

        const board = await PipelineService.boardForOpportunity('opp-1');

        const byStage = new Map(board.columns.map((c) => [String(c.stage.id), c.applications.map((a) => a.id)]));
        expect(byStage.get('pipe-a-s1')).toEqual(['app-1', 'app-2']);
        expect(byStage.get('pipe-a-s2')).toEqual(['app-3']);
    });

    it('leads with a synthetic Not placed column for candidates with no stage', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);
        db.opportunity.push({ id: 'opp-1', pipelineId: 'pipe-a', organizationId: ORG_A });
        db.opportunityApplication.push(
            { id: 'app-placed', userId: 'u1', opportunityId: 'opp-1', currentStageId: 'pipe-a-s1' },
            { id: 'app-unplaced', userId: 'u2', opportunityId: 'opp-1', currentStageId: null },
        );

        const board = await PipelineService.boardForOpportunity('opp-1');

        expect(board.columns).toHaveLength(3);
        expect(board.columns[0].stage).toMatchObject({ id: '', name: 'Not placed', order: 0 });
        expect(board.columns[0].stage.kind).toBe(RecruitmentStageKind.OTHER);
        expect(board.columns[0].applications.map((a) => a.id)).toEqual(['app-unplaced']);
        expect(board.columns[1].stage.id).toBe('pipe-a-s1');
    });

    it('rejects with 404 when the opportunity does not exist', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);

        expect(await statusOf(PipelineService.boardForOpportunity('opp-missing'))).toBe(404);
    });
});

describe('PipelineService.boardForPipeline', () => {
    it('groups every application on the pipeline regardless of opportunity', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);
        seedOrgPipeline('pipe-b', ORG_B, false);
        db.opportunityApplication.push(
            { id: 'app-1', userId: 'u1', opportunityId: 'opp-1', currentStageId: 'pipe-a-s1' },
            { id: 'app-2', userId: 'u2', opportunityId: 'opp-2', currentStageId: 'pipe-a-s2' },
            { id: 'app-other', userId: 'u3', opportunityId: 'opp-3', currentStageId: 'pipe-b-s1' },
        );

        const board = await PipelineService.boardForPipeline('pipe-a');

        expect(board.pipeline.id).toBe('pipe-a');
        const placed = board.columns.flatMap((c) => c.applications.map((a) => a.id));
        expect(placed).toEqual(expect.arrayContaining(['app-1', 'app-2']));
        expect(placed).not.toContain('app-other');
    });

    it('rejects an unknown pipeline with 404', async () => {
        seedOrgPipeline('pipe-a', ORG_A, false);

        expect(await statusOf(PipelineService.boardForPipeline('pipe-missing'))).toBe(404);
    });

    it('returns only the synthetic Not placed column for a pipeline with no stages', async () => {
        db.hiringPipeline.push({
            id: 'pipe-empty',
            organizationId: ORG_A,
            name: 'Empty',
            isDefault: false,
            isTemplate: false,
            createdAt: new Date('2026-01-01T00:00:00.000Z'),
        });
        db.opportunityApplication.push({
            id: 'app-loose',
            userId: 'u1',
            opportunityId: 'opp-1',
            currentStageId: null,
        });

        const board = await PipelineService.boardForPipeline('pipe-empty');

        expect(board.columns).toHaveLength(1);
        expect(board.columns[0].stage).toMatchObject({ id: '', name: 'Not placed' });
        expect(board.columns[0].applications.map((a) => a.id)).toEqual(['app-loose']);
    });
});
