import express from 'express';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { generateAccessToken, generateAdminToken } from '@fresherflow/utils';

/**
 * Direct unit tests for src/middleware/auth.ts.
 *
 * Existing suites (rbac-gates, moderator-permissions, require-moderator)
 * exercise requireStaff/requireModerator/requirePermission end-to-end over
 * HTTP. What they do not reach: requireInternalApiKey and requireRole have no
 * direct coverage at all, requireVerifiedAuth has none, and the fail-closed
 * branches (suspended account, DB error during the status check, missing
 * account row, anonymous fallback, MCP bearer, admin auto-provisioning) are
 * only partially asserted. These cases invoke the middleware directly with
 * faked req/next and a mocked Prisma boundary, so each branch asserts the
 * exact AppError (status + message) or the exact identity left on req.
 *
 * Note on token verification: the real verifyAccessToken/verifyAdminToken
 * return null on any failure instead of throwing, so the catch blocks around
 * them are unreachable in production. The expectations below encode the
 * actual null-driven behaviour (e.g. a garbage bearer in requireAuth yields
 * 'Authentication required', not the catch block's message).
 */

const h = vi.hoisted(() => {
    const userFindUnique = vi.fn();
    const userCreate = vi.fn();
    const userAccessRoleFindFirst = vi.fn();
    const queryRaw = vi.fn();
    const mcpVerify = vi.fn();
    return {
        userFindUnique,
        userCreate,
        userAccessRoleFindFirst,
        queryRaw,
        mcpVerify,
        prismaMock: {
            user: { findUnique: userFindUnique, create: userCreate },
            userAccessRole: { findFirst: userAccessRoleFindFirst },
            $queryRaw: queryRaw,
        },
    };
});

const { userFindUnique, userCreate, userAccessRoleFindFirst, queryRaw, mcpVerify } = h;

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
}));

vi.mock('../infrastructure/services/platform/mcpOAuth.service', () => ({
    verifyAccessToken: h.mcpVerify,
}));

import {
    actorId,
    getUserPermissions,
    hasPermission,
    optionalAuth,
    requireAdmin,
    requireAuth,
    requireInternalApiKey,
    requireModerator,
    requirePermission,
    requireRole,
    requireStaff,
    requireVerifiedAuth,
} from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';

const ENV_KEYS = ['INTERNAL_API_SECRET', 'ADMIN_EMAIL', 'MCP_PUBLIC_URL'] as const;
const originalEnv: Record<string, string | undefined> = Object.fromEntries(
    ENV_KEYS.map((k) => [k, process.env[k]]),
);

type MiddlewareFn = (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
) => unknown;

function makeReq(init: {
    headers?: Record<string, string>;
    cookies?: Record<string, string>;
    userId?: string;
    adminId?: string;
    isAnonymous?: boolean;
} = {}): express.Request {
    return {
        headers: init.headers ?? {},
        cookies: init.cookies ?? {},
        userId: init.userId,
        adminId: init.adminId,
        isAnonymous: init.isAnonymous,
    } as unknown as express.Request;
}

async function invoke(mw: MiddlewareFn, req: express.Request) {
    const next = vi.fn();
    await mw(req, {} as unknown as express.Response, next as unknown as express.NextFunction);
    expect(next).toHaveBeenCalledTimes(1);
    return next;
}

type NextMock = ReturnType<typeof vi.fn>;

function expectPass(next: NextMock) {
    expect(next.mock.calls[0]?.[0]).toBeUndefined();
}

function expectError(next: NextMock, statusCode: number, message: string) {
    const err = next.mock.calls[0]?.[0] as AppError;
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(statusCode);
    expect(err.message).toBe(message);
    return err;
}

const bearerFor = (userId: string) => ({ authorization: `Bearer ${generateAccessToken(userId)}` });
const adminBearerFor = (adminId: string) => ({ authorization: `Bearer ${generateAdminToken(adminId)}` });

const activeAccount = { status: 'ACTIVE', trustLevel: 'VERIFIED' };

