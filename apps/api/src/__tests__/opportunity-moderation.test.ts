import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Branch-coverage suite for moderation.ts (rejectOpportunity / approveSubmission).
 *
 * Seam: the public exports observed at the in-transaction Prisma boundary —
 * the exact payload handed to tx.* and how many AdminAudit rows it writes —
 * following the vi.hoisted pattern from listing-write.test.ts. Trust-score
 * maths is the real @fresherflow/utils implementation; only Prisma is mocked,
 * with $transaction handing the callback the same tx double each time.
 */

const h = vi.hoisted(() => ({
    tx: {
        opportunity: {
            findUnique: vi.fn(),
            update: vi.fn(),
        },
        jobSubmission: {
            updateMany: vi.fn(),
            findMany: vi.fn(),
            update: vi.fn(),
        },
        user: {
            findUnique: vi.fn(),
            update: vi.fn(),
            findFirst: vi.fn(),
        },
        notification: {
            findMany: vi.fn(),
            createMany: vi.fn(),
        },
        adminAudit: {
            create: vi.fn(),
        },
    },
}));

vi.mock('../infrastructure/database/prisma', () => ({
    default: {
        $transaction: async (fn: (t: typeof h.tx) => unknown) => fn(h.tx),
    },
}));

vi.mock('@fresherflow/database', async () => {
    const enums = await import('./helpers/dbEnums');
    return { ...enums };
});

import { rejectOpportunity, approveSubmission } from '../application/opportunity/moderation';

const { tx } = h;

const OPP_ID = 'opportunity-1';
const ADMIN_UUID = '11111111-2222-4333-8444-555555555555';
const CONTRIBUTOR_ID = 'contributor-1';
const BOT_ID = 'community-bot-1';

function expectDateInWindow(value: unknown, before: number, after: number) {
    expect(value).toBeInstanceOf(Date);
    const time = (value as Date).getTime();
    expect(time).toBeGreaterThanOrEqual(before);
    expect(time).toBeLessThanOrEqual(after);
}

beforeEach(() => {
    vi.clearAllMocks();
    tx.opportunity.findUnique.mockResolvedValue({
        id: OPP_ID,
        postedByUserId: CONTRIBUTOR_ID,
        status: 'DRAFT',
    });
    tx.opportunity.update.mockImplementation(async (args: { data: Record<string, unknown> }) => ({
        id: OPP_ID,
        slug: 'job-slug',
        category: 'job',
        ...args.data,
    }));
    tx.jobSubmission.updateMany.mockResolvedValue({ count: 1 });
    tx.jobSubmission.update.mockResolvedValue({ id: 'submission-1' });
    tx.user.findUnique.mockResolvedValue({ id: CONTRIBUTOR_ID, trustScore: 2 });
    tx.user.update.mockResolvedValue({ id: CONTRIBUTOR_ID });
    tx.adminAudit.create.mockResolvedValue({ id: 'audit-1' });
    // Fix: reject path now reads the contributor's REJECTED submission rows so
    // rejectionReason can be merged into their existing extractedData instead
    // of replacing it. Approve path (no submittedById filter) keeps [] default.
    tx.jobSubmission.findMany.mockImplementation(async (args: unknown) => {
        const where = (args as { where?: { submittedById?: unknown } } | undefined)?.where;
        if (where?.submittedById === CONTRIBUTOR_ID) {
            return [{
                id: 'submission-1',
                extractedData: {
                    submittedVia: 'community_web',
                    submittedById: CONTRIBUTOR_ID,
                    guest: false,
                    eligibility: 'B.Tech 2026',
                    guestContact: 'guest@example.com',
                    guestName: 'Guest User',
                },
            }];
        }
        return [];
    });
    tx.user.findFirst.mockResolvedValue(null);
    tx.notification.findMany.mockResolvedValue([]);
    tx.notification.createMany.mockResolvedValue({ count: 1 });
});

