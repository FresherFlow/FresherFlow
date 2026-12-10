/**
 * Direct unit tests for src/middleware/mcpAccessToken.ts (mcpSurfaceAuth +
 * resourceMetadataUrl).
 *
 * This middleware gates the internal MCP API surface. Its contract, from the
 * module header, is fail-closed in both directions:
 *
 *   1. A present-but-unusable bearer token is rejected as invalid_token and
 *      must never silently downgrade to the pipeline service key.
 *   2. A verified MCP token whose account was suspended/deactivated after
 *      issuance is refused on every call (403), and a deleted account is 401.
 *   3. With no bearer, the INTERNAL_API_SECRET service key is the only way in;
 *      an unconfigured secret is a 503, not an open door, and the surface
 *      never falls back to anonymous access.
 *
 * Existing suites exercise this middleware only indirectly over HTTP with
 * MCP_PUBLIC_URL unset, so the account re-check, the WWW-Authenticate
 * challenges, the timingSafeEqual guard and the resource-metadata URL
 * validation had 0% coverage. Same style as auth-middleware.test.ts:
 * vi.hoisted Prisma/verifier mocks, faked req/res/next, process.env per test
 * (the @fresherflow/utils env proxy re-reads it outside production).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { logger } from '@fresherflow/utils';

const h = vi.hoisted(() => {
    const userFindUnique = vi.fn();
    const mcpVerify = vi.fn();
    return {
        userFindUnique,
        mcpVerify,
        prismaMock: {
            user: { findUnique: userFindUnique },
        },
    };
});

const { userFindUnique, mcpVerify } = h;

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
}));

vi.mock('../infrastructure/services/platform/mcpOAuth.service', () => ({
    verifyAccessToken: h.mcpVerify,
}));

import { mcpSurfaceAuth, resourceMetadataUrl } from '../middleware/mcpAccessToken';
import { AppError } from '../middleware/errorHandler';

const ENV_KEYS = ['INTERNAL_API_SECRET', 'MCP_PUBLIC_URL'] as const;
const originalEnv: Record<string, string | undefined> = Object.fromEntries(
    ENV_KEYS.map((k) => [k, process.env[k]]),
);

const SECRET = 'internal-secret-456';
const MCP_ORIGIN = 'https://mcp.example.com';
const METADATA_URL = `${MCP_ORIGIN}/.well-known/oauth-protected-resource`;
const SUSPENDED_MESSAGE =
    'This FresherFlow account is not active, so FresherFlow tools are unavailable.';

type NextMock = ReturnType<typeof vi.fn>;

function makeReq(headers: Record<string, string> = {}): Request {
    return { headers } as unknown as Request;
}

function makeRes() {
    const headers = new Map<string, string>();
    const setHeader = vi.fn((name: string, value: string) => {
        headers.set(name, value);
    });
    const res = { setHeader } as unknown as Response;
    return { res, headers, setHeader };
}

async function invoke(req: Request, res: Response): Promise<NextMock> {
    const next = vi.fn();
    await mcpSurfaceAuth(req, res, next as unknown as NextFunction);
    expect(next).toHaveBeenCalledTimes(1);
    return next;
}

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

const bearerReq = (token: string) => makeReq({ authorization: `Bearer ${token}` });

beforeEach(() => {
    vi.clearAllMocks();
    process.env.INTERNAL_API_SECRET = SECRET;
    delete process.env.MCP_PUBLIC_URL;
    userFindUnique.mockResolvedValue(null);
    mcpVerify.mockResolvedValue(null);
    vi.spyOn(logger, 'error').mockImplementation(() => {});
});

afterEach(() => {
    for (const key of ENV_KEYS) {
        const original = originalEnv[key];
        if (original === undefined) delete process.env[key];
        else process.env[key] = original;
    }
    vi.restoreAllMocks();
});

describe('mcpSurfaceAuth bearer path', () => {
    beforeEach(() => {
        process.env.MCP_PUBLIC_URL = MCP_ORIGIN;
    });

    it('passes a verified token for an ACTIVE account and stamps the identity on req', async () => {
        mcpVerify.mockResolvedValue({ userId: 'user-1' });
        userFindUnique.mockResolvedValue({ status: 'ACTIVE' });

        const req = bearerReq('tok-1');
        const { res } = makeRes();
        const next = await invoke(req, res);

        expectPass(next);
        expect(req.userId).toBe('user-1');
        expect(req.isAnonymous).toBe(false);
        // The resource the token was minted for is derived from the configured
        // MCP origin, byte for byte: <origin>/mcp.
        expect(mcpVerify).toHaveBeenCalledWith('tok-1', `${MCP_ORIGIN}/mcp`);
        expect(userFindUnique).toHaveBeenCalledWith({
            where: { id: 'user-1' },
            select: { status: true },
        });
    });

    it.each(['SUSPENDED', 'DEACTIVATED'])(
        'refuses a verified token whose account is %s (403, identity not stamped)',
        async (status) => {
            mcpVerify.mockResolvedValue({ userId: 'user-2' });
            userFindUnique.mockResolvedValue({ status });

            const req = bearerReq('tok-suspended');
            const next = await invoke(req, makeRes().res);

            expectError(next, 403, SUSPENDED_MESSAGE);
            expect(req.userId).toBeUndefined();
            expect(req.isAnonymous).toBeUndefined();
        },
    );

    it('rejects a verified token whose account row no longer exists (401, no challenge header)', async () => {
        mcpVerify.mockResolvedValue({ userId: 'ghost-user' });
        userFindUnique.mockResolvedValue(null);

        const req = bearerReq('tok-ghost');
        const { res, setHeader } = makeRes();
        const next = await invoke(req, res);

        expectError(next, 401, 'Invalid or expired access token');
        expect(req.userId).toBeUndefined();
        expect(setHeader).not.toHaveBeenCalled();
    });

    it('rejects an unverifiable bearer with invalid_token and a resource_metadata challenge', async () => {
        mcpVerify.mockResolvedValue(null);

        const req = bearerReq('tok-bogus');
        const { res, setHeader } = makeRes();
        const next = await invoke(req, res);

        expectError(next, 401, 'Invalid or expired access token');
        expect(setHeader).toHaveBeenCalledTimes(1);
        expect(setHeader).toHaveBeenCalledWith(
            'WWW-Authenticate',
            `Bearer error="invalid_token", resource_metadata="${METADATA_URL}"`,
        );
        // No account lookup for a token that did not verify.
        expect(userFindUnique).not.toHaveBeenCalled();
        expect(req.userId).toBeUndefined();
    });

    it('never downgrades an invalid bearer to the service key, even with a correct x-api-key', async () => {
        mcpVerify.mockResolvedValue(null);

        const req = makeReq({
            authorization: 'Bearer tok-bogus',
            'x-api-key': SECRET,
        });
        const next = await invoke(req, makeRes().res);

        expectError(next, 401, 'Invalid or expired access token');
        expect(req.userId).toBeUndefined();
    });

    it('accepts an uppercase BEARER scheme and trims extra spaces before verifying', async () => {
        mcpVerify.mockResolvedValue({ userId: 'user-3' });
        userFindUnique.mockResolvedValue({ status: 'ACTIVE' });

        const req = makeReq({ authorization: 'BEARER    tok-spaced' });
        const next = await invoke(req, makeRes().res);

        expectPass(next);
        expect(mcpVerify).toHaveBeenCalledWith('tok-spaced', `${MCP_ORIGIN}/mcp`);
        expect(req.userId).toBe('user-3');
    });

    it('passes a verified bearer even when INTERNAL_API_SECRET is not configured', async () => {
        delete process.env.INTERNAL_API_SECRET;
        mcpVerify.mockResolvedValue({ userId: 'user-4' });
        userFindUnique.mockResolvedValue({ status: 'ACTIVE' });

        const req = bearerReq('tok-nosecret');
        const next = await invoke(req, makeRes().res);

        expectPass(next);
        expect(req.userId).toBe('user-4');
    });

    it('treats a whitespace-only bearer as no bearer (401 missing credential, not invalid_token)', async () => {
        const req = makeReq({ authorization: 'Bearer    ' });
        const { res, setHeader } = makeRes();
        const next = await invoke(req, res);

        expectError(next, 401, 'Unauthorized: missing credential');
        expect(mcpVerify).not.toHaveBeenCalled();
        expect(setHeader).toHaveBeenCalledWith(
            'WWW-Authenticate',
            `Bearer resource_metadata="${METADATA_URL}"`,
        );
    });
});

describe('mcpSurfaceAuth bearer with MCP_PUBLIC_URL unset', () => {
    it('does not call the verifier at all and rejects with 401 and no challenge', async () => {
        const req = bearerReq('tok-1');
        const { res, setHeader } = makeRes();
        const next = await invoke(req, res);

        expectError(next, 401, 'Invalid or expired access token');
        expect(mcpVerify).not.toHaveBeenCalled();
        expect(userFindUnique).not.toHaveBeenCalled();
        expect(setHeader).not.toHaveBeenCalled();
        expect(req.userId).toBeUndefined();
    });

    it('does not fall back to a correct service key when the resource is unconfigured', async () => {
        const req = makeReq({
            authorization: 'Bearer tok-1',
            'x-api-key': SECRET,
        });
        const next = await invoke(req, makeRes().res);

        expectError(next, 401, 'Invalid or expired access token');
        expect(req.userId).toBeUndefined();
    });
});

describe('mcpSurfaceAuth service-key path', () => {
    it('passes with the configured INTERNAL_API_SECRET and stamps no user identity', async () => {
        const req = makeReq({ 'x-api-key': SECRET });
        const next = await invoke(req, makeRes().res);

        expectPass(next);
        // Pipeline scripts authenticate as the service, never as a user.
        expect(req.userId).toBeUndefined();
        expect(req.isAnonymous).toBeUndefined();
        expect(mcpVerify).not.toHaveBeenCalled();
        expect(userFindUnique).not.toHaveBeenCalled();
    });

    it('rejects a request with no credentials and advertises resource_metadata', async () => {
        process.env.MCP_PUBLIC_URL = MCP_ORIGIN;

        const { res, setHeader } = makeRes();
        const next = await invoke(makeReq(), res);

        expectError(next, 401, 'Unauthorized: missing credential');
        expect(setHeader).toHaveBeenCalledTimes(1);
        expect(setHeader).toHaveBeenCalledWith(
            'WWW-Authenticate',
            `Bearer resource_metadata="${METADATA_URL}"`,
        );
    });

    it('rejects a request with no credentials and no MCP_PUBLIC_URL without a challenge', async () => {
        const { res, setHeader } = makeRes();
        const next = await invoke(makeReq(), res);

        expectError(next, 401, 'Unauthorized: missing credential');
        expect(setHeader).not.toHaveBeenCalled();
    });

    it('rejects a non-Bearer Authorization scheme as a missing credential', async () => {
        const req = makeReq({ authorization: 'Token abc123' });
        const next = await invoke(req, makeRes().res);

        expectError(next, 401, 'Unauthorized: missing credential');
        expect(mcpVerify).not.toHaveBeenCalled();
    });

    it('rejects a wrong x-api-key of the same length', async () => {
        const req = makeReq({ 'x-api-key': 'internal-secret-999' });
        const next = await invoke(req, makeRes().res);

        expectError(next, 401, 'Unauthorized: Invalid or missing API Key');
        expect(req.userId).toBeUndefined();
    });

    it('rejects a wrong-length x-api-key without throwing (timingSafeEqual guard)', async () => {
        const req = makeReq({ 'x-api-key': 'short' });
        const next = await invoke(req, makeRes().res);

        expectError(next, 401, 'Unauthorized: Invalid or missing API Key');
    });

    it('rejects a key with the same character length but different UTF-8 byte length, without throwing', async () => {
        // SECRET is 19 JS chars; replacing the last char with 'é' keeps 19
        // chars but becomes 20 UTF-8 bytes. A timingSafeEqual without the
        // byte-length precheck would throw instead of returning 401.
        const presented = 'internal-secret-45é';
        expect(presented.length).toBe(SECRET.length);

        const req = makeReq({ 'x-api-key': presented });
        const next = await invoke(req, makeRes().res);

        expectError(next, 401, 'Unauthorized: Invalid or missing API Key');
    });

    it('fails closed with 503 (and logs) when INTERNAL_API_SECRET is not configured', async () => {
        delete process.env.INTERNAL_API_SECRET;

        const req = makeReq({ 'x-api-key': SECRET });
        const next = await invoke(req, makeRes().res);

        expectError(next, 503, 'Internal API not configured');
        expect(logger.error).toHaveBeenCalledWith(
            '[mcpSurfaceAuth] INTERNAL_API_SECRET is not configured on this server.',
        );
        expect(req.userId).toBeUndefined();
    });

    it('returns 503 before the missing-credential check when the secret is unconfigured', async () => {
        delete process.env.INTERNAL_API_SECRET;

        const next = await invoke(makeReq(), makeRes().res);

        expectError(next, 503, 'Internal API not configured');
    });

    it('returns 503 when INTERNAL_API_SECRET is set to an empty string', async () => {
        process.env.INTERNAL_API_SECRET = '';

        const req = makeReq({ 'x-api-key': SECRET });
        const next = await invoke(req, makeRes().res);

        expectError(next, 503, 'Internal API not configured');
    });
});

describe('resourceMetadataUrl', () => {
    it('returns null when MCP_PUBLIC_URL is unset', () => {
        delete process.env.MCP_PUBLIC_URL;
        expect(resourceMetadataUrl()).toBeNull();
    });

    it('returns null when MCP_PUBLIC_URL is whitespace only', () => {
        process.env.MCP_PUBLIC_URL = '   ';
        expect(resourceMetadataUrl()).toBeNull();
    });

    it.each([
        'https://mcp.example.com',
        'https://mcp.example.com/',
    ])('accepts the HTTPS origin %s', (raw) => {
        process.env.MCP_PUBLIC_URL = raw;
        expect(resourceMetadataUrl()).toBe(METADATA_URL);
    });

    it.each([
        'http://localhost:5000',
        'http://127.0.0.1:5000',
        'http://[::1]:5000',
    ])('accepts the loopback HTTP origin %s', (raw) => {
        process.env.MCP_PUBLIC_URL = raw;
        expect(resourceMetadataUrl()).toBe(
            `${new URL(raw).origin}/.well-known/oauth-protected-resource`,
        );
    });

    it.each([
        'http://mcp.example.com',
        'http://localhost.evil.example',
        'https://user:pass@mcp.example.com',
        'https://mcp.example.com/mcp',
        'https://mcp.example.com?redirect=1',
        'https://mcp.example.com#frag',
        'not a url',
    ])('rejects %s', (raw) => {
        process.env.MCP_PUBLIC_URL = raw;
        expect(resourceMetadataUrl()).toBeNull();
    });

    // Kept last: resetModules gives this test a fresh module instance (and a
    // fresh log-once flag) without disturbing the bindings used above.
    it('logs an invalid MCP_PUBLIC_URL only once per process', async () => {
        vi.resetModules();
        const utils = await import('@fresherflow/utils');
        const errorSpy = vi.spyOn(utils.logger, 'error').mockImplementation(() => {});

        process.env.MCP_PUBLIC_URL = 'not a url';
        const fresh = await import('../middleware/mcpAccessToken');

        expect(fresh.resourceMetadataUrl()).toBeNull();
        expect(fresh.resourceMetadataUrl()).toBeNull();
        expect(fresh.resourceMetadataUrl()).toBeNull();

        const invalidLogs = errorSpy.mock.calls.filter(([message]) =>
            String(message).includes('MCP_PUBLIC_URL is invalid'),
        );
        expect(invalidLogs).toHaveLength(1);
    });
});
