import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SocialOpportunity } from '../infrastructure/services/alerts/social/socialPost.service';

/**
 * Direct-service slice of social/socialPost.service.ts, previously at 0%
 * lines (isolated probe via security-regressions.test.ts: 0/39 lines,
 * 0/45 branches, 0/6 functions).
 *
 * Seam: the public exports observed at their module boundaries — Prisma
 * (via the @fresherflow/database named export), enqueueSocialPost, the
 * admin delivery controls, env and the canonical share origin — with the
 * real caption (@fresherflow/utils buildSocialCaption via caption.service)
 * and share-URL (utils/share) builders. Expected captions/URLs are
 * independent literals derived from those builders' formats.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        socialPost: {
            findUnique: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
            upsert: vi.fn(),
            findUniqueOrThrow: vi.fn(),
            findMany: vi.fn(),
            count: vi.fn(),
            groupBy: vi.fn(),
        },
    };
    const queueMock = { enqueueSocialPost: vi.fn() };
    const controlsMock = { getAdminDeliveryControls: vi.fn() };
    const runtimeMock = { getCanonicalShareOrigin: vi.fn() };
    const loggerMock = {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
    };
    const envMock = {
        SOCIAL_AUTO_POST_ENABLED: 'true' as string | undefined,
    };
    return { prismaMock, queueMock, controlsMock, runtimeMock, loggerMock, envMock };
});

vi.mock('@fresherflow/database', async () => ({
    ...(await import('./helpers/dbEnums')),
    prisma: h.prismaMock,
    redis: {},
}));

vi.mock('@fresherflow/queue', () => ({
    enqueueSocialPost: h.queueMock.enqueueSocialPost,
}));

vi.mock('@fresherflow/utils', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@fresherflow/utils')>();
    return { ...actual, env: h.envMock, logger: h.loggerMock };
});

vi.mock('../utils/runtimeConfig', () => ({
    getCanonicalShareOrigin: h.runtimeMock.getCanonicalShareOrigin,
}));

vi.mock('../infrastructure/services/platform/adminDeliveryControl.service', () => ({
    getAdminDeliveryControls: h.controlsMock.getAdminDeliveryControls,
}));

import {
    enqueueSocialPosts,
    listSocialPosts,
    retrySocialPost,
} from '../infrastructure/services/alerts/social/socialPost.service';

const { prismaMock, queueMock, controlsMock, runtimeMock, loggerMock, envMock } = h;

const OPP: SocialOpportunity = {
    id: 'opp-1',
    title: 'Backend Intern',
    company: 'Acme',
    sector: 'PRIVATE' as never,
    category: 'EMPLOYMENT' as never,
    locations: ['Hyderabad'],
    salaryRange: 'INR 6-8 LPA',
    applicationDeadline: new Date('2026-04-15T00:00:00.000Z'),
    slug: 'backend-intern-at-acme',
};

const ORIGIN = 'https://example.test';
const X_URL = `${ORIGIN}/jobs/backend-intern-at-acme?ref=social&source=opportunity_share&utm_source=x&utm_medium=post&utm_campaign=job_share`;

function setPlatformEnvs(value: string | undefined) {
    for (const key of ['SOCIAL_X_ENABLED', 'SOCIAL_LINKEDIN_ENABLED', 'SOCIAL_FACEBOOK_ENABLED']) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
}

beforeEach(() => {
    vi.clearAllMocks();
    envMock.SOCIAL_AUTO_POST_ENABLED = 'true';
    setPlatformEnvs('true');
    runtimeMock.getCanonicalShareOrigin.mockReturnValue(ORIGIN);
    controlsMock.getAdminDeliveryControls.mockResolvedValue({ socialAutoPostingEnabled: true });
    prismaMock.socialPost.findUnique.mockResolvedValue(null);
    prismaMock.socialPost.create.mockResolvedValue({ id: 'sp-new' });
    prismaMock.socialPost.update.mockResolvedValue({ id: 'sp-existing' });
    prismaMock.socialPost.upsert.mockResolvedValue({ id: 'sp-1', status: 'PENDING' });
    queueMock.enqueueSocialPost.mockResolvedValue(undefined);
});

afterEach(() => {
    setPlatformEnvs(undefined);
});

function upsertCreateFor(platform: string) {
    const call = prismaMock.socialPost.upsert.mock.calls.find((c) => c[0].create.platform === platform);
    return call?.[0];
}

describe('enqueueSocialPosts enabled path', () => {
    it('upserts a PENDING record and enqueues per platform with the canonical caption text', async () => {
        await enqueueSocialPosts(OPP);

        expect(queueMock.enqueueSocialPost).toHaveBeenCalledTimes(3);
        expect(queueMock.enqueueSocialPost).toHaveBeenCalledWith({ socialPostId: 'sp-1' }, 0);

        expect(upsertCreateFor('X').create.payload.text).toBe(
            `Acme is hiring Backend Intern (Hyderabad)\nSalary: INR 6-8 LPA · Apply by 15 Apr 2026\n\nApply:\n${X_URL}`,
        );
        expect(upsertCreateFor('LINKEDIN').create.payload.text).toContain('Know someone looking? Tag them below.');
        expect(upsertCreateFor('FACEBOOK').create.payload.text).not.toContain('Know someone looking?');
        expect(upsertCreateFor('X').create).toMatchObject({
            platform: 'X',
            opportunityId: 'opp-1',
            dedupeKey: 'X:opp-1',
            status: 'PENDING',
            retryCount: 1,
        });
        expect(upsertCreateFor('X').create.payload.configState).toBe('enabled');
    });

    it('passes a custom delayMs through to every enqueue', async () => {
        await enqueueSocialPosts(OPP, 5000);

        expect(queueMock.enqueueSocialPost).toHaveBeenCalledWith({ socialPostId: 'sp-1' }, 5000);
        expect(queueMock.enqueueSocialPost).toHaveBeenCalledTimes(3);
    });

    it('uses the /govt/ prefix for GOVERNMENT sector listings', async () => {
        await enqueueSocialPosts({ ...OPP, sector: 'GOVERNMENT' as never });

        expect(upsertCreateFor('X').create.payload.text).toContain(`${ORIGIN}/govt/backend-intern-at-acme?`);
        expect(upsertCreateFor('X').create.payload.text).not.toContain('/jobs/backend-intern-at-acme');
    });

    it('omits the deadline label when the opportunity has no application deadline', async () => {
        await enqueueSocialPosts({ ...OPP, applicationDeadline: null });

        const xText = upsertCreateFor('X').create.payload.text as string;
        expect(xText).not.toContain('Apply by');
        expect(xText).toContain('Salary: INR 6-8 LPA');
    });

    it('does not enqueue when the upserted record is already PUBLISHED', async () => {
        prismaMock.socialPost.upsert.mockResolvedValue({ id: 'sp-1', status: 'PUBLISHED' });

        await enqueueSocialPosts(OPP);

        expect(queueMock.enqueueSocialPost).not.toHaveBeenCalled();
    });

    it('merges the existing payload object on the enabled update path and increments retryCount', async () => {
        prismaMock.socialPost.findUnique.mockResolvedValue({
            id: 'sp-existing',
            status: 'FAILED',
            payload: { text: 'old text', extra: 'keep-me' },
        });

        await enqueueSocialPosts(OPP);

        const xCall = prismaMock.socialPost.upsert.mock.calls.find((c) => c[0].where.dedupeKey === 'X:opp-1')[0];
        expect(xCall.update.payload).toMatchObject({ extra: 'keep-me', configState: 'enabled' });
        expect(xCall.update.payload.text).toContain('Acme is hiring Backend Intern');
        expect(xCall.update.status).toBe('PENDING');
        expect(xCall.update.retryCount).toEqual({ increment: 1 });
    });
});

describe('enqueueSocialPosts disabled states', () => {
    it('records DISABLED (disabled_by_admin) rows and enqueues nothing when admin controls are off', async () => {
        controlsMock.getAdminDeliveryControls.mockResolvedValue({ socialAutoPostingEnabled: false });

        await enqueueSocialPosts(OPP);

        expect(queueMock.enqueueSocialPost).not.toHaveBeenCalled();
        expect(prismaMock.socialPost.upsert).not.toHaveBeenCalled();
        expect(prismaMock.socialPost.create).toHaveBeenCalledTimes(3);
        const first = prismaMock.socialPost.create.mock.calls[0][0];
        expect(first.data).toMatchObject({
            platform: 'X',
            opportunityId: 'opp-1',
            dedupeKey: 'X:opp-1',
            status: 'DISABLED',
        });
        expect(first.data.payload.configState).toBe('disabled_by_admin');
    });

    it('records DISABLED (disabled_by_env) when the master env switch is not "true"', async () => {
        envMock.SOCIAL_AUTO_POST_ENABLED = undefined;

        await enqueueSocialPosts(OPP);

        expect(prismaMock.socialPost.create.mock.calls[0][0].data.payload.configState).toBe('disabled_by_env');
        expect(queueMock.enqueueSocialPost).not.toHaveBeenCalled();
    });

    it('disables only the platform whose env switch is off', async () => {
        delete process.env.SOCIAL_X_ENABLED;

        await enqueueSocialPosts(OPP);

        expect(prismaMock.socialPost.create).toHaveBeenCalledTimes(1);
        expect(prismaMock.socialPost.create.mock.calls[0][0].data).toMatchObject({ platform: 'X', status: 'DISABLED' });
        expect(queueMock.enqueueSocialPost).toHaveBeenCalledTimes(2);
    });

    it('updates an existing record to DISABLED with merged payload instead of creating', async () => {
        controlsMock.getAdminDeliveryControls.mockResolvedValue({ socialAutoPostingEnabled: false });
        prismaMock.socialPost.findUnique.mockResolvedValue({
            id: 'sp-existing',
            status: 'PENDING',
            payload: { text: 'old text', extra: 'keep-me' },
        });

        await enqueueSocialPosts(OPP);

        expect(prismaMock.socialPost.create).not.toHaveBeenCalled();
        const updateArg = prismaMock.socialPost.update.mock.calls[0][0];
        expect(updateArg.where).toEqual({ id: 'sp-existing' });
        expect(updateArg.data.status).toBe('DISABLED');
        expect(updateArg.data.payload).toMatchObject({ extra: 'keep-me', configState: 'disabled_by_admin' });
        expect(updateArg.data.payload.text).toContain('Acme is hiring Backend Intern');
    });

    it('tolerates a non-object existing payload on the disabled update path', async () => {
        controlsMock.getAdminDeliveryControls.mockResolvedValue({ socialAutoPostingEnabled: false });
        prismaMock.socialPost.findUnique.mockResolvedValue({
            id: 'sp-existing',
            status: 'PENDING',
            payload: 'raw-string-payload',
        });

        await enqueueSocialPosts(OPP);

        const updateArg = prismaMock.socialPost.update.mock.calls[0][0];
        expect(Object.keys(updateArg.data.payload).sort()).toEqual(['configState', 'text']);
    });
});

describe('enqueueSocialPosts platform failure isolation', () => {
    it('Fix: logs a rejected platform enqueue instead of swallowing it silently', async () => {
        queueMock.enqueueSocialPost.mockRejectedValueOnce(new Error('queue down'));

        await expect(enqueueSocialPosts(OPP)).resolves.toBeUndefined();

        expect(queueMock.enqueueSocialPost).toHaveBeenCalledTimes(3);
        expect(loggerMock.error).toHaveBeenCalledWith(
            '[social] Failed to enqueue social post',
            expect.objectContaining({ platform: 'X' }),
        );
        const errorArg = loggerMock.error.mock.calls[0][1] as { error: unknown };
        expect(errorArg.error).toBe('queue down');
    });

    it('Fix: stringifies a non-Error platform failure into the error log', async () => {
        queueMock.enqueueSocialPost.mockRejectedValue('queue-boom');

        await expect(enqueueSocialPosts(OPP)).resolves.toBeUndefined();

        expect(loggerMock.error).toHaveBeenCalledTimes(3);
        expect(loggerMock.error.mock.calls[0][1]).toMatchObject({ error: 'queue-boom' });
    });
});

describe('retrySocialPost', () => {
    it('marks the post PENDING and enqueues it by id', async () => {
        prismaMock.socialPost.findUniqueOrThrow.mockResolvedValue({ id: 'sp-9' });

        await retrySocialPost('sp-9');

        expect(prismaMock.socialPost.findUniqueOrThrow).toHaveBeenCalledWith({
            where: { id: 'sp-9' },
            include: { opportunity: true },
        });
        expect(prismaMock.socialPost.update).toHaveBeenCalledWith({
            where: { id: 'sp-9' },
            data: { status: 'PENDING' },
        });
        expect(queueMock.enqueueSocialPost).toHaveBeenCalledWith({ socialPostId: 'sp-9' });
    });

    it('propagates findUniqueOrThrow when the post does not exist', async () => {
        prismaMock.socialPost.findUniqueOrThrow.mockRejectedValue(new Error('P2025: record not found'));

        await expect(retrySocialPost('missing')).rejects.toThrow('P2025: record not found');
        expect(prismaMock.socialPost.update).not.toHaveBeenCalled();
        expect(queueMock.enqueueSocialPost).not.toHaveBeenCalled();
    });
});

describe('listSocialPosts', () => {
    it('filters by platform/status, pages by 20, and summarizes counts per status', async () => {
        prismaMock.socialPost.findMany.mockResolvedValue([{ id: 'sp-1' }]);
        prismaMock.socialPost.count.mockResolvedValue(21);
        prismaMock.socialPost.groupBy.mockResolvedValue([
            { status: 'PENDING', _count: { _all: 2 } },
            { status: 'PUBLISHED', _count: { _all: 3 } },
            { status: 'FAILED', _count: { _all: 1 } },
            { status: 'DISABLED', _count: { _all: 4 } },
            { status: 'DRY_RUN', _count: { _all: 5 } },
        ]);

        const result = await listSocialPosts({ platform: 'X' as never, status: 'FAILED' as never, page: 2 });

        const where = { platform: 'X', status: 'FAILED' };
        expect(prismaMock.socialPost.findMany).toHaveBeenCalledWith({
            where,
            include: { opportunity: { select: { id: true, title: true, company: true } } },
            orderBy: { createdAt: 'desc' },
            skip: 20,
            take: 20,
        });
        expect(prismaMock.socialPost.count).toHaveBeenCalledWith({ where });
        expect(prismaMock.socialPost.groupBy).toHaveBeenCalledWith({
            where,
            by: ['status'],
            _count: { _all: true },
        });
        expect(result).toEqual({
            posts: [{ id: 'sp-1' }],
            total: 21,
            summary: { pending: 2, published: 3, failed: 1, disabled: 4, dryRun: 5 },
        });
    });

    it('defaults page to 1 with no filters', async () => {
        prismaMock.socialPost.findMany.mockResolvedValue([]);
        prismaMock.socialPost.count.mockResolvedValue(0);
        prismaMock.socialPost.groupBy.mockResolvedValue([]);

        const result = await listSocialPosts({});

        expect(prismaMock.socialPost.findMany.mock.calls[0][0].skip).toBe(0);
        expect(prismaMock.socialPost.findMany.mock.calls[0][0].where).toEqual({});
        expect(result.summary).toEqual({ pending: 0, published: 0, failed: 0, disabled: 0, dryRun: 0 });
    });

    it('Fix: clamps page to at least 1 so skip is never negative', async () => {
        prismaMock.socialPost.findMany.mockResolvedValue([]);
        prismaMock.socialPost.count.mockResolvedValue(0);
        prismaMock.socialPost.groupBy.mockResolvedValue([]);

        await listSocialPosts({ page: 0 });

        expect(prismaMock.socialPost.findMany.mock.calls[0][0].skip).toBe(0);
    });
});