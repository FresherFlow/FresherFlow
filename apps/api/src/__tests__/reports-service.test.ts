import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Reports slice of reports.service.ts
 * (createReport / createCommunityReport).
 *
 * Before this suite the file sat at 31.57% line coverage
 * (12/38 lines, 28.57% statements in the serial coverage run) — the
 * lowest feasible non-route service module: entrypoints, thin route
 * wrappers and Redis/network-coupled files sit lower but have no
 * mockable seam at this layer. There was no direct suite for it.
 *
 * Highest-risk branches: the exactly-one-target guards (400 before any
 * DB call), slug-or-id resolution to the canonical opportunity id,
 * soft-deleted target rejection (deletedAt: null), OPEN-report dedupe
 * per (reporter, target, reason) so re-reporting creates no new row,
 * message normalisation (trimmed, whitespace-only -> null), and the
 * community-post auto-hide at >= 3 open reports (boundary: 2 keeps the
 * post ACTIVE, 3 archives it).
 *
 * Seam: the public exports observed at the mocked Prisma boundary
 * (infrastructure/database/prisma), exactly as in
 * rooms-sharing.test.ts. Expected values are independent literals.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        opportunity: {
            findFirst: vi.fn(),
        },
        opportunityComment: {
            findFirst: vi.fn(),
        },
        report: {
            findFirst: vi.fn(),
            create: vi.fn(),
            count: vi.fn(),
        },
        communityPost: {
            findUnique: vi.fn(),
            update: vi.fn(),
        },
        communityPostComment: {
            findUnique: vi.fn(),
        },
    };
    return { prismaMock };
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

import { ReportReason } from '@fresherflow/database';
import {
    createCommunityReport,
    createReport,
} from '../infrastructure/services/community/reports.service';

const { prismaMock } = h;

const REPORTER_ID = 'reporter-1';
const OPP_ID = 'opp-canonical-1';
const OPP_SLUG = 'backend-engineer-acme-9f2c';
const COMMENT_ID = 'comment-1';
const POST_ID = 'post-1';
const COMMUNITY_COMMENT_ID = 'community-comment-1';
const NEW_REPORT_ID = 'report-new';

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.opportunity.findFirst.mockResolvedValue({ id: OPP_ID });
    prismaMock.opportunityComment.findFirst.mockResolvedValue({ id: COMMENT_ID });
    prismaMock.report.findFirst.mockResolvedValue(null);
    prismaMock.report.create.mockResolvedValue({ id: NEW_REPORT_ID });
    prismaMock.report.count.mockResolvedValue(0);
    prismaMock.communityPost.findUnique.mockResolvedValue({ id: POST_ID });
    prismaMock.communityPost.update.mockResolvedValue({ id: POST_ID, status: 'ARCHIVED' });
    prismaMock.communityPostComment.findUnique.mockResolvedValue({ id: COMMUNITY_COMMENT_ID });
});

describe('createReport target guard', () => {
    it('rejects providing both an opportunity and a comment with 400 before any DB lookup', async () => {
        await expect(
            createReport({
                reporterId: REPORTER_ID,
                opportunityId: OPP_ID,
                commentId: COMMENT_ID,
                reason: ReportReason.SPAM,
            })
        ).rejects.toMatchObject({ message: 'Provide exactly one report target', statusCode: 400 });

        expect(prismaMock.opportunity.findFirst).not.toHaveBeenCalled();
        expect(prismaMock.report.create).not.toHaveBeenCalled();
    });

    it('rejects providing neither target (nulls) with 400 before any DB lookup', async () => {
        await expect(
            createReport({
                reporterId: REPORTER_ID,
                opportunityId: null,
                commentId: null,
                reason: ReportReason.SPAM,
            })
        ).rejects.toMatchObject({ message: 'Provide exactly one report target', statusCode: 400 });

        expect(prismaMock.opportunity.findFirst).not.toHaveBeenCalled();
        expect(prismaMock.opportunityComment.findFirst).not.toHaveBeenCalled();
        expect(prismaMock.report.create).not.toHaveBeenCalled();
    });
});

