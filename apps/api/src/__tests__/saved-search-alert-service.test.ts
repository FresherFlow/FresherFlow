import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Direct-service slice of savedSearchAlert.service.ts
 * (notifySavedSearchMatches), complementing savedSearchAlerts.test.ts which
 * exercises the real dispatchAlert.
 *
 * Before this suite (isolated probe running savedSearchAlerts.test.ts with
 * --coverage.include scoped to this file):
 *   savedSearchAlert.service.ts  lines 83.78% (31/37), branches 60% (12/20),
 *   functions 33% (1/3).
 * Uncovered: missing/unpublished opportunity early return, disabled and
 * null preferences, institution overlap pass/fail, CAMPUS_DRIVE kind,
 * dispatch/stamp failure logging, and the empty-run paths.
 *
 * Seam: notifySavedSearchMatches observed at its module boundaries — Prisma,
 * the real saved-search matcher, and dispatchAlert (mocked here so delivered /
 * duplicate / failure outcomes are controlled per test). Expected values are
 * independent literals.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        opportunity: {
            findFirst: vi.fn(),
        },
        savedSearch: {
            findMany: vi.fn(),
            updateMany: vi.fn(),
        },
    };
    const dispatchMock = {
        dispatchAlert: vi.fn(),
        newCorrelationId: vi.fn(),
    };
    const loggerMock = {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
    };
    return { prismaMock, dispatchMock, loggerMock };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
    prisma: h.prismaMock,
}));

vi.mock('@fresherflow/database', async () => ({
    ...(await import('./helpers/dbEnums')),
    prisma: h.prismaMock,
    redis: {},
}));

vi.mock('@fresherflow/utils', () => ({
    logger: h.loggerMock,
}));

vi.mock('../infrastructure/services/alerts/alertDispatch.service', () => ({
    dispatchAlert: h.dispatchMock.dispatchAlert,
    newCorrelationId: h.dispatchMock.newCorrelationId,
}));

import { notifySavedSearchMatches } from '../infrastructure/services/alerts/savedSearchAlert.service';

const { prismaMock, dispatchMock, loggerMock } = h;

const OPP_ID = 'opp-1';

function oppRow(overrides: Record<string, unknown> = {}) {
    return {
        id: OPP_ID,
        company: 'Acme',
        locations: ['Bangalore'],
        tags: ['backend'],
        requiredSkills: ['node'],
        allowedPassoutYears: [2026],
        salaryMin: 400,
        salaryMax: 600,
        expiresAt: new Date('2026-12-31T00:00:00.000Z'),
        category: 'EMPLOYMENT',
        sector: 'PRIVATE',
        employmentTypes: ['FULL_TIME'],
        recruitmentMethod: 'REGULAR',
        workMode: 'ONSITE',
        institutions: [] as Array<{ institutionId: string }>,
        ...overrides,
    };
}

function searchRow(overrides: Record<string, unknown> = {}) {
    return {
        id: 'ss-1',
        userId: 'user-1',
        filters: { company: 'Acme', city: 'Bangalore', batch: 2026 },
        institutions: [] as Array<{ institutionId: string }>,
        user: { alertPreference: { enabled: true } },
        ...overrides,
    };
}

function stampCalls() {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return prismaMock.savedSearch.updateMany.mock.calls.map((c: any[]) => c[0]);
}

beforeEach(() => {
    vi.clearAllMocks();
    dispatchMock.newCorrelationId.mockReturnValue('corr-1');
    dispatchMock.dispatchAlert.mockResolvedValue({
        correlationId: 'corr-1',
        delivered: ['APP'],
        skipped: [],
        failed: [],
    });
    prismaMock.opportunity.findFirst.mockResolvedValue(oppRow());
    prismaMock.savedSearch.findMany.mockResolvedValue([searchRow()]);
    prismaMock.savedSearch.updateMany.mockResolvedValue({ count: 1 });
});

describe('notifySavedSearchMatches early exits', () => {
    it('returns all zeros and loads no searches when the opportunity is missing or unpublished', async () => {
        prismaMock.opportunity.findFirst.mockResolvedValue(null);

        const result = await notifySavedSearchMatches('opp-missing');

        expect(result).toEqual({ checked: 0, matched: 0, delivered: 0, duplicates: 0, skippedDisabled: 0 });
        expect(prismaMock.opportunity.findFirst).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 'opp-missing', deletedAt: null, status: 'PUBLISHED' },
            }),
        );
        expect(prismaMock.savedSearch.findMany).not.toHaveBeenCalled();
        expect(dispatchMock.dispatchAlert).not.toHaveBeenCalled();
        expect(loggerMock.info).toHaveBeenCalledWith(
            '[saved-search] Skipping alerts for missing/unpublished opportunity',
            { opportunityId: 'opp-missing' },
        );
    });

    it('checks zero searches and stamps nothing when no alert-enabled searches exist', async () => {
        prismaMock.savedSearch.findMany.mockResolvedValue([]);

        const result = await notifySavedSearchMatches(OPP_ID);

        expect(result).toEqual({ checked: 0, matched: 0, delivered: 0, duplicates: 0, skippedDisabled: 0 });
        expect(dispatchMock.dispatchAlert).not.toHaveBeenCalled();
        expect(prismaMock.savedSearch.updateMany).not.toHaveBeenCalled();
    });
});

