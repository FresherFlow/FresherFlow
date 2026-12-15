import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    authServiceMock,
    buildAuthTestApp,
    emailServiceMock,
    firebaseMock,
    refreshTokenCreate,
} from './helpers/authFixtures';


const refreshTokenMock = {
    create: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
};

const userMock = {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    upsert: vi.fn(),
    update: vi.fn(),
};

const profileMock = {
    update: vi.fn(),
    deleteMany: vi.fn(),
};

// Fix: account deletion deletes the stale public snapshot after the
// scrub transaction — mock the same StorageService boundary as
// profile-public.test.ts (plus the logger the helper warns through).
const deleteFromR2Mock = vi.fn();
const uploadToR2Mock = vi.fn();
const loggerWarnMock = vi.fn();

// Models whose deleteMany rows are built into the deletion transaction.
const txDeleteManyMocks = [
    profileMock.deleteMany,
    vi.fn(),
    vi.fn(),
    vi.fn(),
    vi.fn(),
    vi.fn(),
    vi.fn(),
    vi.fn(),
    vi.fn(),
    vi.fn(),
    vi.fn(),
    vi.fn(),
    vi.fn(),
    vi.fn(),
    vi.fn(),
];

const prismaMock = {
    user: userMock,
    refreshToken: refreshTokenMock,
    profile: profileMock,
    savedSearch: { deleteMany: txDeleteManyMocks[1] },
    alertPreference: { deleteMany: txDeleteManyMocks[2] },
    userFollow: { deleteMany: txDeleteManyMocks[3] },
    notification: { deleteMany: txDeleteManyMocks[4] },
    appFeedback: { deleteMany: txDeleteManyMocks[5] },
    opportunityApplication: { deleteMany: txDeleteManyMocks[6] },
    savedOpportunity: { deleteMany: txDeleteManyMocks[7] },
    pushSubscription: { deleteMany: txDeleteManyMocks[8] },
    deviceToken: { deleteMany: txDeleteManyMocks[9] },
    userAccessRole: { deleteMany: txDeleteManyMocks[10] },
    authenticator: { deleteMany: txDeleteManyMocks[11] },
    listingFeedback: { deleteMany: txDeleteManyMocks[12] },
    userAction: { deleteMany: txDeleteManyMocks[13] },
    referralBadgeGrant: { deleteMany: txDeleteManyMocks[14] },
    $transaction: vi.fn(),
};

vi.mock('../infrastructure/database/prisma', () => ({
    default: prismaMock,
}));

vi.mock('../infrastructure/services/platform/auth.service', () => authServiceMock);

vi.mock('../infrastructure/services/alerts/email.service', () => emailServiceMock);

vi.mock('../lib/firebase', () => firebaseMock);

vi.mock('../infrastructure/services/platform/storage.service', () => ({
    StorageService: {
        deleteFromR2: deleteFromR2Mock,
        uploadToR2: uploadToR2Mock,
    },
}));

vi.mock('@fresherflow/utils', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@fresherflow/utils')>();
    return { ...actual, logger: { ...actual.logger, warn: loggerWarnMock } };
});

function activeAccount() {
    return { status: 'ACTIVE', trustLevel: 'VERIFIED' };
}

async function buildApp() {
    const { generateAccessToken, generateRefreshToken } = await import('@fresherflow/utils');
    const authRoutes = (await import('../routes/auth')).default;

    const app = buildAuthTestApp((server) => {
        server.use('/api/auth', authRoutes);
    });

    return { app, generateAccessToken, generateRefreshToken };
}

beforeEach(() => {
    vi.clearAllMocks();
    userMock.findUnique.mockResolvedValue(activeAccount());
    refreshTokenMock.create.mockImplementation(refreshTokenCreate);
    refreshTokenMock.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.$transaction.mockImplementation(async (cb: (tx: typeof prismaMock) => Promise<unknown>) =>
        cb(prismaMock)
    );
    for (const mock of txDeleteManyMocks) {
        mock.mockResolvedValue({ count: 0 });
    }
    userMock.update.mockResolvedValue({ id: 'u1' });
    deleteFromR2Mock.mockResolvedValue(undefined);
    uploadToR2Mock.mockResolvedValue(undefined);
});

