import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Branch-coverage suite for publish.ts (publishOpportunity).
 *
 * Seam: the public export observed at the Prisma boundary and the
 * handleOpportunityPublished dispatch — following the vi.hoisted pattern
 * from opportunity-moderation.test.ts. Only Prisma and the publish
 * side-effect dispatcher are mocked; trust-score maths is the real
 * @fresherflow/utils implementation (VALID_SHARE = +0.1, thresholds
 * VERIFIED >= 1.0 / CONTRIBUTOR >= 5.0 / MODERATOR >= 20.0, score clamped
 * at -10, level < -5.0 is BANNED).
 */

// Fix: publish now claims the row inside one prisma.$transaction with a
// conditional updateMany, and the contributor reward runs on the tx client
// (same shape as listing-write.test.ts). The tx client shares the user
// mocks with the outer prisma mock so reward assertions stay one place;
// tx.opportunity.findUnique is separate because the post-claim re-read
// inside the tx must return the PUBLISHED row, not the DRAFT pre-read.
const h = vi.hoisted(() => {
    const tx = {
        opportunity: {
            updateMany: vi.fn(),
            findUnique: vi.fn(),
        },
        user: {
            findUnique: vi.fn(),
            update: vi.fn(),
        },
    };
    const transaction = vi.fn(async (fn: (client: typeof tx) => unknown) => fn(tx));
    return {
        tx,
        transaction,
        prisma: {
            opportunity: {
                findUnique: vi.fn(),
                update: vi.fn(),
                updateMany: tx.opportunity.updateMany,
            },
            user: tx.user,
            $transaction: transaction,
        },
        handleOpportunityPublished: vi.fn(async () => undefined),
    };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prisma,
}));

vi.mock('../infrastructure/services/opportunity/publish.service', () => ({
    handleOpportunityPublished: h.handleOpportunityPublished,
}));

import { publishOpportunity } from '../application/opportunity/publish';
import { logger } from '@fresherflow/utils';

const { prisma, handleOpportunityPublished } = h;

const OPP_ID = 'opp-1';
const ADMIN_ID = 'admin-1';
const CONTRIBUTOR_ID = 'contributor-1';
const FIXED_NOW = new Date('2026-01-15T10:00:00.000Z');

function draftOpportunity(overrides: Record<string, unknown> = {}) {
    return {
        id: OPP_ID,
        status: 'DRAFT',
        deletedAt: null,
        title: 'Software Engineer',
        company: 'Acme Corp',
        applyLink: 'https://acme.example/apply',
        sourceLink: null,
        driveDetails: null,
        postedByUserId: null,
        expiredAt: new Date('2025-12-01T00:00:00.000Z'),
        expiresAt: new Date('2026-01-01T00:00:00.000Z'),
        ...overrides,
    };
}

// findUnique (pre-read), the conditional claim and the in-tx re-read must
// agree on postedByUserId: publishOpportunity reads the contributor from
// the claimed row, not the draft it pre-read.
function mockPublishRows(postedByUserId: unknown) {
    prisma.opportunity.findUnique.mockResolvedValue(draftOpportunity({ postedByUserId }));
    let claimData: Record<string, unknown> = {};
    h.tx.opportunity.updateMany.mockImplementation(async (args: { data: Record<string, unknown> }) => {
        claimData = args.data;
        return { count: 1 };
    });
    h.tx.opportunity.findUnique.mockImplementation(async () => ({
        ...draftOpportunity({ postedByUserId }),
        governmentJobDetails: null,
        ...claimData,
    }));
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);

    prisma.opportunity.findUnique.mockResolvedValue(draftOpportunity());
    mockPublishRows(null);
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.update.mockResolvedValue({ id: CONTRIBUTOR_ID });
    handleOpportunityPublished.mockResolvedValue(undefined);
});

afterEach(() => {
    vi.useRealTimers();
});

