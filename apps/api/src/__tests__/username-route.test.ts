import express, { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { errorHandler } from '../middleware/errorHandler';

/**
 * Route slice for GET /api/username/check and POST /api/username/claim in
 * routes/username.ts.
 *
 * Seam: HTTP at the mounted router, with auth, Prisma and the static-feed
 * refresh mocked at their module boundaries and the real validate
 * middleware + errorHandler running, mirroring profile-username-route.test.ts.
 *
 * The drift this locks: the check route pattern-validated the name but had
 * no >20 upper bound, so a 21-character name reported available here while
 * claimUsernameSchema (3-20, /^[a-z0-9_]+$/, @fresherflow/types) rejected it
 * at claim time. Invalid names must short-circuit with available: false and
 * the same reasons as GET /api/profile/username/check ('Too long' /
 * 'Invalid characters') without consulting Prisma; valid free/taken
 * behaviour is unchanged. The claim route already validates with the
 * canonical claimUsernameSchema, which the claim tests below pin.
 */

const h = vi.hoisted(() => ({
    userFindUnique: vi.fn(),
    userUpdateMany: vi.fn(),
    refreshUsernames: vi.fn(),
    // Fix: legacy claim deletes the stale snapshot on rename — mock the
    // same StorageService boundary as profile-public.test.ts.
    deleteFromR2: vi.fn(),
    uploadToR2: vi.fn(),
}));

vi.mock('../infrastructure/database/prisma', () => ({
    default: {
        user: {
            findUnique: h.userFindUnique,
            updateMany: h.userUpdateMany,
        },
    },
}));

vi.mock('../middleware/auth', () => ({
    requireAuth: (req: Request, _res: Response, next: NextFunction) => {
        req.userId = 'user-1';
        next();
    },
}));

vi.mock('../infrastructure/services/opportunity/staticFeed.service', () => ({
    StaticFeedService: {
        refreshUsernames: h.refreshUsernames,
    },
}));

vi.mock('../infrastructure/services/platform/storage.service', () => ({
    StorageService: {
        deleteFromR2: h.deleteFromR2,
        uploadToR2: h.uploadToR2,
    },
}));

async function buildApp() {
    const router = (await import('../routes/username')).default;
    const app = express();
    app.use(express.json());
    app.use('/api/username', router);
    app.use(errorHandler);
    return app;
}

beforeEach(() => {
    vi.clearAllMocks();
    h.userFindUnique.mockResolvedValue(null);
    h.userUpdateMany.mockResolvedValue({ count: 1 });
    h.refreshUsernames.mockResolvedValue(undefined);
    h.deleteFromR2.mockResolvedValue(undefined);
    h.uploadToR2.mockResolvedValue(undefined);
});

// Fix: the legacy claim route reads the caller's current username
// before the rename so it can delete profiles/{oldUsername}.json after
// a successful rename (mirrors claimUsername in profileUsername).
// Branch: availability lookup is by username, caller lookups by id.
function mockCaller(oldUsername: string | null, takenBy?: string) {
    h.userFindUnique.mockImplementation(async (args: { where?: { username?: string; id?: string }; select?: Record<string, unknown> }) => {
        if (args.where?.username) {
            return takenBy ? { id: takenBy } : null;
        }
        if (args.where?.id) {
            if (args.select && 'usernameUpdatedAt' in args.select && !('username' in args.select)) {
                return { usernameUpdatedAt: new Date() };
            }
            return { username: oldUsername };
        }
        return null;
    });
}

describe('GET /api/username/check invalid reasons', () => {
    it.each([
        ['too long (21 characters)', 'abcdefghijklmnopqrstu', 'Too long'],
        ['a hyphen', 'ada-lovelace', 'Invalid characters'],
        ['a space', 'ada lovelace', 'Invalid characters'],
    ])('reports %s as unavailable with its reason and does not consult Prisma', async (_label, username, reason) => {
        const res = await request(await buildApp()).get('/api/username/check?u=' + encodeURIComponent(username));

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ available: false, reason });
        expect(h.userFindUnique).not.toHaveBeenCalled();
    });

    it('reports a too-short name as unavailable, as before, without consulting Prisma', async () => {
        const res = await request(await buildApp()).get('/api/username/check?u=ab');

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ available: false, reason: 'Username too short' });
        expect(h.userFindUnique).not.toHaveBeenCalled();
    });
});

