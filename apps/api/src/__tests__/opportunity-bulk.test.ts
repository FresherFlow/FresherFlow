import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Direct-service slice of opportunityBulk.service.ts
 * (executeBulkAction), complementing the facade-level bulk tests in
 * security-regressions.test.ts (DELETE/PUBLISH only).
 *
 * Before this suite (isolated probe via security-regressions.test.ts):
 *   opportunityBulk.service.ts  lines 72.22% (13/18), branches 55.55% (5/9),
 *   uncovered: ARCHIVE case, EXPIRE case, invalid-action default, and the
 *   no-reason DELETE fallback.
 *
 * Seam: OpportunityBulkService observed at the mocked Prisma boundary.
 * Expected where/data shapes are independent literals from the code.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        opportunity: {
            updateMany: vi.fn(),
            findMany: vi.fn(),
        },
    };
    return { prismaMock };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
    prisma: h.prismaMock,
    OpportunityStatus: { PUBLISHED: 'PUBLISHED', ARCHIVED: 'ARCHIVED', DRAFT: 'DRAFT' },
}));

import { OpportunityBulkService } from '../infrastructure/services/opportunity/opportunityBulk.service';

const { prismaMock } = h;

const NOW = new Date('2026-04-10T02:30:00.000Z');
const TAG_SELECT = {
    id: true,
    slug: true,
    company: true,
    category: true,
    employmentTypes: true,
    recruitmentMethod: true,
    sector: true,
    locations: true,
    requiredSkills: true,
    title: true,
    allowedPassoutYears: true,
};
const TAG_ROWS = [{ id: 'opp-1', slug: 'acme-backend' }];

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.clearAllMocks();
    prismaMock.opportunity.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.opportunity.findMany.mockResolvedValue(TAG_ROWS);
});

afterEach(() => {
    vi.useRealTimers();
});

describe('executeBulkAction ARCHIVE / EXPIRE', () => {
    it('ARCHIVE archives only non-deleted rows and returns tag rows with no alerts needed', async () => {
        const result = await OpportunityBulkService.executeBulkAction(['opp-1', 'opp-2'], 'ARCHIVE');

        expect(prismaMock.opportunity.updateMany).toHaveBeenCalledWith({
            where: { id: { in: ['opp-1', 'opp-2'] }, deletedAt: null },
            data: { status: 'ARCHIVED' },
        });
        expect(prismaMock.opportunity.findMany).toHaveBeenCalledWith({
            where: { id: { in: ['opp-1', 'opp-2'] }, deletedAt: null },
            select: TAG_SELECT,
        });
        expect(result).toEqual({ result: { count: 1 }, idsNeedingAlerts: [], oppsForTags: TAG_ROWS });
    });

    it('EXPIRE stamps expiredAt=now on non-deleted rows without touching status', async () => {
        const result = await OpportunityBulkService.executeBulkAction(['opp-1'], 'EXPIRE');

        expect(prismaMock.opportunity.updateMany).toHaveBeenCalledWith({
            where: { id: { in: ['opp-1'] }, deletedAt: null },
            data: { expiredAt: NOW },
        });
        expect(result.result).toEqual({ count: 1 });
        expect(result.idsNeedingAlerts).toEqual([]);
    });
});

describe('executeBulkAction DELETE reason fallback', () => {
    it('defaults the deletion reason when none is supplied', async () => {
        await OpportunityBulkService.executeBulkAction(['opp-1'], 'DELETE');

        expect(prismaMock.opportunity.updateMany).toHaveBeenCalledWith({
            where: { id: { in: ['opp-1'] }, deletedAt: null },
            data: { status: 'ARCHIVED', deletedAt: NOW, deletionReason: 'Bulk deleted by admin' },
        });
    });

    it('defaults the deletion reason for an empty-string reason', async () => {
        await OpportunityBulkService.executeBulkAction(['opp-1'], 'DELETE', '');

        expect(prismaMock.opportunity.updateMany.mock.calls[0][0].data.deletionReason).toBe(
            'Bulk deleted by admin',
        );
    });
});

describe('executeBulkAction invalid action', () => {
    it('throws for an unknown action before touching any row', async () => {
        await expect(
            OpportunityBulkService.executeBulkAction(['opp-1'], 'BOGUS' as never),
        ).rejects.toThrow('Invalid bulk action');

        expect(prismaMock.opportunity.updateMany).not.toHaveBeenCalled();
        expect(prismaMock.opportunity.findMany).not.toHaveBeenCalled();
    });
});

describe('executeBulkAction PUBLISH live-id filtering', () => {
    it('publishes only not-yet-published live rows and reports them as needing alerts', async () => {
        prismaMock.opportunity.findMany
            .mockResolvedValueOnce([
                { id: 'opp-draft', status: 'DRAFT' },
                { id: 'opp-live', status: 'PUBLISHED' },
            ])
            .mockResolvedValueOnce(TAG_ROWS);

        const result = await OpportunityBulkService.executeBulkAction(['opp-draft', 'opp-live'], 'PUBLISH');

        expect(prismaMock.opportunity.updateMany).toHaveBeenCalledWith({
            where: { id: { in: ['opp-draft'] }, deletedAt: null },
            data: { status: 'PUBLISHED', expiredAt: null },
        });
        expect(result.idsNeedingAlerts).toEqual(['opp-draft']);
        expect(result.result).toEqual({ count: 1 });
    });

    it('short-circuits to count 0 without an update when every row is already published', async () => {
        prismaMock.opportunity.findMany
            .mockResolvedValueOnce([{ id: 'opp-live', status: 'PUBLISHED' }])
            .mockResolvedValueOnce(TAG_ROWS);

        const result = await OpportunityBulkService.executeBulkAction(['opp-live'], 'PUBLISH');

        expect(prismaMock.opportunity.updateMany).not.toHaveBeenCalled();
        expect(result).toEqual({ result: { count: 0 }, idsNeedingAlerts: [], oppsForTags: TAG_ROWS });
    });
});