describe('createReport opportunity target', () => {
    it('resolves a slug to the canonical id, dedupes by it, trims the message and creates OPEN', async () => {
        const result = await createReport({
            reporterId: REPORTER_ID,
            opportunityId: OPP_SLUG,
            reason: ReportReason.SPAM,
            message: '  scam link  ',
        });

        expect(result).toEqual({ id: NEW_REPORT_ID, deduped: false });
        expect(prismaMock.opportunity.findFirst).toHaveBeenCalledWith({
            where: { OR: [{ id: OPP_SLUG }, { slug: OPP_SLUG }], deletedAt: null },
            select: { id: true },
        });
        expect(prismaMock.report.findFirst).toHaveBeenCalledWith({
            where: {
                reporterId: REPORTER_ID,
                status: 'OPEN',
                reason: ReportReason.SPAM,
                opportunityId: OPP_ID,
            },
            select: { id: true },
        });
        expect(prismaMock.report.create).toHaveBeenCalledWith({
            data: {
                reporterId: REPORTER_ID,
                opportunityId: OPP_ID,
                commentId: null,
                reason: ReportReason.SPAM,
                message: 'scam link',
                status: 'OPEN',
            },
            select: { id: true },
        });
    });

    it('stores a null message when none is provided', async () => {
        await createReport({
            reporterId: REPORTER_ID,
            opportunityId: OPP_ID,
            reason: ReportReason.INACCURATE,
        });

        expect(prismaMock.report.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ message: null, opportunityId: OPP_ID, commentId: null }),
            })
        );
    });

    it('404s when no live opportunity matches and creates nothing', async () => {
        prismaMock.opportunity.findFirst.mockResolvedValue(null);

        await expect(
            createReport({
                reporterId: REPORTER_ID,
                opportunityId: 'deleted-or-missing',
                reason: ReportReason.SPAM,
            })
        ).rejects.toMatchObject({ message: 'Opportunity not found', statusCode: 404 });

        expect(prismaMock.report.findFirst).not.toHaveBeenCalled();
        expect(prismaMock.report.create).not.toHaveBeenCalled();
    });

    it('dedupes against an existing OPEN report for the same reporter, target and reason', async () => {
        prismaMock.report.findFirst.mockResolvedValue({ id: 'report-existing' });

        const result = await createReport({
            reporterId: REPORTER_ID,
            opportunityId: OPP_ID,
            reason: ReportReason.EXPIRED,
        });

        expect(result).toEqual({ id: 'report-existing', deduped: true });
        expect(prismaMock.report.create).not.toHaveBeenCalled();
    });
});

describe('createReport comment target', () => {
    it('creates with opportunityId null and maps a whitespace-only message to null', async () => {
        const result = await createReport({
            reporterId: REPORTER_ID,
            commentId: COMMENT_ID,
            reason: ReportReason.OFFENSIVE,
            message: '   ',
        });

        expect(result).toEqual({ id: NEW_REPORT_ID, deduped: false });
        expect(prismaMock.opportunityComment.findFirst).toHaveBeenCalledWith({
            where: { id: COMMENT_ID, deletedAt: null },
            select: { id: true },
        });
        expect(prismaMock.report.create).toHaveBeenCalledWith({
            data: {
                reporterId: REPORTER_ID,
                opportunityId: null,
                commentId: COMMENT_ID,
                reason: ReportReason.OFFENSIVE,
                message: null,
                status: 'OPEN',
            },
            select: { id: true },
        });
    });

    it('404s when no live comment matches and creates nothing', async () => {
        prismaMock.opportunityComment.findFirst.mockResolvedValue(null);

        await expect(
            createReport({
                reporterId: REPORTER_ID,
                commentId: 'deleted-or-missing',
                reason: ReportReason.OFFENSIVE,
            })
        ).rejects.toMatchObject({ message: 'Comment not found', statusCode: 404 });

        expect(prismaMock.report.create).not.toHaveBeenCalled();
    });

    it('dedupes by commentId only (no opportunityId key in the where clause)', async () => {
        prismaMock.report.findFirst.mockResolvedValue({ id: 'report-existing-comment' });

        const result = await createReport({
            reporterId: REPORTER_ID,
            commentId: COMMENT_ID,
            reason: ReportReason.SPAM,
        });

        expect(result).toEqual({ id: 'report-existing-comment', deduped: true });
        expect(prismaMock.report.findFirst).toHaveBeenCalledWith({
            where: {
                reporterId: REPORTER_ID,
                status: 'OPEN',
                reason: ReportReason.SPAM,
                commentId: COMMENT_ID,
            },
            select: { id: true },
        });
        expect(prismaMock.report.create).not.toHaveBeenCalled();
    });
});

describe('createCommunityReport target guard', () => {
    it('rejects providing both a post and a community comment with 400 before any DB lookup', async () => {
        await expect(
            createCommunityReport({
                reporterId: REPORTER_ID,
                postId: POST_ID,
                communityCommentId: COMMUNITY_COMMENT_ID,
                reason: ReportReason.SPAM,
            })
        ).rejects.toMatchObject({ message: 'Provide exactly one report target', statusCode: 400 });

        expect(prismaMock.communityPost.findUnique).not.toHaveBeenCalled();
        expect(prismaMock.report.create).not.toHaveBeenCalled();
    });

    it('rejects providing neither target with 400', async () => {
        await expect(
            createCommunityReport({
                reporterId: REPORTER_ID,
                postId: null,
                communityCommentId: undefined,
                reason: ReportReason.SPAM,
            })
        ).rejects.toMatchObject({ message: 'Provide exactly one report target', statusCode: 400 });

        expect(prismaMock.report.create).not.toHaveBeenCalled();
    });
});