describe('notifySavedSearchMatches preference gates', () => {
    it('skips searches whose user disabled alerts and counts them skippedDisabled', async () => {
        prismaMock.savedSearch.findMany.mockResolvedValue([
            searchRow({ user: { alertPreference: { enabled: false } } }),
        ]);

        const result = await notifySavedSearchMatches(OPP_ID);

        expect(result).toEqual({ checked: 1, matched: 0, delivered: 0, duplicates: 0, skippedDisabled: 1 });
        expect(dispatchMock.dispatchAlert).not.toHaveBeenCalled();
        expect(prismaMock.savedSearch.updateMany).not.toHaveBeenCalled();
    });

    it('proceeds when the user has no alertPreference row (defaults apply)', async () => {
        prismaMock.savedSearch.findMany.mockResolvedValue([searchRow({ user: { alertPreference: null } })]);

        const result = await notifySavedSearchMatches(OPP_ID);

        expect(result).toMatchObject({ checked: 1, matched: 1, delivered: 1, skippedDisabled: 0 });
        expect(dispatchMock.dispatchAlert).toHaveBeenCalledTimes(1);
    });

    it('proceeds when the search user relation is null', async () => {
        prismaMock.savedSearch.findMany.mockResolvedValue([searchRow({ user: null })]);

        const result = await notifySavedSearchMatches(OPP_ID);

        expect(result).toMatchObject({ checked: 1, matched: 1, delivered: 1, skippedDisabled: 0 });
    });
});

describe('notifySavedSearchMatches matching and institution overlap', () => {
    it('does not dispatch for a search whose filters do not match', async () => {
        prismaMock.savedSearch.findMany.mockResolvedValue([
            searchRow({ filters: { company: 'OtherCorp', city: 'Bangalore', batch: 2026 } }),
        ]);

        const result = await notifySavedSearchMatches(OPP_ID);

        expect(result).toEqual({ checked: 1, matched: 0, delivered: 0, duplicates: 0, skippedDisabled: 0 });
        expect(dispatchMock.dispatchAlert).not.toHaveBeenCalled();
        expect(prismaMock.savedSearch.updateMany).not.toHaveBeenCalled();
    });

    it('does not dispatch when search and opportunity institutions do not overlap', async () => {
        prismaMock.opportunity.findFirst.mockResolvedValue(
            oppRow({ institutions: [{ institutionId: 'inst-1' }] }),
        );
        prismaMock.savedSearch.findMany.mockResolvedValue([
            searchRow({ institutions: [{ institutionId: 'inst-2' }] }),
        ]);

        const result = await notifySavedSearchMatches(OPP_ID);

        expect(result).toMatchObject({ checked: 1, matched: 0, delivered: 0 });
        expect(dispatchMock.dispatchAlert).not.toHaveBeenCalled();
        expect(prismaMock.savedSearch.updateMany).not.toHaveBeenCalled();
    });

    it('dispatches CAMPUS_DRIVE kind for an overlapping walk-in opportunity', async () => {
        prismaMock.opportunity.findFirst.mockResolvedValue(
            oppRow({
                recruitmentMethod: 'WALK_IN',
                institutions: [{ institutionId: 'inst-1' }, { institutionId: 'inst-2' }],
            }),
        );
        prismaMock.savedSearch.findMany.mockResolvedValue([
            searchRow({ institutions: [{ institutionId: 'inst-2' }] }),
        ]);

        const result = await notifySavedSearchMatches(OPP_ID);

        expect(result).toMatchObject({ matched: 1, delivered: 1 });
        expect(dispatchMock.dispatchAlert).toHaveBeenCalledWith(
            expect.objectContaining({ kind: 'CAMPUS_DRIVE' }),
        );
    });
});

describe('notifySavedSearchMatches dispatch outcomes and stamps', () => {
    it('dispatches NEW_JOB for a regular match and stamps lastMatchedAt + lastNotifiedAt', async () => {
        const result = await notifySavedSearchMatches(OPP_ID);

        expect(result).toEqual({ checked: 1, matched: 1, delivered: 1, duplicates: 0, skippedDisabled: 0 });
        expect(dispatchMock.dispatchAlert).toHaveBeenCalledWith({
            userId: 'user-1',
            opportunityId: OPP_ID,
            kind: 'NEW_JOB',
            dedupeKeyBase: 'user-1:SAVED_SEARCH:ss-1:opp-1',
            channels: ['APP'],
            metadata: { savedSearchId: 'ss-1', correlationId: 'corr-1' },
            correlationId: 'corr-1',
        });
        const stamps = stampCalls();
        expect(stamps).toHaveLength(2);
        expect(stamps[0]).toEqual({
            where: { id: { in: ['ss-1'] } },
            data: { lastMatchedAt: expect.any(Date) },
        });
        expect(stamps[1]).toEqual({
            where: { id: { in: ['ss-1'] } },
            data: { lastNotifiedAt: expect.any(Date) },
        });
    });

    it('counts a deduped dispatch as duplicate and stamps matched only, not notified', async () => {
        // Fix: lastNotifiedAt must only stamp searches actually delivered this
        // run; a deduped (already-notified) dispatch is matched, not notified.
        dispatchMock.dispatchAlert.mockResolvedValue({
            correlationId: 'corr-1',
            delivered: [],
            skipped: ['APP'],
            failed: [],
        });

        const result = await notifySavedSearchMatches(OPP_ID);

        expect(result).toEqual({ checked: 1, matched: 1, delivered: 0, duplicates: 1, skippedDisabled: 0 });
        const stamps = stampCalls();
        expect(stamps).toHaveLength(1);
        expect(stamps[0].data).toEqual({ lastMatchedAt: expect.any(Date) });
    });
});