beforeEach(() => {
    vi.clearAllMocks();
    process.env.INTERNAL_API_SECRET = 'test-internal-secret';
    process.env.ADMIN_EMAIL = 'admin@test.invalid';
    delete process.env.MCP_PUBLIC_URL;
    userFindUnique.mockResolvedValue(null);
    userCreate.mockResolvedValue({ id: 'created-admin' });
    userAccessRoleFindFirst.mockResolvedValue(null);
    queryRaw.mockResolvedValue([]);
    mcpVerify.mockResolvedValue(null);
});

afterEach(() => {
    for (const key of ENV_KEYS) {
        const original = originalEnv[key];
        if (original === undefined) delete process.env[key];
        else process.env[key] = original;
    }
});

describe('actorId', () => {
    it('prefers the admin session over the user session', () => {
        expect(actorId(makeReq({ adminId: 'admin-1', userId: 'user-1' }))).toBe('admin-1');
    });

    it('falls back to the user session, then to undefined', () => {
        expect(actorId(makeReq({ userId: 'user-1' }))).toBe('user-1');
        expect(actorId(makeReq())).toBeUndefined();
    });
});

describe('optionalAuth', () => {
    it('attaches a valid bearer identity without touching the database', async () => {
        const req = makeReq({ headers: bearerFor('user-9') });
        const next = await invoke(optionalAuth as MiddlewareFn, req);
        expectPass(next);
        expect(req.userId).toBe('user-9');
        expect(req.isAnonymous).toBe(false);
        expect(userFindUnique).not.toHaveBeenCalled();
    });

    it('ignores a garbage token and passes through anonymously', async () => {
        const req = makeReq({ headers: { authorization: 'Bearer not-a-jwt' } });
        const next = await invoke(optionalAuth as MiddlewareFn, req);
        expectPass(next);
        expect(req.userId).toBeUndefined();
        expect(req.isAnonymous).toBeUndefined();
        // No anon header either, so no DB lookup happens at all.
        expect(userFindUnique).not.toHaveBeenCalled();
    });

    it('resolves the anonymous header identity when no token is present', async () => {
        userFindUnique.mockResolvedValue({ id: 'anon-user-1' });
        const req = makeReq({ headers: { 'x-fresherflow-anon-id': 'anon-abc' } });
        const next = await invoke(optionalAuth as MiddlewareFn, req);
        expectPass(next);
        expect(req.userId).toBe('anon-user-1');
        expect(req.isAnonymous).toBe(true);
        expect(userFindUnique).toHaveBeenCalledWith({
            where: { anon_id: 'anon-abc' },
            select: { id: true },
        });
    });

    it('fails open (no identity, no error) when anonymous resolution throws', async () => {
        userFindUnique.mockRejectedValue(new Error('db down'));
        const req = makeReq({ headers: { 'x-fresherflow-anon-id': 'anon-abc' } });
        const next = await invoke(optionalAuth as MiddlewareFn, req);
        expectPass(next);
        expect(req.userId).toBeUndefined();
    });

    it('prefers a valid token over the anonymous header', async () => {
        const req = makeReq({
            headers: { ...bearerFor('real-user'), 'x-fresherflow-anon-id': 'anon-abc' },
        });
        const next = await invoke(optionalAuth as MiddlewareFn, req);
        expectPass(next);
        expect(req.userId).toBe('real-user');
        expect(req.isAnonymous).toBe(false);
        expect(userFindUnique).not.toHaveBeenCalled();
    });
});