describe('rejectOpportunity', () => {
    it('archives opportunity, rejects linked submissions, penalises contributor and writes one REJECT audit for a UUID actor', async () => {
        const before = Date.now();
        const result = await rejectOpportunity(OPP_ID, ADMIN_UUID, 'Duplicate of existing listing');
        const after = Date.now();

        // Opportunity: ARCHIVED + deletedAt stamp, no expiredAt side effect.
        expect(tx.opportunity.update).toHaveBeenCalledTimes(1);
        const updateArg = tx.opportunity.update.mock.calls[0][0];
        expect(updateArg.where).toEqual({ id: OPP_ID });
        expect(updateArg.data.status).toBe('ARCHIVED');
        expect(updateArg.data.deletionReason).toBe('Duplicate of existing listing');
        expectDateInWindow(updateArg.data.deletedAt, before, after);
        expect(updateArg.data).not.toHaveProperty('expiredAt');

        // Linked submissions move to REJECTED, then the contributor's rows
        // carry the rejection reason in extractedData.
        // Fix: write-back is now a per-row merge (findMany + update), not a
        // bulk updateMany that replaced the whole extractedData object.
        expect(tx.jobSubmission.updateMany).toHaveBeenCalledTimes(1);
        expect(tx.jobSubmission.updateMany.mock.calls[0][0]).toEqual({
            where: { opportunityId: OPP_ID, status: { notIn: ['REJECTED', 'MERGED'] } },
            data: { status: 'REJECTED' },
        });
        expect(tx.jobSubmission.findMany).toHaveBeenCalledWith({
            where: { opportunityId: OPP_ID, submittedById: CONTRIBUTOR_ID, status: 'REJECTED' },
            select: { id: true, extractedData: true },
        });
        expect(tx.jobSubmission.update).toHaveBeenCalledTimes(1);
        expect(tx.jobSubmission.update.mock.calls[0][0]).toEqual({
            where: { id: 'submission-1' },
            data: {
                extractedData: {
                    submittedVia: 'community_web',
                    submittedById: CONTRIBUTOR_ID,
                    guest: false,
                    eligibility: 'B.Tech 2026',
                    guestContact: 'guest@example.com',
                    guestName: 'Guest User',
                    rejectionReason: 'Duplicate of existing listing',
                },
            },
        });

        // DUPLICATE_SHARE is -0.1 (reputation.ts): 2 -> 1.9, still VERIFIED (>= 1.0).
        expect(tx.user.update).toHaveBeenCalledTimes(1);
        const userArg = tx.user.update.mock.calls[0][0];
        expect(userArg.where).toEqual({ id: CONTRIBUTOR_ID });
        expect(userArg.data.trustScore).toBeCloseTo(1.9, 10);
        expect(userArg.data.trustLevel).toBe('VERIFIED');

        // Exactly one in-transaction audit row.
        expect(tx.adminAudit.create).toHaveBeenCalledTimes(1);
        expect(tx.adminAudit.create.mock.calls[0][0]).toEqual({
            data: {
                userId: ADMIN_UUID,
                action: 'REJECT',
                targetId: OPP_ID,
                reason: 'Duplicate of existing listing',
            },
        });

        expect(result).toEqual(expect.objectContaining({ id: OPP_ID, status: 'ARCHIVED' }));
    });

    // Fix: rejection must preserve submission-creation fields in extractedData.
    it('preserves submittedVia/submittedById/guest/eligibility/guest-contact fields while adding rejectionReason', async () => {
        tx.jobSubmission.findMany.mockResolvedValue([{
            id: 'submission-1',
            extractedData: {
                submittedVia: 'community_guest',
                submittedById: null,
                guest: true,
                eligibility: 'Any graduate 2025-2026',
                guestContact: 'asha@example.com',
                guestName: 'Asha',
                withDetails: true,
            },
        }]);

        await rejectOpportunity(OPP_ID, ADMIN_UUID, 'Incomplete details');

        expect(tx.jobSubmission.update).toHaveBeenCalledTimes(1);
        expect(tx.jobSubmission.update.mock.calls[0][0]).toEqual({
            where: { id: 'submission-1' },
            data: {
                extractedData: {
                    submittedVia: 'community_guest',
                    submittedById: null,
                    guest: true,
                    eligibility: 'Any graduate 2025-2026',
                    guestContact: 'asha@example.com',
                    guestName: 'Asha',
                    withDetails: true,
                    rejectionReason: 'Incomplete details',
                },
            },
        });
    });

    // Fix: null extractedData falls back to { rejectionReason } only (prior behaviour for that case).
    it('falls back to { rejectionReason } only when extractedData is null', async () => {
        tx.jobSubmission.findMany.mockResolvedValue([{ id: 'submission-1', extractedData: null }]);

        await rejectOpportunity(OPP_ID, ADMIN_UUID, 'Duplicate');

        expect(tx.jobSubmission.update.mock.calls[0][0].data).toEqual({
            extractedData: { rejectionReason: 'Duplicate' },
        });
    });

    // Fix: non-object extractedData cannot be merged into; fall back to { rejectionReason } only.
    it.each(['plain-string', ['array-value'], 42])(
        'falls back to { rejectionReason } only when extractedData is non-object (%j)',
        async (extractedData) => {
            tx.jobSubmission.findMany.mockResolvedValue([{ id: 'submission-1', extractedData }]);

            await rejectOpportunity(OPP_ID, ADMIN_UUID, 'Duplicate');

            expect(tx.jobSubmission.update.mock.calls[0][0].data).toEqual({
                extractedData: { rejectionReason: 'Duplicate' },
            });
        },
    );

    // Fix: each row keeps its own extractedData when a contributor has several submissions.
    it('merges rejectionReason into each submission row preserving its own fields', async () => {
        tx.jobSubmission.findMany.mockResolvedValue([
            { id: 'submission-1', extractedData: { submittedVia: 'community_web', guest: false, eligibility: 'B.Tech' } },
            { id: 'submission-2', extractedData: { submittedVia: 'community_guest', guest: true, guestContact: 'x@y.z' } },
        ]);

        await rejectOpportunity(OPP_ID, ADMIN_UUID, 'Duplicate');

        expect(tx.jobSubmission.update).toHaveBeenCalledTimes(2);
        expect(tx.jobSubmission.update.mock.calls[0][0]).toEqual({
            where: { id: 'submission-1' },
            data: { extractedData: { submittedVia: 'community_web', guest: false, eligibility: 'B.Tech', rejectionReason: 'Duplicate' } },
        });
        expect(tx.jobSubmission.update.mock.calls[1][0]).toEqual({
            where: { id: 'submission-2' },
            data: { extractedData: { submittedVia: 'community_guest', guest: true, guestContact: 'x@y.z', rejectionReason: 'Duplicate' } },
        });
    });

    it('throws Opportunity not found and writes nothing when the opportunity is missing', async () => {
        tx.opportunity.findUnique.mockResolvedValue(null);

        await expect(rejectOpportunity(OPP_ID, ADMIN_UUID, 'anything')).rejects.toThrow('Opportunity not found');

        expect(tx.opportunity.update).not.toHaveBeenCalled();
        expect(tx.jobSubmission.updateMany).not.toHaveBeenCalled();
        expect(tx.user.update).not.toHaveBeenCalled();
        expect(tx.adminAudit.create).not.toHaveBeenCalled();
    });
    it('writes no audit row when skipServiceAudit is true, even for a UUID actor (admin lifecycle path)', async () => {
        const result = await rejectOpportunity(OPP_ID, ADMIN_UUID, 'Duplicate', false, { skipServiceAudit: true });

        expect(tx.adminAudit.create).not.toHaveBeenCalled();
        expect(tx.opportunity.update).toHaveBeenCalledTimes(1);
        expect(result).toEqual(expect.objectContaining({ status: 'ARCHIVED' }));
    });

    it('writes the audit row when skipServiceAudit is explicitly false', async () => {
        await rejectOpportunity(OPP_ID, ADMIN_UUID, 'Duplicate', false, { skipServiceAudit: false });

        expect(tx.adminAudit.create).toHaveBeenCalledTimes(1);
    });

    it.each(['', 'SYSTEM_ADMIN', 'system', 'not-a-uuid'])(
        'writes no audit row for a non-UUID actor (%j)',
        async (actorId) => {
            await rejectOpportunity(OPP_ID, actorId, 'Duplicate');

            expect(tx.adminAudit.create).not.toHaveBeenCalled();
            expect(tx.opportunity.update).toHaveBeenCalledTimes(1);
        },
    );

    it('writes the audit row for an uppercase UUID actor', async () => {
        const upper = ADMIN_UUID.toUpperCase();
        await rejectOpportunity(OPP_ID, upper, 'Duplicate');

        expect(tx.adminAudit.create).toHaveBeenCalledTimes(1);
        expect(tx.adminAudit.create.mock.calls[0][0].data.userId).toBe(upper);
    });

    it('spam rejection with no reason uses spam defaults, SPAM audit action and the heavier INVALID_SHARE penalty', async () => {
        tx.user.findUnique.mockResolvedValue({ id: CONTRIBUTOR_ID, trustScore: 5 });

        await rejectOpportunity(OPP_ID, ADMIN_UUID, '', true);

        const updateArg = tx.opportunity.update.mock.calls[0][0];
        expect(updateArg.data.deletionReason).toBe('Flagged as spam');
        // Fix: rejectionReason merges into existing extractedData (spam path shares rejectOpportunity).
        expect(tx.jobSubmission.update.mock.calls[0][0].data).toEqual({
            extractedData: {
                submittedVia: 'community_web',
                submittedById: CONTRIBUTOR_ID,
                guest: false,
                eligibility: 'B.Tech 2026',
                guestContact: 'guest@example.com',
                guestName: 'Guest User',
                rejectionReason: 'Flagged as spam',
            },
        });

        // INVALID_SHARE is -0.5: 5 -> 4.5, dropping below the CONTRIBUTOR
        // threshold (5.0) to VERIFIED.
        const userArg = tx.user.update.mock.calls[0][0];
        expect(userArg.data.trustScore).toBeCloseTo(4.5, 10);
        expect(userArg.data.trustLevel).toBe('VERIFIED');

        // Audit defaults differ from deletionReason defaults: reason falls
        // back to the bare 'SPAM' token, not 'Flagged as spam'.
        expect(tx.adminAudit.create.mock.calls[0][0]).toEqual({
            data: { userId: ADMIN_UUID, action: 'SPAM', targetId: OPP_ID, reason: 'SPAM' },
        });
    });

    it('non-spam rejection with no reason defaults deletionReason to Rejected by moderator and audit reason to REJECTED', async () => {
        await rejectOpportunity(OPP_ID, ADMIN_UUID, '');

        expect(tx.opportunity.update.mock.calls[0][0].data.deletionReason).toBe('Rejected by moderator');
        // Fix: rejectionReason merges into existing extractedData instead of replacing it.
        expect(tx.jobSubmission.update.mock.calls[0][0].data).toEqual({
            extractedData: {
                submittedVia: 'community_web',
                submittedById: CONTRIBUTOR_ID,
                guest: false,
                eligibility: 'B.Tech 2026',
                guestContact: 'guest@example.com',
                guestName: 'Guest User',
                rejectionReason: 'Rejected by moderator',
            },
        });
        expect(tx.adminAudit.create.mock.calls[0][0].data).toEqual({
            userId: ADMIN_UUID,
            action: 'REJECT',
            targetId: OPP_ID,
            reason: 'REJECTED',
        });
    });

    it('spam rejection with an explicit reason uses it everywhere and keeps the SPAM audit action', async () => {
        await rejectOpportunity(OPP_ID, ADMIN_UUID, 'Phishing link', true);

        expect(tx.opportunity.update.mock.calls[0][0].data.deletionReason).toBe('Phishing link');
        // Fix: rejectionReason merges into existing extractedData instead of replacing it.
        expect(tx.jobSubmission.update.mock.calls[0][0].data).toEqual({
            extractedData: {
                submittedVia: 'community_web',
                submittedById: CONTRIBUTOR_ID,
                guest: false,
                eligibility: 'B.Tech 2026',
                guestContact: 'guest@example.com',
                guestName: 'Guest User',
                rejectionReason: 'Phishing link',
            },
        });
        expect(tx.adminAudit.create.mock.calls[0][0].data).toEqual({
            userId: ADMIN_UUID,
            action: 'SPAM',
            targetId: OPP_ID,
            reason: 'Phishing link',
        });
    });

    it('anonymous opportunity (no postedByUserId) skips the reason write-back and reputation penalty but still audits', async () => {
        tx.opportunity.findUnique.mockResolvedValue({ id: OPP_ID, postedByUserId: null, status: 'DRAFT' });

        await rejectOpportunity(OPP_ID, ADMIN_UUID, 'Duplicate');

        // Only the status flip runs; the extractedData write-back is gated on
        // a real contributor.
        expect(tx.jobSubmission.updateMany).toHaveBeenCalledTimes(1);
        expect(tx.user.findUnique).not.toHaveBeenCalled();
        expect(tx.user.update).not.toHaveBeenCalled();
        expect(tx.adminAudit.create).toHaveBeenCalledTimes(1);
    });

    it('missing contributor row skips the reputation update but still writes the reason and audit', async () => {
        tx.user.findUnique.mockResolvedValue(null);

        await rejectOpportunity(OPP_ID, ADMIN_UUID, 'Duplicate');

        // Fix: only the status-flip updateMany runs; the reason write-back is a per-row update.
        expect(tx.jobSubmission.updateMany).toHaveBeenCalledTimes(1);
        expect(tx.jobSubmission.update).toHaveBeenCalledTimes(1);
        expect(tx.user.update).not.toHaveBeenCalled();
        expect(tx.adminAudit.create).toHaveBeenCalledTimes(1);
    });

    it('treats a null trustScore as 0 for the penalty calculation', async () => {
        tx.user.findUnique.mockResolvedValue({ id: CONTRIBUTOR_ID, trustScore: null });

        await rejectOpportunity(OPP_ID, ADMIN_UUID, 'Duplicate');

        const userArg = tx.user.update.mock.calls[0][0];
        expect(userArg.data.trustScore).toBeCloseTo(-0.1, 10);
        expect(userArg.data.trustLevel).toBe('NEW');
    });

    it('propagates a Prisma failure from the opportunity update and performs no later writes', async () => {
        tx.opportunity.update.mockRejectedValue(new Error('db down'));

        await expect(rejectOpportunity(OPP_ID, ADMIN_UUID, 'Duplicate')).rejects.toThrow('db down');

        expect(tx.jobSubmission.updateMany).not.toHaveBeenCalled();
        expect(tx.user.update).not.toHaveBeenCalled();
        expect(tx.adminAudit.create).not.toHaveBeenCalled();
    });

    it('propagates a Prisma failure from the reputation update and writes no audit row', async () => {
        tx.user.update.mockRejectedValue(new Error('user write failed'));

        await expect(rejectOpportunity(OPP_ID, ADMIN_UUID, 'Duplicate')).rejects.toThrow('user write failed');

        expect(tx.adminAudit.create).not.toHaveBeenCalled();
    });

    it('propagates a Prisma failure from the audit create', async () => {
        tx.adminAudit.create.mockRejectedValue(new Error('audit failed'));

        await expect(rejectOpportunity(OPP_ID, ADMIN_UUID, 'Duplicate')).rejects.toThrow('audit failed');
    });
});