// Fix: deletion scrubs username to null inside the transaction, so the
// route must capture it in its pre-transaction lookup and delete
// profiles/{username}.json only after the transaction commits.
// requireAuth's status lookup is the other findUnique shape here.
function setupAccountDeletion(username: string | null) {
    userMock.findUnique.mockImplementation(async (args: { select?: Record<string, unknown> }) => {
        if (args.select && 'username' in args.select) {
            return { id: 'u1', firebase_uid: 'fb-uid-1', username };
        }
        return { status: 'ACTIVE', trustLevel: 'VERIFIED' };
    });
    prismaMock.$transaction.mockImplementation(async (ops: unknown) => {
        if (Array.isArray(ops)) {
            await Promise.all(ops as Promise<unknown>[]);
        }
        return undefined;
    });
}

describe('session gates (PHASE 3)', () => {
    it('authenticated request works and exposes the 2FA flag', async () => {
        const { app, generateAccessToken } = await buildApp();
        userMock.findUnique.mockResolvedValue({
            id: 'u1',
            email: 'a@example.com',
            fullName: 'A',
            username: 'alice',
            role: 'USER',
            status: 'ACTIVE',
            trustLevel: 'VERIFIED',
            isTwoFactorEnabled: false,
            organizationMemberships: [],
            profile: { completionPercentage: 100 },
        });

        const res = await request(app)
            .get('/api/auth/me')
            .set('Authorization', `Bearer ${generateAccessToken('u1')}`);

        expect(res.status).toBe(200);
        expect(res.body.user.id).toBe('u1');
        expect(res.body.user.isTwoFactorEnabled).toBe(false);
    });

    it('unauthenticated request is rejected with 401', async () => {
        const { app } = await buildApp();

        const res = await request(app).get('/api/auth/me');

        expect(res.status).toBe(401);
    });

    it('refresh rotates a live token and returns a fresh pair', async () => {
        const { app, generateRefreshToken } = await buildApp();
        const { token } = generateRefreshToken('u1');

        // Live token presented: revoke it, issue succeeds.
        refreshTokenMock.findFirst.mockResolvedValueOnce({ id: 'rt-live' });

        const res = await request(app)
            .post('/api/auth/refresh')
            .set('Cookie', [`refreshToken=${token}`]);

        expect(res.status).toBe(200);
        expect(res.body.accessToken).toBeTruthy();
        expect(res.body.refreshToken).toBeTruthy();
        expect(refreshTokenMock.update).toHaveBeenCalled();
        expect(refreshTokenMock.create).toHaveBeenCalled();
        // Rate limiter is wired on the refresh route.
        expect(res.headers['x-ratelimit-limit']).toBeDefined();
    });

    it('revoked refresh token is rejected with 401 and cookies are cleared', async () => {
        const { app, generateRefreshToken } = await buildApp();
        const { token } = generateRefreshToken('u1');

        // Neither live nor recently revoked: genuine expiry/theft.
        refreshTokenMock.findFirst.mockResolvedValue(null);

        const res = await request(app)
            .post('/api/auth/refresh')
            .set('Cookie', [`refreshToken=${token}`]);

        expect(res.status).toBe(401);
        expect(refreshTokenMock.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: expect.objectContaining({ userId: 'u1' }) })
        );
        const cleared = (res.headers['set-cookie'] as string[] | undefined) ?? [];
        expect(cleared.some((c) => c.startsWith('refreshToken=;'))).toBe(true);
    });

    it('logout/all revokes every live session for the caller only', async () => {
        const { app, generateAccessToken } = await buildApp();

        const res = await request(app)
            .post('/api/auth/logout/all')
            .set('Authorization', `Bearer ${generateAccessToken('u1')}`);

        expect(res.status).toBe(200);
        expect(refreshTokenMock.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: { userId: 'u1', revokedAt: null } })
        );
    });

    it('logout/all without a token is 401 and revokes nothing', async () => {
        const { app } = await buildApp();

        const res = await request(app).post('/api/auth/logout/all');

        expect(res.status).toBe(401);
        expect(refreshTokenMock.updateMany).not.toHaveBeenCalled();
    });

    it('logout is rate-limited (429 after the window budget)', async () => {
        const { app } = await buildApp();
        const ip = 'test-logout-ratelimit';

        let lastStatus = 200;
        for (let i = 0; i < 31; i++) {
            const res = await request(app).post('/api/auth/logout').set('X-Forwarded-For', ip);
            lastStatus = res.status;
        }

        expect(lastStatus).toBe(429);
    });
});