describe('requireAuth', () => {
    it('passes an ACTIVE account and records the exact Prisma lookup', async () => {
        userFindUnique.mockResolvedValue(activeAccount);
        const req = makeReq({ headers: bearerFor('user-1') });
        const next = await invoke(requireAuth as MiddlewareFn, req);
        expectPass(next);
        expect(req.userId).toBe('user-1');
        expect(req.isAnonymous).toBe(false);
        expect(userFindUnique).toHaveBeenCalledWith({
            where: { id: 'user-1' },
            select: { status: true, trustLevel: true },
        });
    });

    it('rejects a request with no credentials at all (401, no DB hit)', async () => {
        const req = makeReq();
        const next = await invoke(requireAuth as MiddlewareFn, req);
        expectError(next, 401, 'Authentication required');
        expect(userFindUnique).not.toHaveBeenCalled();
        expect(req.userId).toBeUndefined();
    });

    it('treats a garbage bearer as unauthenticated (verify returns null)', async () => {
        const req = makeReq({ headers: { authorization: 'Bearer garbage' } });
        const next = await invoke(requireAuth as MiddlewareFn, req);
        expectError(next, 401, 'Authentication required');
        // MCP_PUBLIC_URL is unset here, so the MCP fallback must not run.
        expect(mcpVerify).not.toHaveBeenCalled();
    });

    it('rejects a valid token whose account row was deleted (401 Account not found)', async () => {
        userFindUnique.mockResolvedValue(null);
        const req = makeReq({ headers: bearerFor('ghost') });
        const next = await invoke(requireAuth as MiddlewareFn, req);
        expectError(next, 401, 'Account not found');
        expect(req.userId).toBeUndefined();
    });

    it('rejects a suspended account even with a valid token (403)', async () => {
        userFindUnique.mockResolvedValue({ status: 'SUSPENDED', trustLevel: 'VERIFIED' });
        const req = makeReq({ headers: bearerFor('user-1') });
        const next = await invoke(requireAuth as MiddlewareFn, req);
        expectError(next, 403, 'Account suspended. Contact support.');
        expect(req.userId).toBeUndefined();
    });

    it('rejects a BANNED trust level even when status is ACTIVE (403)', async () => {
        userFindUnique.mockResolvedValue({ status: 'ACTIVE', trustLevel: 'BANNED' });
        const req = makeReq({ headers: bearerFor('user-1') });
        const next = await invoke(requireAuth as MiddlewareFn, req);
        expectError(next, 403, 'Account suspended. Contact support.');
        expect(req.userId).toBeUndefined();
    });

    it('fails closed with 503 when the account-status lookup throws', async () => {
        userFindUnique.mockRejectedValue(new Error('db down'));
        const req = makeReq({ headers: bearerFor('user-1') });
        const next = await invoke(requireAuth as MiddlewareFn, req);
        expectError(next, 503, 'Unable to verify account status. Please retry.');
        // A DB outage must not silently authenticate the caller.
        expect(req.userId).toBeUndefined();
    });

    it('falls back to the anonymous header identity when no token is present', async () => {
        userFindUnique.mockResolvedValue({ id: 'anon-user-7' });
        const req = makeReq({ headers: { 'x-fresherflow-anon-id': 'anon-xyz' } });
        const next = await invoke(requireAuth as MiddlewareFn, req);
        expectPass(next);
        expect(req.userId).toBe('anon-user-7');
        expect(req.isAnonymous).toBe(true);
    });

    it('lets a valid cookie token win over a garbage bearer header', async () => {
        userFindUnique.mockResolvedValue(activeAccount);
        const req = makeReq({
            headers: { authorization: 'Bearer garbage' },
            cookies: { accessToken: generateAccessToken('cookie-user') },
        });
        const next = await invoke(requireAuth as MiddlewareFn, req);
        expectPass(next);
        expect(req.userId).toBe('cookie-user');
        // Cookie wins, so the MCP bearer path (token === bearerToken) never runs.
        expect(mcpVerify).not.toHaveBeenCalled();
    });

    it('accepts an opaque MCP bearer via the resource-bound token_table check', async () => {
        process.env.MCP_PUBLIC_URL = 'https://mcp.test';
        mcpVerify.mockResolvedValue({ userId: 'mcp-user-1' });
        userFindUnique.mockResolvedValue(activeAccount);
        const req = makeReq({ headers: { authorization: 'Bearer opaque-mcp-token' } });
        const next = await invoke(requireAuth as MiddlewareFn, req);
        expectPass(next);
        expect(req.userId).toBe('mcp-user-1');
        expect(mcpVerify).toHaveBeenCalledWith('opaque-mcp-token', 'https://mcp.test/mcp');
    });

    it('rejects an opaque bearer the MCP verifier turns away (401)', async () => {
        process.env.MCP_PUBLIC_URL = 'https://mcp.test';
        mcpVerify.mockResolvedValue(null);
        const req = makeReq({ headers: { authorization: 'Bearer opaque-mcp-token' } });
        const next = await invoke(requireAuth as MiddlewareFn, req);
        expectError(next, 401, 'Authentication required');
        expect(req.userId).toBeUndefined();
    });

    it('falls through to 401 (not a 500) when the MCP verifier throws', async () => {
        process.env.MCP_PUBLIC_URL = 'https://mcp.test';
        mcpVerify.mockRejectedValue(new Error('oauth service down'));
        const req = makeReq({ headers: { authorization: 'Bearer opaque-mcp-token' } });
        const next = await invoke(requireAuth as MiddlewareFn, req);
        expectError(next, 401, 'Authentication required');
    });
});