describe('GET /api/username/check valid names', () => {
    it('reports a free valid name as available (lowercasing the query first, as before)', async () => {
        const res = await request(await buildApp()).get('/api/username/check?u=ADA_LOVELACE');

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ available: true });
        expect(h.userFindUnique).toHaveBeenCalledWith({
            where: { username: 'ada_lovelace' },
            select: { id: true },
        });
    });

    it('reports a taken valid name as unavailable with the taken reason, as before', async () => {
        h.userFindUnique.mockResolvedValue({ id: 'other-user' });

        const res = await request(await buildApp()).get('/api/username/check?u=taken_name');

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ available: false, reason: 'Username already taken' });
        expect(h.userFindUnique).toHaveBeenCalledWith({
            where: { username: 'taken_name' },
            select: { id: true },
        });
    });
});

describe('POST /api/username/claim route schema', () => {
    // Audit lock: this route already validates with the canonical
    // claimUsernameSchema from @fresherflow/types (3-20, lowercase-only),
    // so invalid names are a 400 from validate() before Prisma runs.
    it.each([
        ['21 characters', 'abcdefghijklmnopqrstu'],
        ['uppercase letters', 'Ada_Lovelace'],
        ['a hyphen', 'ada-lovelace'],
    ])('rejects %s with 400 before consulting Prisma', async (_label, username) => {
        const res = await request(await buildApp()).post('/api/username/claim').send({ username });

        expect(res.status).toBe(400);
        expect(typeof res.body.error?.message).toBe('string');
        expect(h.userFindUnique).not.toHaveBeenCalled();
        expect(h.userUpdateMany).not.toHaveBeenCalled();
    });

    it('claims a valid lowercase name, as before', async () => {
        const res = await request(await buildApp()).post('/api/username/claim').send({ username: 'ada_lovelace' });

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ success: true, message: 'Username claimed successfully', username: 'ada_lovelace' });
        expect(h.userUpdateMany).toHaveBeenCalledTimes(1);
    });
});

// Fix: renaming through this legacy route orphaned the previous
// profiles/{oldUsername}.json snapshot. It must delete exactly that
// key after a successful rename only — never on a first claim, a
// same-name claim, or a rejected claim.
describe('POST /api/username/claim stale profile snapshot cleanup', () => {
    it('deletes profiles/{oldUsername}.json after a successful rename', async () => {
        mockCaller('old_name');

        const res = await request(await buildApp()).post('/api/username/claim').send({ username: 'ada_lovelace' });

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ success: true, message: 'Username claimed successfully', username: 'ada_lovelace' });
        expect(h.deleteFromR2).toHaveBeenCalledTimes(1);
        expect(h.deleteFromR2).toHaveBeenCalledWith('profiles/old_name.json');
        expect(h.uploadToR2).not.toHaveBeenCalled();
    });

    it('deletes nothing on a first claim (no previous username)', async () => {
        mockCaller(null);

        const res = await request(await buildApp()).post('/api/username/claim').send({ username: 'ada_lovelace' });

        expect(res.status).toBe(200);
        expect(h.deleteFromR2).not.toHaveBeenCalled();
    });

    it('deletes nothing when re-claiming the current username', async () => {
        mockCaller('ada_lovelace');

        const res = await request(await buildApp()).post('/api/username/claim').send({ username: 'ada_lovelace' });

        expect(res.status).toBe(200);
        expect(h.deleteFromR2).not.toHaveBeenCalled();
    });

    it('deletes nothing when the claim is rejected as taken', async () => {
        mockCaller('old_name', 'other-user');

        const res = await request(await buildApp()).post('/api/username/claim').send({ username: 'ada_lovelace' });

        expect(res.status).toBe(409);
        expect(h.userUpdateMany).not.toHaveBeenCalled();
        expect(h.deleteFromR2).not.toHaveBeenCalled();
    });

    it('deletes nothing when the claim is rejected by cooldown', async () => {
        mockCaller('old_name');
        h.userUpdateMany.mockResolvedValue({ count: 0 });

        const res = await request(await buildApp()).post('/api/username/claim').send({ username: 'ada_lovelace' });

        expect(res.status).toBe(429);
        expect(h.deleteFromR2).not.toHaveBeenCalled();
    });
});