describe('createCommunityReport post target', () => {
    it('404s when the community post does not exist', async () => {
        prismaMock.communityPost.findUnique.mockResolvedValue(null);

        await expect(
            createCommunityReport({
                reporterId: REPORTER_ID,
                postId: 'missing-post',
                reason: ReportReason.SPAM,
            })
        ).rejects.toMatchObject({ message: 'Community post not found', statusCode: 404 });

        expect(prismaMock.report.create).not.toHaveBeenCalled();
    });

    it('dedupes against an existing OPEN report connected to the same post', async () => {
        prismaMock.report.findFirst.mockResolvedValue({ id: 'report-existing-post' });

        const result = await createCommunityReport({
            reporterId: REPORTER_ID,
            postId: POST_ID,
            reason: ReportReason.SPAM,
        });

        expect(result).toEqual({ id: 'report-existing-post', deduped: true });
        expect(prismaMock.report.findFirst).toHaveBeenCalledWith({
            where: {
                reporterId: REPORTER_ID,
                status: 'OPEN',
                reason: ReportReason.SPAM,
                communityPosts: { some: { id: POST_ID } },
            },
            select: { id: true },
        });
        expect(prismaMock.report.create).not.toHaveBeenCalled();
        expect(prismaMock.report.count).not.toHaveBeenCalled();
        expect(prismaMock.communityPost.update).not.toHaveBeenCalled();
    });

    it('creates a connected report and does NOT archive the post at 2 open reports', async () => {
        prismaMock.report.count.mockResolvedValue(2);

        const result = await createCommunityReport({
            reporterId: REPORTER_ID,
            postId: POST_ID,
            reason: ReportReason.OFFENSIVE,
            message: '  abusive  ',
        });

        expect(result).toEqual({ id: NEW_REPORT_ID, deduped: false });
        expect(prismaMock.report.create).toHaveBeenCalledWith({
            data: {
                reporterId: REPORTER_ID,
                reason: ReportReason.OFFENSIVE,
                message: 'abusive',
                status: 'OPEN',
                communityPosts: { connect: { id: POST_ID } },
            },
            select: { id: true },
        });
        expect(prismaMock.report.count).toHaveBeenCalledWith({
            where: { status: 'OPEN', communityPosts: { some: { id: POST_ID } } },
        });
        expect(prismaMock.communityPost.update).not.toHaveBeenCalled();
    });

    it('auto-hides (archives) the post at exactly 3 open reports', async () => {
        prismaMock.report.count.mockResolvedValue(3);

        const result = await createCommunityReport({
            reporterId: REPORTER_ID,
            postId: POST_ID,
            reason: ReportReason.SPAM,
        });

        expect(result).toEqual({ id: NEW_REPORT_ID, deduped: false });
        expect(prismaMock.communityPost.update).toHaveBeenCalledTimes(1);
        expect(prismaMock.communityPost.update).toHaveBeenCalledWith({
            where: { id: POST_ID },
            data: { status: 'ARCHIVED' },
        });
    });
});

describe('createCommunityReport comment target', () => {
    it('404s when the community comment does not exist', async () => {
        prismaMock.communityPostComment.findUnique.mockResolvedValue(null);

        await expect(
            createCommunityReport({
                reporterId: REPORTER_ID,
                communityCommentId: 'missing-comment',
                reason: ReportReason.OFFENSIVE,
            })
        ).rejects.toMatchObject({ message: 'Comment not found', statusCode: 404 });

        expect(prismaMock.report.create).not.toHaveBeenCalled();
    });

    it('dedupes against an existing OPEN report connected to the same community comment', async () => {
        prismaMock.report.findFirst.mockResolvedValue({ id: 'report-existing-cc' });

        const result = await createCommunityReport({
            reporterId: REPORTER_ID,
            communityCommentId: COMMUNITY_COMMENT_ID,
            reason: ReportReason.SPAM,
        });

        expect(result).toEqual({ id: 'report-existing-cc', deduped: true });
        expect(prismaMock.report.findFirst).toHaveBeenCalledWith({
            where: {
                reporterId: REPORTER_ID,
                status: 'OPEN',
                reason: ReportReason.SPAM,
                communityPostComments: { some: { id: COMMUNITY_COMMENT_ID } },
            },
            select: { id: true },
        });
        expect(prismaMock.report.create).not.toHaveBeenCalled();
    });

    it('creates a connected report, maps whitespace message to null, and never auto-hides', async () => {
        const result = await createCommunityReport({
            reporterId: REPORTER_ID,
            communityCommentId: COMMUNITY_COMMENT_ID,
            reason: ReportReason.OTHER,
            message: '   ',
        });

        expect(result).toEqual({ id: NEW_REPORT_ID, deduped: false });
        expect(prismaMock.report.create).toHaveBeenCalledWith({
            data: {
                reporterId: REPORTER_ID,
                reason: ReportReason.OTHER,
                message: null,
                status: 'OPEN',
                communityPostComments: { connect: { id: COMMUNITY_COMMENT_ID } },
            },
            select: { id: true },
        });
        expect(prismaMock.report.count).not.toHaveBeenCalled();
        expect(prismaMock.communityPost.update).not.toHaveBeenCalled();
    });
});