describe('requireVerifiedAuth', () => {
    it('blocks an anonymous identity with 401 Verified account required', async () => {
        // requireVerifiedAuth re-runs requireAuth, which resolves the anon
        // header to an anonymous identity; the wrapper must then reject it.
        userFindUnique.mockResolvedValue({ id: 'anon-user-3' });
        const req = makeReq({ headers: { 'x-fresherflow-anon-id': 'anon-3' } });
        const next = await invoke(requireVerifiedAuth as unknown as MiddlewareFn, req);
        expectError(next, 401, 'Verified account required');
    });

    it('passes a fully authenticated active user', async () => {
        userFindUnique.mockResolvedValue(activeAccount);
        const req = makeReq({ headers: bearerFor('user-2') });
        const next = await invoke(requireVerifiedAuth as unknown as MiddlewareFn, req);
        expectPass(next);
        expect(req.userId).toBe('user-2');
        expect(req.isAnonymous).toBe(false);
    });

    it('propagates the underlying requireAuth error unchanged', async () => {
        const req = makeReq();
        const next = await invoke(requireVerifiedAuth as unknown as MiddlewareFn, req);
        expectError(next, 401, 'Authentication required');
    });
});

describe('requireAdmin', () => {
    it('rejects a request with no admin token (401, no DB hit)', async () => {
        const req = makeReq();
        const next = await invoke(requireAdmin as MiddlewareFn, req);
        expectError(next, 401, 'No admin token provided');
        expect(userFindUnique).not.toHaveBeenCalled();
    });

    it('rejects a garbage admin token (403)', async () => {
        const req = makeReq({ headers: { authorization: 'Bearer garbage' } });
        const next = await invoke(requireAdmin as MiddlewareFn, req);
        expectError(next, 403, 'Invalid admin token');
        expect(req.adminId).toBeUndefined();
    });

    it('passes an existing ACTIVE admin and does not provision a row', async () => {
        userFindUnique.mockResolvedValue({ id: 'admin-1', status: 'ACTIVE', trustLevel: 'VERIFIED' });
        const req = makeReq({ headers: adminBearerFor('admin-1') });
        const next = await invoke(requireAdmin as MiddlewareFn, req);
        expectPass(next);
        expect(req.adminId).toBe('admin-1');
        expect(userCreate).not.toHaveBeenCalled();
    });

    it('auto-provisions a missing admin row with the bootstrap ADMIN shape', async () => {
        userFindUnique.mockResolvedValue(null);
        const req = makeReq({ headers: adminBearerFor('admin-new') });
        const next = await invoke(requireAdmin as MiddlewareFn, req);
        expectPass(next);
        expect(req.adminId).toBe('admin-new');
        expect(userCreate).toHaveBeenCalledTimes(1);
        const data = (userCreate.mock.calls[0]?.[0] as { data: Record<string, unknown> }).data;
        expect(data.id).toBe('admin-new');
        expect(data.email).toBe('admin@test.invalid');
        expect(data.fullName).toBe('Admin User');
        expect(data.role).toBe('ADMIN');
        expect(data.isAnonymous).toBe(false);
        expect(data.referralCode).toMatch(/^ADMIN_[0-9A-F]{6}$/);
        expect(data.profile).toEqual({ create: {} });
    });

    it('rejects a suspended admin account (403) without provisioning', async () => {
        userFindUnique.mockResolvedValue({ id: 'admin-1', status: 'DEACTIVATED', trustLevel: 'VERIFIED' });
        const req = makeReq({ headers: adminBearerFor('admin-1') });
        const next = await invoke(requireAdmin as MiddlewareFn, req);
        expectError(next, 403, 'Account suspended. Contact support.');
        expect(req.adminId).toBeUndefined();
        expect(userCreate).not.toHaveBeenCalled();
    });

    it('returns 503 when the admin lookup throws', async () => {
        userFindUnique.mockRejectedValue(new Error('db down'));
        const req = makeReq({ headers: adminBearerFor('admin-1') });
        const next = await invoke(requireAdmin as MiddlewareFn, req);
        expectError(next, 503, 'Database is temporarily unavailable. Please try again shortly.');
        expect(req.adminId).toBeUndefined();
    });
});

