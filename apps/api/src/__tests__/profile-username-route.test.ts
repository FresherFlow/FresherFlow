import express, { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { errorHandler } from '../middleware/errorHandler';

/**
 * Route slice for GET /api/profile/username/check and
 * POST /api/profile/username/claim in routes/profile.ts.
 *
 * Seam: HTTP at the mounted router, with auth and ProfileService mocked
 * at their module boundaries and the real validate middleware + errorHandler
 * running, so the route Zod schema is what is under test. Before this suite
 * no test mounted the profile router, so the route schema (max 30, uppercase
 * allowed) could drift from the canonical claimUsernameSchema in
 * @fresherflow/types (3-20, lowercase/digits/underscore) used by
 * routes/username.ts while every service-level test still passed.
 *
 * Fix: the claim route now validates with the canonical schema, and the
 * check route reports the same invalid outcomes as GET /api/username/check
 * (too short / too long / invalid characters) with available: false.
 */

const h = vi.hoisted(() => ({
    checkUsername: vi.fn(),
    claimUsername: vi.fn(),
}));

vi.mock('../infrastructure/services/platform/profile.service', () => ({
    ProfileService: {
        checkUsername: h.checkUsername,
        claimUsername: h.claimUsername,
        getProfile: vi.fn(),
        updateProfile: vi.fn(),
        updateEducation: vi.fn(),
        updatePreferences: vi.fn(),
        updateReadiness: vi.fn(),
        updateDemographics: vi.fn(),
        publishProfile: vi.fn(),
        registerPushToken: vi.fn(),
        getShares: vi.fn(),
        createShare: vi.fn(),
        getPublicProfileByUsername: vi.fn(),
        getCompletion: vi.fn(),
    },
}));

vi.mock('../middleware/auth', () => ({
    requireAuth: (req: Request, _res: Response, next: NextFunction) => {
        req.userId = 'user-1';
        next();
    },
    requireVerifiedAuth: (req: Request, _res: Response, next: NextFunction) => {
        req.userId = 'user-1';
        next();
    },
    optionalAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
}));

vi.mock('../middleware/rateLimit', () => ({
    createRateLimiter: () => (_req: Request, _res: Response, next: NextFunction) => next(),
}));

vi.mock('../infrastructure/services/alerts/telegram.service', () => ({
    default: { notifyListingFeedback: vi.fn() },
}));

async function buildApp() {
    const router = (await import('../routes/profile')).default;
    const app = express();
    app.use(express.json());
    app.use('/api/profile', router);
    app.use(errorHandler);
    return app;
}

beforeEach(() => {
    vi.clearAllMocks();
    h.checkUsername.mockResolvedValue(true);
    h.claimUsername.mockImplementation(async (_userId: string, username: string) => username);
});

describe('POST /api/profile/username/claim route schema', () => {
    // Fix: route schema is the canonical 3-20 lowercase-only rule, so
    // invalid names are a 400 from validate() before the service runs.
    it.each([
        ['21 characters', 'abcdefghijklmnopqrstu'],
        ['uppercase letters', 'Ada_Lovelace'],
        ['a hyphen', 'ada-lovelace'],
        ['a space', 'ada lovelace'],
    ])('rejects %s with 400 before calling the service', async (_label, username) => {
        const res = await request(await buildApp()).post('/api/profile/username/claim').send({ username });

        expect(res.status).toBe(400);
        expect(typeof res.body.error?.message).toBe('string');
        expect(h.claimUsername).not.toHaveBeenCalled();
    });

    it('accepts a valid lowercase name and passes it to the service unchanged', async () => {
        const res = await request(await buildApp()).post('/api/profile/username/claim').send({ username: 'ada_lovelace' });

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ success: true, username: 'ada_lovelace', message: 'Username claimed successfully' });
        expect(h.claimUsername).toHaveBeenCalledTimes(1);
        expect(h.claimUsername).toHaveBeenCalledWith('user-1', 'ada_lovelace', expect.any(Number));
    });
});

describe('GET /api/profile/username/check invalid reasons', () => {
    // Fix: invalid names report available: false with a reason, matching
    // the outcomes of GET /api/username/check, instead of trusting a
    // service result that used to ignore length/pattern validity.
    it.each([
        ['too short', 'ab', 'Too short'],
        ['too long (21 characters)', 'abcdefghijklmnopqrstu', 'Too long'],
        ['a hyphen', 'ada-lovelace', 'Invalid characters'],
        ['a space', 'ada lovelace', 'Invalid characters'],
    ])('reports %s as unavailable with its reason and does not call the service', async (_label, username, reason) => {
        const res = await request(await buildApp()).get('/api/profile/username/check?username=' + encodeURIComponent(username));

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ available: false, reason });
        expect(h.checkUsername).not.toHaveBeenCalled();
    });

    it('reports a free valid name as available (lowercasing the query first, as before)', async () => {
        const res = await request(await buildApp()).get('/api/profile/username/check?username=ADA_LOVELACE');

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ available: true });
        expect(h.checkUsername).toHaveBeenCalledWith('ada_lovelace');
    });

    it('reports a taken valid name as unavailable with no reason, as before', async () => {
        h.checkUsername.mockResolvedValue(false);

        const res = await request(await buildApp()).get('/api/profile/username/check?username=taken_name');

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ available: false });
        expect(h.checkUsername).toHaveBeenCalledWith('taken_name');
    });
});