describe('notifySavedSearchMatches failure isolation', () => {
    it('Fix: a search with null filters does not kill the run for later searches', async () => {
        prismaMock.savedSearch.findMany.mockResolvedValue([
            searchRow({ id: 'ss-bad', filters: null }),
            searchRow({ id: 'ss-good' }),
        ]);

        const result = await notifySavedSearchMatches(OPP_ID);

        expect(result).toEqual({ checked: 2, matched: 1, delivered: 1, duplicates: 0, skippedDisabled: 0 });
        expect(dispatchMock.dispatchAlert).toHaveBeenCalledTimes(1);
        expect(dispatchMock.dispatchAlert).toHaveBeenCalledWith(
            expect.objectContaining({ dedupeKeyBase: 'user-1:SAVED_SEARCH:ss-good:opp-1' }),
        );
        expect(loggerMock.warn).toHaveBeenCalledWith(
            '[saved-search] Failed to evaluate search filters',
            expect.objectContaining({ searchId: 'ss-bad' }),
        );
    });

    it('Fix: a search whose filters throw a non-Error is isolated the same way', async () => {
        const evilFilters = Object.defineProperty({}, 'company', {
            get() {
                // Intentional non-Error throw: exercises the String(error) branch.
                throw 'boom-string';
            },
        });
        prismaMock.savedSearch.findMany.mockResolvedValue([
            searchRow({ id: 'ss-evil', filters: evilFilters }),
            searchRow({ id: 'ss-good' }),
        ]);

        const result = await notifySavedSearchMatches(OPP_ID);

        expect(result).toMatchObject({ checked: 2, matched: 1, delivered: 1 });
        expect(loggerMock.warn).toHaveBeenCalledWith('[saved-search] Failed to evaluate search filters', {
            searchId: 'ss-evil',
            error: 'boom-string',
        });
    });

    it('logs and continues when dispatch throws an Error; stamps matched only', async () => {
        dispatchMock.dispatchAlert.mockRejectedValue(new Error('dispatch down'));

        const result = await notifySavedSearchMatches(OPP_ID);

        expect(result).toEqual({ checked: 1, matched: 1, delivered: 0, duplicates: 0, skippedDisabled: 0 });
        expect(loggerMock.warn).toHaveBeenCalledWith('[saved-search] Dispatch failed for search', {
            searchId: 'ss-1',
            error: 'dispatch down',
        });
        // Fix: a failed dispatch did not notify, so only lastMatchedAt stamps.
        const stamps = stampCalls();
        expect(stamps).toHaveLength(1);
        expect(stamps[0].data).toEqual({ lastMatchedAt: expect.any(Date) });
    });

    it('stringifies a non-Error dispatch failure into the warn log', async () => {
        dispatchMock.dispatchAlert.mockRejectedValue('dispatch-boom');

        const result = await notifySavedSearchMatches(OPP_ID);

        expect(result).toMatchObject({ matched: 1, delivered: 0, duplicates: 0 });
        expect(loggerMock.warn).toHaveBeenCalledWith('[saved-search] Dispatch failed for search', {
            searchId: 'ss-1',
            error: 'dispatch-boom',
        });
    });

    it('still returns the result when stamping matched searches throws an Error', async () => {
        prismaMock.savedSearch.updateMany.mockRejectedValue(new Error('stamp down'));

        const result = await notifySavedSearchMatches(OPP_ID);

        expect(result).toEqual({ checked: 1, matched: 1, delivered: 1, duplicates: 0, skippedDisabled: 0 });
        expect(loggerMock.warn).toHaveBeenCalledWith('[saved-search] Failed to stamp matched searches', {
            error: 'stamp down',
        });
    });

    it('stringifies a non-Error stamp failure into the warn log', async () => {
        prismaMock.savedSearch.updateMany.mockRejectedValue('stamp-boom');

        const result = await notifySavedSearchMatches(OPP_ID);

        expect(result).toMatchObject({ delivered: 1 });
        expect(loggerMock.warn).toHaveBeenCalledWith('[saved-search] Failed to stamp matched searches', {
            error: 'stamp-boom',
        });
    });
});