describe('requireStaff', () => {
    it('rejects a request with no credentials (401)', async () => {
        const req = makeReq();
        const next = await invoke(requireStaff as MiddlewareFn, req);
        expectError(next, 401, 'Authentication required');
        expect(userFindUnique).not.toHaveBeenCalled();
    });

    it('passes a valid admin bearer as an admin session', async () => {
        userFindUnique.mockResolvedValue({ id: 'admin-1', status: 'ACTIVE', trustLevel: 'VERIFIED' });
        const req = makeReq({ headers: adminBearerFor('admin-1') });
        const next = await invoke(requireStaff as MiddlewareFn, req);
        expectPass(next);
        expect(req.adminId).toBe('admin-1');
        expect(req.userId).toBeUndefined();
    });

    it('rejects a garbage bearer outright instead of falling through to anonymous (401)', async () => {
        const req = makeReq({
            headers: { authorization: 'Bearer garbage', 'x-fresherflow-anon-id': 'anon-1' },
        });
        const next = await invoke(requireStaff as MiddlewareFn, req);
        expectError(next, 401, 'Invalid or expired token');
        // Staff routes have no anonymous fallback and must not hit the DB for one.
        expect(userFindUnique).not.toHaveBeenCalled();
        expect(req.userId).toBeUndefined();
    });

    it('passes a valid user bearer as a user staff session', async () => {
        userFindUnique.mockResolvedValue({ status: 'ACTIVE', trustLevel: 'VERIFIED', isAnonymous: false });
        const req = makeReq({ headers: bearerFor('staff-user') });
        const next = await invoke(requireStaff as MiddlewareFn, req);
        expectPass(next);
        expect(req.userId).toBe('staff-user');
        expect(req.adminId).toBeUndefined();
        expect(req.isAnonymous).toBe(false);
    });

    it('rejects a valid user token whose account row is gone (404)', async () => {
        userFindUnique.mockResolvedValue(null);
        const req = makeReq({ headers: bearerFor('ghost') });
        const next = await invoke(requireStaff as MiddlewareFn, req);
        expectError(next, 404, 'User not found');
        expect(req.userId).toBeUndefined();
    });

    it('rejects an anonymous account on staff routes (401 Verified account required)', async () => {
        userFindUnique.mockResolvedValue({ status: 'ACTIVE', trustLevel: 'VERIFIED', isAnonymous: true });
        const req = makeReq({ headers: bearerFor('anon-acct') });
        const next = await invoke(requireStaff as MiddlewareFn, req);
        expectError(next, 401, 'Verified account required');
        expect(req.userId).toBeUndefined();
    });

    it('honours a valid user cookie when the bearer header is neither admin nor user', async () => {
        userFindUnique.mockResolvedValue({ status: 'ACTIVE', trustLevel: 'VERIFIED', isAnonymous: false });
        const req = makeReq({
            headers: { authorization: 'Bearer garbage' },
            cookies: { accessToken: generateAccessToken('cookie-staff') },
        });
        const next = await invoke(requireStaff as MiddlewareFn, req);
        expectPass(next);
        expect(req.userId).toBe('cookie-staff');
    });

    it('returns 503 when the staff-user lookup throws', async () => {
        userFindUnique.mockRejectedValue(new Error('db down'));
        const req = makeReq({ headers: bearerFor('staff-user') });
        const next = await invoke(requireStaff as MiddlewareFn, req);
        expectError(next, 503, 'Database is temporarily unavailable. Please try again shortly.');
        expect(req.userId).toBeUndefined();
    });

    it('returns 503 when the admin-session lookup throws', async () => {
        userFindUnique.mockRejectedValue(new Error('db down'));
        const req = makeReq({ headers: adminBearerFor('admin-1') });
        const next = await invoke(requireStaff as MiddlewareFn, req);
        expectError(next, 503, 'Database is temporarily unavailable. Please try again shortly.');
        expect(req.adminId).toBeUndefined();
    });
});