describe('publishOpportunity', () => {
    it('publishes a draft: stamps PUBLISHED with fresh dates, clears expiry, revives the row and dispatches side-effects once', async () => {
        const result = await publishOpportunity(OPP_ID, ADMIN_ID);

        expect(prisma.opportunity.findUnique).toHaveBeenCalledTimes(1);
        expect(prisma.opportunity.findUnique.mock.calls[0][0]).toEqual({
            where: { id: OPP_ID },
            include: { driveDetails: true },
        });

        // Fix: the publish write is a conditional claim (DRAFT + not deleted)
        // inside one $transaction, so a concurrent winner makes count 0 and
        // this caller surfaces the not-DRAFT error instead of double-publishing.
        expect(h.transaction).toHaveBeenCalledTimes(1);
        expect(h.tx.opportunity.updateMany).toHaveBeenCalledTimes(1);
        expect(h.tx.opportunity.updateMany.mock.calls[0][0]).toEqual({
            where: { id: OPP_ID, status: 'DRAFT', deletedAt: null },
            data: {
                status: 'PUBLISHED',
                postedAt: FIXED_NOW,
                publishedAt: FIXED_NOW,
                expiredAt: null,
                expiresAt: null,
                lastVerified: FIXED_NOW,
            },
        });
        expect(prisma.opportunity.update).not.toHaveBeenCalled();
        expect(h.tx.opportunity.findUnique).toHaveBeenCalledTimes(1);
        expect(h.tx.opportunity.findUnique.mock.calls[0][0]).toEqual({
            where: { id: OPP_ID },
            include: {
                driveDetails: true,
                governmentJobDetails: true,
            },
        });

        // No contributor on this row: no trust lookup at all.
        expect(prisma.user.findUnique).not.toHaveBeenCalled();
        expect(prisma.user.update).not.toHaveBeenCalled();

        expect(handleOpportunityPublished).toHaveBeenCalledTimes(1);
        expect(handleOpportunityPublished.mock.calls[0][0]).toEqual(
            expect.objectContaining({ id: OPP_ID, status: 'PUBLISHED' }),
        );
        expect(handleOpportunityPublished.mock.calls[0][1]).toEqual({ isNew: true });

        expect(result).toEqual(expect.objectContaining({
            id: OPP_ID,
            status: 'PUBLISHED',
            publishedAt: FIXED_NOW,
            expiredAt: null,
            expiresAt: null,
        }));
    });

    it('throws Opportunity not found and writes nothing when the row is missing', async () => {
        prisma.opportunity.findUnique.mockResolvedValue(null);

        await expect(publishOpportunity(OPP_ID, ADMIN_ID)).rejects.toThrow('Opportunity not found');

        expect(h.tx.opportunity.updateMany).not.toHaveBeenCalled();
        expect(h.transaction).not.toHaveBeenCalled();
        expect(prisma.user.findUnique).not.toHaveBeenCalled();
        expect(handleOpportunityPublished).not.toHaveBeenCalled();
    });

    it('refuses to publish a soft-deleted draft and writes nothing', async () => {
        prisma.opportunity.findUnique.mockResolvedValue(
            draftOpportunity({ deletedAt: new Date('2026-01-10T00:00:00.000Z') }),
        );

        await expect(publishOpportunity(OPP_ID, ADMIN_ID)).rejects.toThrow(
            'Cannot publish a deleted opportunity — restore it first',
        );

        expect(h.tx.opportunity.updateMany).not.toHaveBeenCalled();
        expect(h.transaction).not.toHaveBeenCalled();
        expect(handleOpportunityPublished).not.toHaveBeenCalled();
    });

    it('reports the deleted error before the status error for a deleted non-draft row', async () => {
        prisma.opportunity.findUnique.mockResolvedValue(
            draftOpportunity({
                status: 'PUBLISHED',
                deletedAt: new Date('2026-01-10T00:00:00.000Z'),
            }),
        );

        await expect(publishOpportunity(OPP_ID, ADMIN_ID)).rejects.toThrow(
            'Cannot publish a deleted opportunity — restore it first',
        );

        expect(h.tx.opportunity.updateMany).not.toHaveBeenCalled();
        expect(h.transaction).not.toHaveBeenCalled();
    });

    it.each(['PUBLISHED', 'ARCHIVED'])(
        'refuses to publish a %s row (only DRAFT can publish) and writes nothing',
        async (status) => {
            prisma.opportunity.findUnique.mockResolvedValue(draftOpportunity({ status }));

            await expect(publishOpportunity(OPP_ID, ADMIN_ID)).rejects.toThrow(
                'Can only publish draft opportunities',
            );

            expect(h.tx.opportunity.updateMany).not.toHaveBeenCalled();
        expect(h.transaction).not.toHaveBeenCalled();
            expect(handleOpportunityPublished).not.toHaveBeenCalled();
        },
    );

    it.each([
        [{ title: '   ' }],
        [{ title: '' }],
        [{ title: null }],
        [{ company: '' }],
        [{ company: '  ' }],
        [{ company: null }],
        [{ title: null, company: null }],
    ])('refuses to publish without a usable title and company (%j)', async (overrides) => {
        prisma.opportunity.findUnique.mockResolvedValue(draftOpportunity(overrides));

        await expect(publishOpportunity(OPP_ID, ADMIN_ID)).rejects.toThrow(
            'Cannot publish without title and company',
        );

        expect(h.tx.opportunity.updateMany).not.toHaveBeenCalled();
        expect(h.transaction).not.toHaveBeenCalled();
        expect(handleOpportunityPublished).not.toHaveBeenCalled();
    });

    it('reports the missing title/company before the missing link/venue error', async () => {
        prisma.opportunity.findUnique.mockResolvedValue(
            draftOpportunity({ title: '', applyLink: null, sourceLink: null, driveDetails: null }),
        );

        await expect(publishOpportunity(OPP_ID, ADMIN_ID)).rejects.toThrow(
            'Cannot publish without title and company',
        );

        expect(h.tx.opportunity.updateMany).not.toHaveBeenCalled();
        expect(h.transaction).not.toHaveBeenCalled();
    });

    it.each([
        [{ applyLink: null, sourceLink: null, driveDetails: null }],
        [{ applyLink: '', sourceLink: '', driveDetails: null }],
        [{ applyLink: null, sourceLink: null, driveDetails: undefined }],
    ])('refuses to publish with no apply link, source link or drive venue (%j)', async (overrides) => {
        prisma.opportunity.findUnique.mockResolvedValue(draftOpportunity(overrides));

        await expect(publishOpportunity(OPP_ID, ADMIN_ID)).rejects.toThrow(
            'Cannot publish without an applyLink, sourceLink, or drive venue',
        );

        expect(h.tx.opportunity.updateMany).not.toHaveBeenCalled();
        expect(h.transaction).not.toHaveBeenCalled();
        expect(handleOpportunityPublished).not.toHaveBeenCalled();
    });

    it('publishes a venue-only walk-in drive that has driveDetails but no links', async () => {
        prisma.opportunity.findUnique.mockResolvedValue(
            draftOpportunity({
                applyLink: null,
                sourceLink: null,
                driveDetails: { id: 'drive-1' },
            }),
        );

        const result = await publishOpportunity(OPP_ID, ADMIN_ID);

        expect(h.tx.opportunity.updateMany).toHaveBeenCalledTimes(1);
        expect(handleOpportunityPublished).toHaveBeenCalledTimes(1);
        expect(result).toEqual(expect.objectContaining({ id: OPP_ID, status: 'PUBLISHED' }));
    });

    it('publishes with only a sourceLink and no applyLink or driveDetails', async () => {
        prisma.opportunity.findUnique.mockResolvedValue(
            draftOpportunity({
                applyLink: null,
                sourceLink: 'https://acme.example/careers',
                driveDetails: null,
            }),
        );

        const result = await publishOpportunity(OPP_ID, ADMIN_ID);

        expect(h.tx.opportunity.updateMany).toHaveBeenCalledTimes(1);
        expect(handleOpportunityPublished).toHaveBeenCalledTimes(1);
        expect(result).toEqual(expect.objectContaining({ id: OPP_ID, status: 'PUBLISHED' }));
    });

    it('publishes a draft regardless of which admin acts on it (by-draft ownership is not checked)', async () => {
        mockPublishRows('other-user-9');
        prisma.user.findUnique.mockResolvedValue({ id: 'other-user-9', trustScore: 0 });

        const result = await publishOpportunity(OPP_ID, '');

        expect(h.tx.opportunity.updateMany).toHaveBeenCalledTimes(1);
        expect(result).toEqual(expect.objectContaining({ id: OPP_ID, status: 'PUBLISHED' }));
    });

    // VALID_SHARE is +0.1 (reputation.ts); thresholds: VERIFIED >= 1.0,
    // CONTRIBUTOR >= 5.0, MODERATOR >= 20.0. Each case starts just below a
    // threshold so the +0.1 reward is what crosses it.
    it.each([
        [0.95, 1.05, 'VERIFIED'],
        [4.95, 5.05, 'CONTRIBUTOR'],
        [19.95, 20.05, 'MODERATOR'],
        [2, 2.1, 'VERIFIED'],
    ])(
        'rewards a real contributor: trustScore %s + 0.1 lands at %s (%s)',
        async (trustScore, expectedScore, expectedLevel) => {
            mockPublishRows(CONTRIBUTOR_ID);
            prisma.user.findUnique.mockResolvedValue({ id: CONTRIBUTOR_ID, trustScore });

            await publishOpportunity(OPP_ID, ADMIN_ID);

            expect(prisma.user.findUnique).toHaveBeenCalledTimes(1);
            expect(prisma.user.findUnique.mock.calls[0][0]).toEqual({ where: { id: CONTRIBUTOR_ID } });
            expect(prisma.user.update).toHaveBeenCalledTimes(1);
            const userArg = prisma.user.update.mock.calls[0][0];
            expect(userArg.where).toEqual({ id: CONTRIBUTOR_ID });
            expect(userArg.data.trustScore).toBeCloseTo(expectedScore as number, 10);
            expect(userArg.data.trustLevel).toBe(expectedLevel);
        },
    );

    it('clamps a deeply negative contributor score at -10 (BANNED) instead of going lower', async () => {
        mockPublishRows(CONTRIBUTOR_ID);
        prisma.user.findUnique.mockResolvedValue({ id: CONTRIBUTOR_ID, trustScore: -20 });

        await publishOpportunity(OPP_ID, ADMIN_ID);

        const userArg = prisma.user.update.mock.calls[0][0];
        expect(userArg.data.trustScore).toBe(-10);
        expect(userArg.data.trustLevel).toBe('BANNED');
        expect(handleOpportunityPublished).toHaveBeenCalledTimes(1);
    });

    it('treats an undefined contributor trustScore as 0 + 0.1, never NaN', async () => {
        mockPublishRows(CONTRIBUTOR_ID);
        prisma.user.findUnique.mockResolvedValue({ id: CONTRIBUTOR_ID, trustScore: undefined });

        await publishOpportunity(OPP_ID, ADMIN_ID);

        const userArg = prisma.user.update.mock.calls[0][0];
        expect(userArg.data.trustScore).toBeCloseTo(0.1, 10);
        expect(Number.isNaN(userArg.data.trustScore)).toBe(false);
        expect(userArg.data.trustLevel).toBe('NEW');
    });

    it('treats a null contributor trustScore as 0 + 0.1 (explicit ?? 0), landing at 0.1 NEW', async () => {
        mockPublishRows(CONTRIBUTOR_ID);
        prisma.user.findUnique.mockResolvedValue({ id: CONTRIBUTOR_ID, trustScore: null });

        await publishOpportunity(OPP_ID, ADMIN_ID);

        const userArg = prisma.user.update.mock.calls[0][0];
        expect(userArg.data.trustScore).toBeCloseTo(0.1, 10);
        expect(userArg.data.trustLevel).toBe('NEW');
    });

    it.each(['SYSTEM_DEFAULT', 'SYSTEM_ADMIN', null, ''])(
        'does not look up or reward a contributor for postedByUserId %j',
        async (postedByUserId) => {
            mockPublishRows(postedByUserId);

            const result = await publishOpportunity(OPP_ID, ADMIN_ID);

            expect(prisma.user.findUnique).not.toHaveBeenCalled();
            expect(prisma.user.update).not.toHaveBeenCalled();
            expect(handleOpportunityPublished).toHaveBeenCalledTimes(1);
            expect(result).toEqual(expect.objectContaining({ status: 'PUBLISHED' }));
        },
    );

    it('still publishes and dispatches when the contributor row no longer exists', async () => {
        mockPublishRows(CONTRIBUTOR_ID);
        prisma.user.findUnique.mockResolvedValue(null);

        const result = await publishOpportunity(OPP_ID, ADMIN_ID);

        expect(prisma.user.update).not.toHaveBeenCalled();
        expect(handleOpportunityPublished).toHaveBeenCalledTimes(1);
        expect(result).toEqual(expect.objectContaining({ status: 'PUBLISHED' }));
    });

    it('orders the writes: claim the row and reward the contributor inside the transaction, then dispatch after it commits', async () => {
        mockPublishRows(CONTRIBUTOR_ID);
        prisma.user.findUnique.mockResolvedValue({ id: CONTRIBUTOR_ID, trustScore: 0 });

        await publishOpportunity(OPP_ID, ADMIN_ID);

        const order = [
            h.transaction.mock.invocationCallOrder[0],
            h.tx.opportunity.updateMany.mock.invocationCallOrder[0],
            prisma.user.findUnique.mock.invocationCallOrder[0],
            prisma.user.update.mock.invocationCallOrder[0],
            handleOpportunityPublished.mock.invocationCallOrder[0],
        ];
        expect(order).toEqual([...order].sort((a, b) => a - b));
    });

    // Fix: the claim is conditional, so the check-then-act race is closed at
    // the DB. The pre-read still sees DRAFT, but a concurrent publisher won
    // the claim (count 0): surface the same not-DRAFT error as a plain
    // re-publish, with no re-read, no reward and no dispatch.
    it('loses the claim race: conditional updateMany count 0 surfaces the not-DRAFT error and writes/dispatches nothing else', async () => {
        mockPublishRows(CONTRIBUTOR_ID);
        h.tx.opportunity.updateMany.mockResolvedValue({ count: 0 });

        await expect(publishOpportunity(OPP_ID, ADMIN_ID)).rejects.toThrow(
            'Can only publish draft opportunities',
        );

        expect(h.tx.opportunity.findUnique).not.toHaveBeenCalled();
        expect(prisma.user.findUnique).not.toHaveBeenCalled();
        expect(prisma.user.update).not.toHaveBeenCalled();
        expect(handleOpportunityPublished).not.toHaveBeenCalled();
    });

    it('propagates a failure reading the opportunity and writes nothing', async () => {
        prisma.opportunity.findUnique.mockRejectedValue(new Error('db down'));

        await expect(publishOpportunity(OPP_ID, ADMIN_ID)).rejects.toThrow('db down');

        expect(h.tx.opportunity.updateMany).not.toHaveBeenCalled();
        expect(h.transaction).not.toHaveBeenCalled();
        expect(handleOpportunityPublished).not.toHaveBeenCalled();
    });

    it('propagates a failure publishing the row and never looks up the contributor or dispatches', async () => {
        mockPublishRows(CONTRIBUTOR_ID);
        h.tx.opportunity.updateMany.mockRejectedValue(new Error('db down'));

        await expect(publishOpportunity(OPP_ID, ADMIN_ID)).rejects.toThrow('db down');

        expect(prisma.user.findUnique).not.toHaveBeenCalled();
        expect(prisma.user.update).not.toHaveBeenCalled();
        expect(handleOpportunityPublished).not.toHaveBeenCalled();
    });

    it('propagates a contributor lookup failure and does not dispatch side-effects', async () => {
        mockPublishRows(CONTRIBUTOR_ID);
        prisma.user.findUnique.mockRejectedValue(new Error('user read failed'));

        await expect(publishOpportunity(OPP_ID, ADMIN_ID)).rejects.toThrow('user read failed');

        expect(prisma.user.update).not.toHaveBeenCalled();
        expect(handleOpportunityPublished).not.toHaveBeenCalled();
    });

    it('propagates a contributor reward failure and does not dispatch side-effects', async () => {
        mockPublishRows(CONTRIBUTOR_ID);
        prisma.user.findUnique.mockResolvedValue({ id: CONTRIBUTOR_ID, trustScore: 0 });
        prisma.user.update.mockRejectedValue(new Error('user write failed'));

        await expect(publishOpportunity(OPP_ID, ADMIN_ID)).rejects.toThrow('user write failed');

        // Fix: reward runs inside the publish transaction, so in a real DB
        // this failure rolls the claim (and any partial reward) back — the
        // row stays DRAFT and a retry can publish cleanly. The mock tx
        // cannot roll back, so we pin the observable contract: tx ran,
        // dispatch did not.
        expect(h.transaction).toHaveBeenCalledTimes(1);
        expect(handleOpportunityPublished).not.toHaveBeenCalled();
    });

    // Fix (option b): dispatch runs after the publish+reward transaction
    // commits, so the DB is consistent (row PUBLISHED, reward applied once)
    // even when dispatch fails. The failure is logged and still propagated
    // to the caller (lifecycle route forwards it via next(error)).
    // handleOpportunityPublished is NOT safely re-runnable — social upsert
    // resets a PUBLISHED post to PENDING and re-enqueues it, the Telegram
    // admin notify has no dedupe, and the public broadcast only dedupes
    // after SENT — so a retry of the now-PUBLISHED row must NOT re-dispatch;
    // recovering a missed dispatch is a manual operation (documented in
    // publish.ts). Alert/feed/cache effects inside dispatch are mostly
    // fire-and-forget with their own .catch logging, so a throw here is rare.
    it('propagates and logs a side-effect dispatch failure after the publish+reward transaction has committed', async () => {
        mockPublishRows(CONTRIBUTOR_ID);
        prisma.user.findUnique.mockResolvedValue({ id: CONTRIBUTOR_ID, trustScore: 0 });
        handleOpportunityPublished.mockRejectedValue(new Error('dispatch failed'));
        const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => undefined);

        await expect(publishOpportunity(OPP_ID, ADMIN_ID)).rejects.toThrow('dispatch failed');

        expect(h.transaction).toHaveBeenCalledTimes(1);
        expect(h.tx.opportunity.updateMany).toHaveBeenCalledTimes(1);
        expect(prisma.user.update).toHaveBeenCalledTimes(1);
        expect(errorSpy).toHaveBeenCalledTimes(1);
        expect(errorSpy.mock.calls[0][0]).toContain('[publish]');
        errorSpy.mockRestore();
    });
});