describe('approveSubmission', () => {
    it('publishes the opportunity, flips submissions to PUBLISHED, notifies nobody without submitters and writes one APPROVE audit for a UUID actor', async () => {
        const before = Date.now();
        const result = await approveSubmission(OPP_ID, ADMIN_UUID);
        const after = Date.now();

        expect(tx.opportunity.update).toHaveBeenCalledTimes(1);
        const updateArg = tx.opportunity.update.mock.calls[0][0];
        expect(updateArg.where).toEqual({ id: OPP_ID });
        expect(updateArg.data.status).toBe('PUBLISHED');
        expectDateInWindow(updateArg.data.publishedAt, before, after);
        expect(updateArg.data.deletedAt).toBeNull();
        expect(updateArg.data.deletionReason).toBeNull();
        expect(updateArg.data).not.toHaveProperty('expiredAt');

        expect(tx.jobSubmission.updateMany).toHaveBeenCalledTimes(1);
        expect(tx.jobSubmission.updateMany.mock.calls[0][0]).toEqual({
            where: { opportunityId: OPP_ID, status: { in: ['PENDING_REVIEW', 'REJECTED'] } },
            data: { status: 'PUBLISHED' },
        });

        // No submissions -> no bot lookup, no notifications.
        expect(tx.user.findFirst).not.toHaveBeenCalled();
        expect(tx.notification.findMany).not.toHaveBeenCalled();
        expect(tx.notification.createMany).not.toHaveBeenCalled();

        expect(tx.adminAudit.create).toHaveBeenCalledTimes(1);
        expect(tx.adminAudit.create.mock.calls[0][0]).toEqual({
            data: {
                userId: ADMIN_UUID,
                action: 'APPROVE',
                targetId: OPP_ID,
                reason: 'Community submission approved',
            },
        });

        expect(result).toEqual(expect.objectContaining({ id: OPP_ID, status: 'PUBLISHED' }));
    });
    it('throws Opportunity not found and writes nothing when the opportunity is missing', async () => {
        tx.opportunity.findUnique.mockResolvedValue(null);

        await expect(approveSubmission(OPP_ID, ADMIN_UUID)).rejects.toThrow('Opportunity not found');

        expect(tx.opportunity.update).not.toHaveBeenCalled();
        expect(tx.jobSubmission.updateMany).not.toHaveBeenCalled();
        expect(tx.notification.createMany).not.toHaveBeenCalled();
        expect(tx.adminAudit.create).not.toHaveBeenCalled();
    });

    it.each(['', 'SYSTEM_ADMIN', 'system'])(
        'writes no audit row for a non-UUID actor (%j) but still publishes',
        async (actorId) => {
            await approveSubmission(OPP_ID, actorId);

            expect(tx.opportunity.update).toHaveBeenCalledTimes(1);
            expect(tx.adminAudit.create).not.toHaveBeenCalled();
        },
    );

    it('writes the audit row for an uppercase UUID actor', async () => {
        const upper = ADMIN_UUID.toUpperCase();
        await approveSubmission(OPP_ID, upper);

        expect(tx.adminAudit.create).toHaveBeenCalledTimes(1);
        expect(tx.adminAudit.create.mock.calls[0][0].data.userId).toBe(upper);
    });

    it('notifies each distinct real submitter once, deduplicating repeats and dropping null submitters', async () => {
        tx.jobSubmission.findMany.mockResolvedValue([
            { submittedById: 'user-a' },
            { submittedById: 'user-a' },
            { submittedById: null },
            { submittedById: 'user-b' },
        ]);
        tx.notification.findMany.mockResolvedValue([]);

        await approveSubmission(OPP_ID, ADMIN_UUID);

        expect(tx.user.findFirst).toHaveBeenCalledTimes(1);
        expect(tx.user.findFirst.mock.calls[0][0]).toEqual({
            where: { OR: [{ email: 'community@fresherflow.app' }, { username: 'fresherflow_community' }] },
            select: { id: true },
        });
        expect(tx.notification.findMany.mock.calls[0][0]).toEqual({
            where: {
                opportunityId: OPP_ID,
                userId: { in: ['user-a', 'user-b'] },
                readAt: null,
                payload: { path: ['submissionPublished'], equals: true },
            },
            select: { userId: true },
        });
        expect(tx.notification.createMany).toHaveBeenCalledTimes(1);
        expect(tx.notification.createMany.mock.calls[0][0]).toEqual({
            data: [
                { userId: 'user-a', type: 'JOB_UPDATED', opportunityId: OPP_ID, payload: { submissionPublished: true } },
                { userId: 'user-b', type: 'JOB_UPDATED', opportunityId: OPP_ID, payload: { submissionPublished: true } },
            ],
        });
        // Notifications ride inside the transaction, ahead of the audit row.
        expect(tx.notification.createMany.mock.invocationCallOrder[0])
            .toBeLessThan(tx.adminAudit.create.mock.invocationCallOrder[0]);
    });

    it('skips the bot lookup and notifications when every submission has a null submitter', async () => {
        tx.jobSubmission.findMany.mockResolvedValue([{ submittedById: null }]);

        await approveSubmission(OPP_ID, ADMIN_UUID);

        expect(tx.user.findFirst).not.toHaveBeenCalled();
        expect(tx.notification.createMany).not.toHaveBeenCalled();
        expect(tx.adminAudit.create).toHaveBeenCalledTimes(1);
    });

    it('never notifies the shared community bot account when it is the only submitter', async () => {
        tx.jobSubmission.findMany.mockResolvedValue([{ submittedById: BOT_ID }]);
        tx.user.findFirst.mockResolvedValue({ id: BOT_ID });

        await approveSubmission(OPP_ID, ADMIN_UUID);

        expect(tx.notification.findMany).not.toHaveBeenCalled();
        expect(tx.notification.createMany).not.toHaveBeenCalled();
        expect(tx.adminAudit.create).toHaveBeenCalledTimes(1);
    });

    it('excludes the community bot from the notified set when real users also submitted', async () => {
        tx.jobSubmission.findMany.mockResolvedValue([
            { submittedById: BOT_ID },
            { submittedById: 'user-a' },
        ]);
        tx.user.findFirst.mockResolvedValue({ id: BOT_ID });
        tx.notification.findMany.mockResolvedValue([]);

        await approveSubmission(OPP_ID, ADMIN_UUID);

        expect(tx.notification.findMany.mock.calls[0][0].where.userId).toEqual({ in: ['user-a'] });
        expect(tx.notification.createMany.mock.calls[0][0].data).toEqual([
            { userId: 'user-a', type: 'JOB_UPDATED', opportunityId: OPP_ID, payload: { submissionPublished: true } },
        ]);
    });

    it('creates no notifications when every real submitter already has an unread submissionPublished one', async () => {
        tx.jobSubmission.findMany.mockResolvedValue([
            { submittedById: 'user-a' },
            { submittedById: 'user-b' },
        ]);
        tx.notification.findMany.mockResolvedValue([{ userId: 'user-a' }, { userId: 'user-b' }]);

        await approveSubmission(OPP_ID, ADMIN_UUID);

        expect(tx.notification.createMany).not.toHaveBeenCalled();
        expect(tx.adminAudit.create).toHaveBeenCalledTimes(1);
    });

    it('notifies only the submitters who do not already have an unread submissionPublished notification', async () => {
        tx.jobSubmission.findMany.mockResolvedValue([
            { submittedById: 'user-a' },
            { submittedById: 'user-b' },
        ]);
        tx.notification.findMany.mockResolvedValue([{ userId: 'user-a' }]);

        await approveSubmission(OPP_ID, ADMIN_UUID);

        expect(tx.notification.createMany).toHaveBeenCalledTimes(1);
        expect(tx.notification.createMany.mock.calls[0][0].data).toEqual([
            { userId: 'user-b', type: 'JOB_UPDATED', opportunityId: OPP_ID, payload: { submissionPublished: true } },
        ]);
    });

    it('propagates a Prisma failure from the opportunity update and performs no later writes', async () => {
        tx.opportunity.update.mockRejectedValue(new Error('db down'));

        await expect(approveSubmission(OPP_ID, ADMIN_UUID)).rejects.toThrow('db down');

        expect(tx.jobSubmission.updateMany).not.toHaveBeenCalled();
        expect(tx.jobSubmission.findMany).not.toHaveBeenCalled();
        expect(tx.notification.createMany).not.toHaveBeenCalled();
        expect(tx.adminAudit.create).not.toHaveBeenCalled();
    });

    it('propagates a Prisma failure from notification creation and writes no audit row', async () => {
        tx.jobSubmission.findMany.mockResolvedValue([{ submittedById: 'user-a' }]);
        tx.notification.createMany.mockRejectedValue(new Error('notification failed'));

        await expect(approveSubmission(OPP_ID, ADMIN_UUID)).rejects.toThrow('notification failed');

        expect(tx.adminAudit.create).not.toHaveBeenCalled();
    });

    it('propagates a Prisma failure from the audit create', async () => {
        tx.adminAudit.create.mockRejectedValue(new Error('audit failed'));

        await expect(approveSubmission(OPP_ID, ADMIN_UUID)).rejects.toThrow('audit failed');
    });
});