describe('requireInternalApiKey', () => {
    const run = (headers: Record<string, string>) =>
        invoke(requireInternalApiKey as MiddlewareFn, makeReq({ headers }));

    it('passes with the exact configured secret', async () => {
        const next = await run({ 'x-api-key': 'test-internal-secret' });
        expectPass(next);
    });

    it('rejects a missing header (401)', async () => {
        const next = await run({});
        expectError(next, 401, 'Unauthorized: Invalid or missing API Key');
    });

    it('rejects a same-length wrong key (401, timing-safe compare path)', async () => {
        // 'test-internal-secret' is 20 chars; this wrong key is also 20.
        const next = await run({ 'x-api-key': 'test-internal-secreX' });
        expectError(next, 401, 'Unauthorized: Invalid or missing API Key');
    });

    it('rejects a same-string-length key with a different UTF-8 byte length (401, no throw)', async () => {
        // 'test-internal-secret' is 20 JS chars / 20 UTF-8 bytes. Replacing
        // the last char with 'é' (\u00e9) keeps the string length at 20 but
        // makes 21 UTF-8 bytes, which used to make timingSafeEqual throw.
        const key = 'test-internal-secre\u00e9';
        expect(key.length).toBe('test-internal-secret'.length);
        expect(Buffer.byteLength(key)).not.toBe(Buffer.byteLength('test-internal-secret'));
        const next = await run({ 'x-api-key': key });
        expectError(next, 401, 'Unauthorized: Invalid or missing API Key');
    });

    it('rejects a different-length key (401, length precheck)', async () => {
        const next = await run({ 'x-api-key': 'short' });
        expectError(next, 401, 'Unauthorized: Invalid or missing API Key');
    });

    it('fails closed with 503 when the server secret is not configured', async () => {
        delete process.env.INTERNAL_API_SECRET;
        const next = await run({ 'x-api-key': 'test-internal-secret' });
        expectError(next, 503, 'Internal API not configured');
    });

    it('fails closed with 503 when the secret is blank (behaves as unset)', async () => {
        process.env.INTERNAL_API_SECRET = '   ';
        const next = await run({ 'x-api-key': 'anything' });
        expectError(next, 503, 'Internal API not configured');
    });
});

describe('requireModerator (direct, req already populated by requireStaff)', () => {
    it('passes an admin-only session without any grant lookup', async () => {
        const req = makeReq({ adminId: 'admin-1' });
        const next = await invoke(requireModerator as MiddlewareFn, req);
        expectPass(next);
        expect(userAccessRoleFindFirst).not.toHaveBeenCalled();
    });

    it('passes when both ids are set (verified admin session) without any grant lookup', async () => {
        // prod sets req.adminId only after verifyAdminToken succeeds
        // (requireAdmin/requireStaff), so a present adminId always wins,
        // even if stacked middleware also set req.userId.
        const req = makeReq({ adminId: 'admin-1', userId: 'user-1' });
        const next = await invoke(requireModerator as MiddlewareFn, req);
        expectPass(next);
        expect(userAccessRoleFindFirst).not.toHaveBeenCalled();
    });

    it('rejects a request with neither adminId nor userId (401)', async () => {
        const req = makeReq();
        const next = await invoke(requireModerator as MiddlewareFn, req);
        expectError(next, 401, 'Authentication required');
    });

    it('rejects a plain user with no AccessRole grant (403)', async () => {
        userAccessRoleFindFirst.mockResolvedValue(null);
        const req = makeReq({ userId: 'plain-user' });
        const next = await invoke(requireModerator as MiddlewareFn, req);
        expectError(next, 403, 'Forbidden: Moderator access required');
        expect(userAccessRoleFindFirst).toHaveBeenCalledWith({
            where: { userId: 'plain-user' },
            select: { userId: true },
        });
    });

    it('passes a user holding any AccessRole grant', async () => {
        userAccessRoleFindFirst.mockResolvedValue({ userId: 'mod-user' });
        const req = makeReq({ userId: 'mod-user' });
        const next = await invoke(requireModerator as MiddlewareFn, req);
        expectPass(next);
    });

    it('returns 503 when the grant lookup throws', async () => {
        userAccessRoleFindFirst.mockRejectedValue(new Error('db down'));
        const req = makeReq({ userId: 'mod-user' });
        const next = await invoke(requireModerator as MiddlewareFn, req);
        expectError(next, 503, 'Database is temporarily unavailable. Please try again shortly.');
    });
});

