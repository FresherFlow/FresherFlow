import express, { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorHandler } from '../middleware/errorHandler';

/**
 * Public profile slice of profilePublic.service.ts
 * (getPublicProfileByUsername / pushProfileToR2 / publishProfile).
 *
 * Before this suite the file sat at 38.88% lines (7/18), 62.5% branches
 * in the serial coverage run — the lowest feasible critical module not
 * already covered (the only lower non-route files are a one-call push
 * upsert, network-coupled Firebase/email/queue services and facades).
 * The uncovered branches are the highest-risk ones: the anonymous
 * allowlist this file exists to enforce (normalisation, missing user /
 * profile 404s, exact exposed keys), the fire-and-forget R2 push
 * (no-user / no-username early returns, the uploaded JSON payload, and
 * errors swallowed instead of failing the caller), and publishProfile's
 * push-then-stamp ordering.
 *
 * Seam: the public exports observed at the mocked Prisma boundary
 * (infrastructure/database/prisma, as in profile-core.test.ts), the
 * mocked StorageService boundary (platform/storage.service) and the
 * mocked logger.warn from @fresherflow/utils (importOriginal spread,
 * as in opportunity-search.test.ts). PRIVATE/UNLISTED visibility
 * behaviour of getPublicProfileByUsername itself is pinned in
 * security-regressions.test.ts; here the PRIVATE case is only exercised
 * through the push path. Expected values are independent literals from
 * the documented allowlist in the source comment.
 *
 * Fix: when the public read 404s inside pushProfileToR2 (PRIVATE profile
 * or missing profile row), the previously pushed profiles/{username}.json
 * snapshot is stale on the public CDN, so the push must delete it instead
 * of only swallowing the 404. Delete failures are swallowed and logged
 * like upload failures, and publishProfile still stamps afterwards.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        user: {
            findFirst: vi.fn(),
            findUnique: vi.fn(),
        },
        profile: {
            update: vi.fn(),
        },
    };
    const uploadToR2 = vi.fn();
    const deleteFromR2 = vi.fn();
    const loggerWarn = vi.fn();
    return { prismaMock, uploadToR2, deleteFromR2, loggerWarn };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
    prisma: h.prismaMock,
}));

vi.mock('../infrastructure/services/platform/storage.service', () => ({
    StorageService: {
        uploadToR2: h.uploadToR2,
        deleteFromR2: h.deleteFromR2,
    },
}));

vi.mock('@fresherflow/utils', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@fresherflow/utils')>();
    return { ...actual, logger: { ...actual.logger, warn: h.loggerWarn } };
});

// Fix: admin force-hide tests below mount the real admin router with
// auth/audit/rate-limit pass-throughs; the snapshot seam stays the
// mocked StorageService above.
vi.mock('../middleware/auth', () => ({
    requireAdmin: (_req: Request, _res: Response, next: NextFunction) => next(),
    requirePermission: () => (_req: Request, _res: Response, next: NextFunction) => next(),
}));

vi.mock('../middleware/adminRateLimit', () => ({
    adminRateLimit: (_req: Request, _res: Response, next: NextFunction) => next(),
}));

vi.mock('../middleware/adminAudit', () => ({
    withAdminAudit: () => (_req: Request, _res: Response, next: NextFunction) => next(),
}));

import {
    deleteStaleProfileSnapshot,
    getPublicProfileByUsername,
    publishProfile,
    pushProfileToR2,
} from '../infrastructure/services/platform/profilePublic.service';

const { prismaMock } = h;

const USER_ID = 'user-1';
const USERNAME = 'testuser';
const CREATED_AT = new Date('2024-01-01T00:00:00.000Z');
const PUBLISHED_AT = new Date('2026-06-15T12:00:00.000Z');

const PROJECTS = [
    { id: 'proj-1', userId: USER_ID, title: 'FresherFlow', order: 1 },
    { id: 'proj-2', userId: USER_ID, title: 'Portfolio site', order: 2 },
];

// A full Prisma-shaped row: every allowlisted column with a distinct
// literal, plus sensitive columns and extra keys that must not leak.
const PROFILE_ROW: Record<string, unknown> = {
    id: 'profile-1',
    userId: USER_ID,
    educationLevel: 'DEGREE',
    tenthYear: 2020,
    twelfthYear: 2022,
    gradCourse: 'B.Tech',
    gradSpecialization: 'CSE',
    gradYear: 2026,
    collegeId: 'college-9',
    collegeName: 'Some College',
    collegeState: 'Maharashtra',
    institutionId: 'inst-3',
    pgCourse: null,
    pgSpecialization: null,
    pgYear: null,
    interestedIn: ['EMPLOYMENT'],
    preferredCities: ['Pune'],
    workModes: ['REMOTE'],
    availability: 'IMMEDIATE',
    skills: ['TypeScript', 'React'],
    homeState: 'Maharashtra',
    expectedCtc: 12,
    willingToRelocate: true,
    headline: 'TypeScript developer',
    about: 'About this developer',
    githubUrl: 'https://github.com/testuser',
    linkedinUrl: 'https://linkedin.com/in/testuser',
    portfolioUrl: null,
    avatarUrl: 'https://example.com/avatar.png',
    githubPinnedRepos: [{ name: 'fresherflow' }],
    openToRecruiters: true,
    profilePublic: true,
    visibility: 'PUBLIC',
    completionPercentage: 80,
    profilePublishedAt: null,
    // Sensitive / non-allowlisted: must never reach an anonymous caller.
    dob: new Date('2000-01-01T00:00:00.000Z'),
    gender: 'FEMALE',
    category: 'OBC',
    isPwBD: true,
    isExServicemen: false,
    resumeUrl: 'https://example.com/secret-resume.pdf',
    internalNote: 'must not leak',
};

const PROFILE_KEYS = [
    'id',
    'userId',
    'educationLevel',
    'tenthYear',
    'twelfthYear',
    'gradCourse',
    'gradSpecialization',
    'gradYear',
    'collegeId',
    'collegeName',
    'collegeState',
    'institutionId',
    'pgCourse',
    'pgSpecialization',
    'pgYear',
    'interestedIn',
    'preferredCities',
    'workModes',
    'availability',
    'skills',
    'homeState',
    'expectedCtc',
    'willingToRelocate',
    'headline',
    'about',
    'githubUrl',
    'linkedinUrl',
    'portfolioUrl',
    'avatarUrl',
    'githubPinnedRepos',
    'openToRecruiters',
    'profilePublic',
    'visibility',
    'completionPercentage',
    'profilePublishedAt',
    'projects',
];

function publicUserRow(profileOverrides: Record<string, unknown> = {}) {
    return {
        id: USER_ID,
        fullName: 'Test User',
        username: USERNAME,
        // The user row carries more than the public payload may expose.
        email: 'secret@example.com',
        createdAt: CREATED_AT,
        profile: { ...PROFILE_ROW, ...profileOverrides },
        projects: PROJECTS,
    };
}

beforeEach(() => {
    vi.clearAllMocks();

    prismaMock.user.findFirst.mockResolvedValue(publicUserRow());
    prismaMock.user.findUnique.mockResolvedValue({ username: USERNAME });
    prismaMock.profile.update.mockResolvedValue({ id: 'profile-1' });
    h.uploadToR2.mockResolvedValue(undefined);
    h.deleteFromR2.mockResolvedValue(undefined);
});

afterEach(() => {
    vi.useRealTimers();
});

describe('getPublicProfileByUsername', () => {
    it('normalises "@Name", case and surrounding whitespace before querying case-insensitively', async () => {
        await getPublicProfileByUsername('  @TestUser  ');

        expect(prismaMock.user.findFirst).toHaveBeenCalledTimes(1);
        expect(prismaMock.user.findFirst).toHaveBeenCalledWith({
            where: { username: { equals: 'testuser', mode: 'insensitive' } },
            include: {
                profile: true,
                projects: { orderBy: { order: 'asc' } },
            },
        });
    });

    it('returns exactly the allowlisted user and profile fields, dropping email and PII columns', async () => {
        const result = await getPublicProfileByUsername(USERNAME);

        expect(result.user).toEqual({
            id: USER_ID,
            fullName: 'Test User',
            username: USERNAME,
            createdAt: CREATED_AT,
        });

        const profile = result.profile as Record<string, unknown>;
        expect(Object.keys(profile).sort()).toEqual([...PROFILE_KEYS].sort());
        expect(profile.headline).toBe('TypeScript developer');
        expect(profile.gradYear).toBe(2026);
        expect(profile.skills).toEqual(['TypeScript', 'React']);
        expect(profile.profilePublishedAt).toBeNull();
        expect(profile.projects).toEqual(PROJECTS);
        expect(result.projects).toEqual(PROJECTS);
    });

    it('404s when no user holds the name', async () => {
        prismaMock.user.findFirst.mockResolvedValue(null);

        await expect(getPublicProfileByUsername('ghost')).rejects.toMatchObject({
            message: 'Candidate not found',
            statusCode: 404,
        });
    });

    it('404s identically when the user exists but has no profile row', async () => {
        prismaMock.user.findFirst.mockResolvedValue({
            ...publicUserRow(),
            profile: null,
        });

        await expect(getPublicProfileByUsername(USERNAME)).rejects.toMatchObject({
            message: 'Candidate not found',
            statusCode: 404,
        });
        expect(prismaMock.user.findFirst).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { username: { equals: 'testuser', mode: 'insensitive' } },
            })
        );
    });
});

describe('pushProfileToR2', () => {
    it('does nothing when the user no longer exists', async () => {
        prismaMock.user.findUnique.mockResolvedValue(null);

        await expect(pushProfileToR2(USER_ID)).resolves.toBeUndefined();

        expect(prismaMock.user.findUnique).toHaveBeenCalledWith({
            where: { id: USER_ID },
            select: { username: true },
        });
        expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
        expect(h.uploadToR2).not.toHaveBeenCalled();
        // Fix: with no user row the username (and therefore the R2 key)
        // cannot be derived from userId, so no delete is attempted.
        expect(h.deleteFromR2).not.toHaveBeenCalled();
        expect(h.loggerWarn).not.toHaveBeenCalled();
    });

    it('does nothing when the stored username is null', async () => {
        prismaMock.user.findUnique.mockResolvedValue({ username: null });

        await expect(pushProfileToR2(USER_ID)).resolves.toBeUndefined();

        expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
        expect(h.uploadToR2).not.toHaveBeenCalled();
        expect(h.deleteFromR2).not.toHaveBeenCalled();
    });

    it('uploads the public allowlist JSON to profiles/{username}.json as application/json', async () => {
        await pushProfileToR2(USER_ID);

        expect(h.uploadToR2).toHaveBeenCalledTimes(1);
        const [key, body, contentType] = h.uploadToR2.mock.calls[0] as [string, string, string];
        expect(key).toBe('profiles/testuser.json');
        expect(contentType).toBe('application/json');

        const parsed = JSON.parse(body) as {
            user: Record<string, unknown>;
            profile: Record<string, unknown>;
            projects: unknown[];
        };
        expect(parsed.user).toEqual({
            id: USER_ID,
            fullName: 'Test User',
            username: USERNAME,
            createdAt: '2024-01-01T00:00:00.000Z',
        });
        expect(Object.keys(parsed.profile).sort()).toEqual([...PROFILE_KEYS].sort());
        expect(parsed.profile.headline).toBe('TypeScript developer');
        expect(parsed.projects).toHaveLength(2);
    });

    it('swallows an R2 upload failure and warns instead of throwing', async () => {
        const uploadError = new Error('r2 down');
        h.uploadToR2.mockRejectedValue(uploadError);

        await expect(pushProfileToR2(USER_ID)).resolves.toBeUndefined();

        expect(h.loggerWarn).toHaveBeenCalledTimes(1);
        expect(h.loggerWarn).toHaveBeenCalledWith(
            '[ProfileService] pushProfileToR2 failed — non-fatal',
            uploadError
        );
        // Fix: an upload failure is not a 404 — the existing snapshot stays.
        expect(h.deleteFromR2).not.toHaveBeenCalled();
    });

    // Fix: a PRIVATE profile 404s the public read — the stale snapshot from
    // an earlier publish must be deleted, not left on the public CDN. A
    // successful cleanup is an expected transition, so nothing is warned.
    it('deletes the stale snapshot and uploads nothing for a PRIVATE profile', async () => {
        prismaMock.user.findFirst.mockResolvedValue(publicUserRow({ visibility: 'PRIVATE' }));

        await expect(pushProfileToR2(USER_ID)).resolves.toBeUndefined();

        expect(h.uploadToR2).not.toHaveBeenCalled();
        expect(h.deleteFromR2).toHaveBeenCalledTimes(1);
        expect(h.deleteFromR2).toHaveBeenCalledWith('profiles/testuser.json');
        expect(h.loggerWarn).not.toHaveBeenCalled();
    });

    // Fix: same cleanup when the user exists but the profile row is gone
    // (the public read 404s identically).
    it('deletes the stale snapshot when the profile row is missing', async () => {
        prismaMock.user.findFirst.mockResolvedValue({
            ...publicUserRow(),
            profile: null,
        });

        await expect(pushProfileToR2(USER_ID)).resolves.toBeUndefined();

        expect(h.uploadToR2).not.toHaveBeenCalled();
        expect(h.deleteFromR2).toHaveBeenCalledTimes(1);
        expect(h.deleteFromR2).toHaveBeenCalledWith('profiles/testuser.json');
        expect(h.loggerWarn).not.toHaveBeenCalled();
    });

    // Fix: a failed stale-snapshot delete is non-fatal, logged exactly like
    // an upload failure, and must not fail the caller.
    it('swallows a stale-snapshot delete failure and warns instead of throwing', async () => {
        prismaMock.user.findFirst.mockResolvedValue(publicUserRow({ visibility: 'PRIVATE' }));
        const deleteError = new Error('r2 down');
        h.deleteFromR2.mockRejectedValue(deleteError);

        await expect(pushProfileToR2(USER_ID)).resolves.toBeUndefined();

        expect(h.uploadToR2).not.toHaveBeenCalled();
        expect(h.deleteFromR2).toHaveBeenCalledWith('profiles/testuser.json');
        expect(h.loggerWarn).toHaveBeenCalledTimes(1);
        expect(h.loggerWarn).toHaveBeenCalledWith(
            '[ProfileService] pushProfileToR2 failed — non-fatal',
            deleteError
        );
    });

    // Fix: only a 404 triggers cleanup — a transient read failure must not
    // delete a still-valid public snapshot.
    it('does not delete the snapshot when the public read fails for a non-404 reason', async () => {
        const readError = new Error('db down');
        prismaMock.user.findFirst.mockRejectedValue(readError);

        await expect(pushProfileToR2(USER_ID)).resolves.toBeUndefined();

        expect(h.uploadToR2).not.toHaveBeenCalled();
        expect(h.deleteFromR2).not.toHaveBeenCalled();
        expect(h.loggerWarn).toHaveBeenCalledTimes(1);
        expect(h.loggerWarn).toHaveBeenCalledWith(
            '[ProfileService] pushProfileToR2 failed — non-fatal',
            readError
        );
    });
});

describe('publishProfile', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(PUBLISHED_AT);
    });

    it('pushes to R2 first, then stamps profilePublishedAt and returns it', async () => {
        await expect(publishProfile(USER_ID)).resolves.toEqual({ publishedAt: PUBLISHED_AT });

        expect(h.uploadToR2).toHaveBeenCalledTimes(1);
        expect(prismaMock.profile.update).toHaveBeenCalledTimes(1);
        expect(prismaMock.profile.update).toHaveBeenCalledWith({
            where: { userId: USER_ID },
            data: { profilePublishedAt: PUBLISHED_AT },
        });

        const uploadOrder = h.uploadToR2.mock.invocationCallOrder[0] ?? 0;
        const updateOrder = prismaMock.profile.update.mock.invocationCallOrder[0] ?? 0;
        expect(uploadOrder).toBeLessThan(updateOrder);
    });

    it('still stamps profilePublishedAt when the R2 push fails (push is non-fatal)', async () => {
        h.uploadToR2.mockRejectedValue(new Error('r2 down'));

        await expect(publishProfile(USER_ID)).resolves.toEqual({ publishedAt: PUBLISHED_AT });

        expect(prismaMock.profile.update).toHaveBeenCalledWith({
            where: { userId: USER_ID },
            data: { profilePublishedAt: PUBLISHED_AT },
        });
        expect(h.loggerWarn).toHaveBeenCalledTimes(1);
    });

    it('propagates a profile.update failure after the push already ran', async () => {
        const updateError = new Error('db down');
        prismaMock.profile.update.mockRejectedValue(updateError);

        await expect(publishProfile(USER_ID)).rejects.toBe(updateError);

        expect(h.uploadToR2).toHaveBeenCalledTimes(1);
        expect(h.uploadToR2.mock.invocationCallOrder[0]).toBeLessThan(
            prismaMock.profile.update.mock.invocationCallOrder[0] ?? 0
        );
    });

    // Fix: publishing a PRIVATE profile cleans up the stale snapshot and
    // still stamps profilePublishedAt afterwards.
    it('deletes the stale snapshot for a PRIVATE profile and still stamps profilePublishedAt', async () => {
        prismaMock.user.findFirst.mockResolvedValue(publicUserRow({ visibility: 'PRIVATE' }));

        await expect(publishProfile(USER_ID)).resolves.toEqual({ publishedAt: PUBLISHED_AT });

        expect(h.uploadToR2).not.toHaveBeenCalled();
        expect(h.deleteFromR2).toHaveBeenCalledTimes(1);
        expect(h.deleteFromR2).toHaveBeenCalledWith('profiles/testuser.json');
        expect(prismaMock.profile.update).toHaveBeenCalledWith({
            where: { userId: USER_ID },
            data: { profilePublishedAt: PUBLISHED_AT },
        });
        expect(h.deleteFromR2.mock.invocationCallOrder[0]).toBeLessThan(
            prismaMock.profile.update.mock.invocationCallOrder[0] ?? 0
        );
        expect(h.loggerWarn).not.toHaveBeenCalled();
    });

    // Fix: even when the stale-snapshot delete fails, publishProfile still
    // stamps (the delete failure is swallowed and logged inside the push).
    it('still stamps profilePublishedAt when the stale-snapshot delete fails', async () => {
        prismaMock.user.findFirst.mockResolvedValue(publicUserRow({ visibility: 'PRIVATE' }));
        const deleteError = new Error('r2 down');
        h.deleteFromR2.mockRejectedValue(deleteError);

        await expect(publishProfile(USER_ID)).resolves.toEqual({ publishedAt: PUBLISHED_AT });

        expect(h.deleteFromR2).toHaveBeenCalledWith('profiles/testuser.json');
        expect(prismaMock.profile.update).toHaveBeenCalledWith({
            where: { userId: USER_ID },
            data: { profilePublishedAt: PUBLISHED_AT },
        });
        expect(h.loggerWarn).toHaveBeenCalledTimes(1);
        expect(h.loggerWarn).toHaveBeenCalledWith(
            '[ProfileService] pushProfileToR2 failed — non-fatal',
            deleteError
        );
    });
});

// Fix: one shared best-effort cleanup for every path that makes a
// published snapshot stale (privatize, admin force-hide, account
// deletion, username rename). It deletes exactly
// profiles/{username}.json, swallows and logs any R2 failure so it can
// never fail the primary operation, and is a no-op without a username
// (no key can be derived).
describe('deleteStaleProfileSnapshot', () => {
    it('deletes profiles/{username}.json and warns nothing on success', async () => {
        await expect(deleteStaleProfileSnapshot(USERNAME)).resolves.toBeUndefined();

        expect(h.deleteFromR2).toHaveBeenCalledTimes(1);
        expect(h.deleteFromR2).toHaveBeenCalledWith('profiles/testuser.json');
        expect(h.uploadToR2).not.toHaveBeenCalled();
        expect(h.loggerWarn).not.toHaveBeenCalled();
    });

    it.each([
        ['null', null],
        ['undefined', undefined],
        ['an empty string', ''],
    ])('does nothing for %s username', async (_label, username) => {
        await expect(deleteStaleProfileSnapshot(username as string | null | undefined)).resolves.toBeUndefined();

        expect(h.deleteFromR2).not.toHaveBeenCalled();
        expect(h.loggerWarn).not.toHaveBeenCalled();
    });

    it('swallows a delete failure and warns instead of throwing', async () => {
        const deleteError = new Error('r2 down');
        h.deleteFromR2.mockRejectedValue(deleteError);

        await expect(deleteStaleProfileSnapshot(USERNAME)).resolves.toBeUndefined();

        expect(h.deleteFromR2).toHaveBeenCalledWith('profiles/testuser.json');
        expect(h.loggerWarn).toHaveBeenCalledTimes(1);
        expect(h.loggerWarn).toHaveBeenCalledWith(
            '[ProfileService] stale profile snapshot delete failed — non-fatal',
            deleteError
        );
    });
});

// Fix: PATCH /api/admin/profiles/:userId/visibility wrote PRIVATE
// directly via Prisma, bypassing pushProfileToR2, so a published
// snapshot survived a force-hide. The route now loads the username
// with the update and deletes the snapshot after a PRIVATE write.
describe('admin force-hide stale profile snapshot cleanup', () => {
    async function buildAdminApp() {
        const router = (await import('../routes/admin/profiles')).default;
        const app = express();
        app.use(express.json());
        app.use('/api/admin/profiles', router);
        app.use(errorHandler);
        return app;
    }

    function mockVisibilityUpdate(username: string | null = USERNAME) {
        prismaMock.profile.update.mockImplementation(
            async (args: { data?: { visibility?: string } }) => ({
                userId: USER_ID,
                visibility: args.data?.visibility,
                user: { username },
            })
        );
    }

    it('deletes the snapshot when an admin force-hides a profile (PRIVATE)', async () => {
        mockVisibilityUpdate();

        const res = await request(await buildAdminApp())
            .patch(`/api/admin/profiles/${USER_ID}/visibility`)
            .send({ visibility: 'PRIVATE' });

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ success: true, data: { userId: USER_ID, visibility: 'PRIVATE' } });
        expect(prismaMock.profile.update).toHaveBeenCalledWith({
            where: { userId: USER_ID },
            data: { visibility: 'PRIVATE' },
            include: { user: { select: { username: true } } },
        });
        expect(h.deleteFromR2).toHaveBeenCalledTimes(1);
        expect(h.deleteFromR2).toHaveBeenCalledWith('profiles/testuser.json');
        expect(h.uploadToR2).not.toHaveBeenCalled();
        expect(h.loggerWarn).not.toHaveBeenCalled();
    });

    it.each(['PUBLIC', 'UNLISTED'])('does not delete the snapshot when an admin sets %s', async (visibility) => {
        mockVisibilityUpdate();

        const res = await request(await buildAdminApp())
            .patch(`/api/admin/profiles/${USER_ID}/visibility`)
            .send({ visibility });

        expect(res.status).toBe(200);
        expect(h.deleteFromR2).not.toHaveBeenCalled();
        expect(h.uploadToR2).not.toHaveBeenCalled();
    });

    it('swallows a snapshot delete failure and still hides the profile', async () => {
        mockVisibilityUpdate();
        const deleteError = new Error('r2 down');
        h.deleteFromR2.mockRejectedValue(deleteError);

        const res = await request(await buildAdminApp())
            .patch(`/api/admin/profiles/${USER_ID}/visibility`)
            .send({ visibility: 'PRIVATE' });

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ success: true, data: { userId: USER_ID, visibility: 'PRIVATE' } });
        expect(h.deleteFromR2).toHaveBeenCalledWith('profiles/testuser.json');
        expect(h.loggerWarn).toHaveBeenCalledWith(
            '[ProfileService] stale profile snapshot delete failed — non-fatal',
            deleteError
        );
    });

    it('deletes nothing when the hidden profile has no username', async () => {
        mockVisibilityUpdate(null);

        const res = await request(await buildAdminApp())
            .patch(`/api/admin/profiles/${USER_ID}/visibility`)
            .send({ visibility: 'PRIVATE' });

        expect(res.status).toBe(200);
        expect(h.deleteFromR2).not.toHaveBeenCalled();
    });
});