// Fix: account deletion scrubbed username inside the transaction, so
// the previously published profiles/{username}.json snapshot survived
// at its public URL forever. The route now captures the username
// before the transaction and deletes the snapshot after it commits —
// best-effort, so an R2 failure never fails the deletion.
describe('DELETE /api/auth/account stale profile snapshot cleanup', () => {
    // The session-gates rate-limit test above exhausts the shared
    // logout-limiter bucket (same limiter guards DELETE /account);
    // reset it as community/discussions suites do.
    beforeEach(async () => {
        const { resetRateLimitStoreForTests } = await import('../middleware/rateLimit');
        resetRateLimitStoreForTests();
    });

    it('deletes the captured username snapshot after the scrub transaction commits', async () => {
        setupAccountDeletion('alice_1');
        const { app, generateAccessToken } = await buildApp();

        const res = await request(app)
            .delete('/api/auth/account')
            .set('Authorization', `Bearer ${generateAccessToken('u1')}`);

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ deleted: true });
        expect(userMock.findUnique).toHaveBeenCalledWith({
            where: { id: 'u1' },
            select: { id: true, firebase_uid: true, username: true },
        });
        expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
        expect(deleteFromR2Mock).toHaveBeenCalledTimes(1);
        expect(deleteFromR2Mock).toHaveBeenCalledWith('profiles/alice_1.json');
        expect(uploadToR2Mock).not.toHaveBeenCalled();
        expect(
            prismaMock.$transaction.mock.invocationCallOrder[0] ?? 0
        ).toBeLessThan(deleteFromR2Mock.mock.invocationCallOrder[0] ?? 0);
    });

    it('does not fail the deletion when the snapshot delete fails', async () => {
        setupAccountDeletion('alice_1');
        const deleteError = new Error('r2 down');
        deleteFromR2Mock.mockRejectedValue(deleteError);
        const { app, generateAccessToken } = await buildApp();

        const res = await request(app)
            .delete('/api/auth/account')
            .set('Authorization', `Bearer ${generateAccessToken('u1')}`);

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ deleted: true });
        expect(deleteFromR2Mock).toHaveBeenCalledWith('profiles/alice_1.json');
        expect(loggerWarnMock).toHaveBeenCalledWith(
            '[ProfileService] stale profile snapshot delete failed — non-fatal',
            deleteError
        );
    });

    it('deletes nothing when the account had no username', async () => {
        setupAccountDeletion(null);
        const { app, generateAccessToken } = await buildApp();

        const res = await request(app)
            .delete('/api/auth/account')
            .set('Authorization', `Bearer ${generateAccessToken('u1')}`);

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ deleted: true });
        expect(deleteFromR2Mock).not.toHaveBeenCalled();
    });

    it('deletes nothing when the scrub transaction fails', async () => {
        setupAccountDeletion('alice_1');
        prismaMock.$transaction.mockRejectedValue(new Error('db down'));
        const { app, generateAccessToken } = await buildApp();

        const res = await request(app)
            .delete('/api/auth/account')
            .set('Authorization', `Bearer ${generateAccessToken('u1')}`);

        expect(res.status).toBe(500);
        expect(deleteFromR2Mock).not.toHaveBeenCalled();
    });
});