describe('requireRole', () => {
    const run = (roles: ('USER' | 'ADMIN')[], req: express.Request) =>
        invoke(requireRole(roles) as unknown as MiddlewareFn, req);

    it('rejects a request with no established identity (401)', async () => {
        const next = await run(['ADMIN'], makeReq());
        expectError(next, 401, 'Authentication required');
        expect(userFindUnique).not.toHaveBeenCalled();
    });

    it('rejects when the identity has no user row (404)', async () => {
        userFindUnique.mockResolvedValue(null);
        const next = await run(['USER'], makeReq({ userId: 'ghost' }));
        expectError(next, 404, 'User not found');
    });

    it('rejects a USER-role account on an ADMIN-only gate (403)', async () => {
        userFindUnique.mockResolvedValue({ role: 'USER' });
        const next = await run(['ADMIN'], makeReq({ userId: 'user-1' }));
        expectError(next, 403, 'Forbidden: Insufficient permissions');
    });

    it('passes when the stored role is allowed (user session)', async () => {
        userFindUnique.mockResolvedValue({ role: 'USER' });
        const next = await run(['USER', 'ADMIN'], makeReq({ userId: 'user-1' }));
        expectPass(next);
        expect(userFindUnique).toHaveBeenCalledWith({
            where: { id: 'user-1' },
            select: { role: true },
        });
    });

    it('resolves the role through adminId when only an admin session exists', async () => {
        userFindUnique.mockResolvedValue({ role: 'ADMIN' });
        const next = await run(['ADMIN'], makeReq({ adminId: 'admin-1' }));
        expectPass(next);
        expect(userFindUnique).toHaveBeenCalledWith({
            where: { id: 'admin-1' },
            select: { role: true },
        });
    });

    it('returns 503 when the role lookup throws', async () => {
        userFindUnique.mockRejectedValue(new Error('db down'));
        const next = await run(['USER'], makeReq({ userId: 'user-1' }));
        expectError(next, 503, 'Database is temporarily unavailable. Please try again shortly.');
    });
});

describe('requirePermission / getUserPermissions / hasPermission', () => {
    const run = (key: string, req: express.Request) =>
        invoke(requirePermission(key) as unknown as MiddlewareFn, req);

    it('rejects a request with no established identity (401)', async () => {
        const next = await run('opportunity.publish', makeReq());
        expectError(next, 401, 'Authentication required');
        expect(queryRaw).not.toHaveBeenCalled();
    });

    it('passes when the exact permission key is granted', async () => {
        queryRaw.mockResolvedValue([{ key: 'report.resolve' }, { key: 'opportunity.publish' }]);
        const next = await run('opportunity.publish', makeReq({ userId: 'mod-1' }));
        expectPass(next);
    });

    it('rejects when only other permission keys are granted (403)', async () => {
        queryRaw.mockResolvedValue([{ key: 'report.resolve' }]);
        const next = await run('opportunity.publish', makeReq({ userId: 'mod-1' }));
        expectError(next, 403, 'Forbidden: Insufficient permissions');
    });

    it('returns 503 when the permission query throws', async () => {
        queryRaw.mockRejectedValue(new Error('db down'));
        const next = await run('opportunity.publish', makeReq({ userId: 'mod-1' }));
        expectError(next, 503, 'Database is temporarily unavailable. Please try again shortly.');
    });

    it('getUserPermissions maps rows to keys and returns [] for no grants', async () => {
        queryRaw.mockResolvedValue([{ key: 'a.b' }, { key: 'c.d' }]);
        await expect(getUserPermissions('user-1')).resolves.toEqual(['a.b', 'c.d']);
        queryRaw.mockResolvedValue([]);
        await expect(getUserPermissions('user-1')).resolves.toEqual([]);
    });

    it('hasPermission is an exact, case-sensitive key match', async () => {
        queryRaw.mockResolvedValue([{ key: 'Opportunity.Publish' }]);
        await expect(hasPermission('user-1', 'opportunity.publish')).resolves.toBe(false);
        await expect(hasPermission('user-1', 'Opportunity.Publish')).resolves.toBe(true);
    });
});
