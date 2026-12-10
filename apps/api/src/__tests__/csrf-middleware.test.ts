/**
 * Direct unit tests for src/middleware/csrf.ts (csrfGate).
 *
 * This suite is the closest analogue to auth-middleware.test.ts: the
 * middleware is invoked directly with a faked req/next, process.env is set
 * per test (the @fresherflow/utils env proxy re-reads it outside
 * production), and each branch asserts either a bare next() pass or the
 * exact AppError (status + message) handed to next.
 *
 * csrfGate is mounted globally in src/index.ts, yet had 0% line/branch
 * coverage: every supertest suite builds its own mini-app without it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { csrfGate } from '../middleware/csrf';
import { AppError } from '../middleware/errorHandler';

const ENV_KEYS = ['INGESTION_WORKER_TOKEN', 'INTERNAL_API_SECRET', 'ALLOWED_ORIGINS'] as const;
const originalEnv: Record<string, string | undefined> = Object.fromEntries(
    ENV_KEYS.map((k) => [k, process.env[k]]),
);

type NextMock = ReturnType<typeof vi.fn>;

function makeReq(init: {
    method?: string;
    path?: string;
    headers?: Record<string, string>;
    ip?: string;
} = {}): Request {
    const headers = new Map(
        Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]),
    );
    return {
        method: init.method ?? 'POST',
        path: init.path ?? '/api/opportunities',
        ip: init.ip ?? '203.0.113.7',
        // Express's req.header() is case-insensitive; mirror that.
        header: (name: string) => headers.get(name.toLowerCase()),
    } as unknown as Request;
}

function invoke(req: Request): NextMock {
    const next = vi.fn();
    csrfGate(req, {} as unknown as Response, next as unknown as NextFunction);
    expect(next).toHaveBeenCalledTimes(1);
    return next;
}

function expectPass(next: NextMock) {
    expect(next.mock.calls[0]?.[0]).toBeUndefined();
}

function expectCsrfError(next: NextMock, message: string) {
    const err = next.mock.calls[0]?.[0] as AppError;
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(403);
    expect(err.message).toBe(message);
}

const HEADER_GATE_MESSAGE =
    'CSRF Security Violation: Request must originate from the verified web application.';

beforeEach(() => {
    process.env.INGESTION_WORKER_TOKEN = 'ingestion-token-123';
    process.env.INTERNAL_API_SECRET = 'internal-secret-456';
    delete process.env.ALLOWED_ORIGINS;
});

afterEach(() => {
    for (const key of ENV_KEYS) {
        const original = originalEnv[key];
        if (original === undefined) delete process.env[key];
        else process.env[key] = original;
    }
});

describe('csrfGate safe methods', () => {
    it.each(['GET', 'HEAD', 'OPTIONS'])('passes %s with no headers at all', (method) => {
        expectPass(invoke(makeReq({ method })));
    });
});

describe('csrfGate X-Requested-From header gate', () => {
    it('rejects a POST with no X-Requested-From header', () => {
        expectCsrfError(invoke(makeReq()), HEADER_GATE_MESSAGE);
    });

    it('rejects a POST with an unrecognised X-Requested-From identity', () => {
        expectCsrfError(
            invoke(makeReq({ headers: { 'X-Requested-From': 'evil-site' } })),
            HEADER_GATE_MESSAGE,
        );
    });

    it('passes a POST from fresherflow-web with no Origin header', () => {
        expectPass(invoke(makeReq({ headers: { 'X-Requested-From': 'fresherflow-web' } })));
    });

    it('passes a POST from fresherflow-client with no Origin header', () => {
        expectPass(invoke(makeReq({ headers: { 'X-Requested-From': 'fresherflow-client' } })));
    });
});

describe('csrfGate ingestion-worker bypass (path- and secret-scoped)', () => {
    const path = '/api/ingestion/email';

    it('passes with the configured INGESTION_WORKER_TOKEN and no X-Requested-From', () => {
        expectPass(invoke(makeReq({
            path,
            headers: { authorization: 'Bearer ingestion-token-123' },
        })));
    });

    it('rejects a wrong bearer token on the ingestion path', () => {
        expectCsrfError(invoke(makeReq({
            path,
            headers: { authorization: 'Bearer wrong-token' },
        })), HEADER_GATE_MESSAGE);
    });

    it('rejects a wrong token with the same string length but a different UTF-8 byte length, without throwing', () => {
        // 'ingestion-token-12é' is 19 JS chars, like the configured token, but
        // 20 UTF-8 bytes ('é' encodes to 2 bytes): a timingSafeEqual without a
        // byte-length precheck would throw here instead of returning 403.
        expectCsrfError(invoke(makeReq({
            path,
            headers: { authorization: 'Bearer ingestion-token-12é' },
        })), HEADER_GATE_MESSAGE);
    });

    it('rejects the ingestion path with no Authorization header', () => {
        expectCsrfError(invoke(makeReq({ path })), HEADER_GATE_MESSAGE);
    });

    it('rejects a non-Bearer Authorization scheme on the ingestion path', () => {
        expectCsrfError(invoke(makeReq({
            path,
            headers: { authorization: 'Token ingestion-token-123' },
        })), HEADER_GATE_MESSAGE);
    });

    it('does not extend the bypass to other paths holding the same token', () => {
        expectCsrfError(invoke(makeReq({
            path: '/api/ingestion/other',
            headers: { authorization: 'Bearer ingestion-token-123' },
        })), HEADER_GATE_MESSAGE);
    });

    it('rejects when INGESTION_WORKER_TOKEN is not configured, even with a bearer token', () => {
        delete process.env.INGESTION_WORKER_TOKEN;
        expectCsrfError(invoke(makeReq({
            path,
            headers: { authorization: 'Bearer ingestion-token-123' },
        })), HEADER_GATE_MESSAGE);
    });
});

describe('csrfGate machine allowlist (x-api-key)', () => {
    it('passes with the configured INTERNAL_API_SECRET and no X-Requested-From', () => {
        expectPass(invoke(makeReq({ headers: { 'x-api-key': 'internal-secret-456' } })));
    });

    it('rejects a wrong x-api-key of the same length', () => {
        expectCsrfError(
            invoke(makeReq({ headers: { 'x-api-key': 'internal-secret-999' } })),
            HEADER_GATE_MESSAGE,
        );
    });

    it('rejects a wrong-length x-api-key without throwing (timingSafeEqual guard)', () => {
        expectCsrfError(
            invoke(makeReq({ headers: { 'x-api-key': 'short' } })),
            HEADER_GATE_MESSAGE,
        );
    });

    it('rejects any x-api-key when INTERNAL_API_SECRET is not configured', () => {
        delete process.env.INTERNAL_API_SECRET;
        expectCsrfError(
            invoke(makeReq({ headers: { 'x-api-key': 'internal-secret-456' } })),
            HEADER_GATE_MESSAGE,
        );
    });
});

describe('csrfGate OAuth carve-outs', () => {
    it('passes a POST to /oauth/authorize with no custom header (route verifies the HMAC)', () => {
        expectPass(invoke(makeReq({ method: 'POST', path: '/oauth/authorize' })));
    });

    it('does not extend the consent carve-out to PUT /oauth/authorize', () => {
        expectCsrfError(
            invoke(makeReq({ method: 'PUT', path: '/oauth/authorize' })),
            HEADER_GATE_MESSAGE,
        );
    });

    it.each(['/oauth/register', '/oauth/token', '/oauth/revoke'])(
        'passes a POST to %s with no custom header',
        (path) => {
            expectPass(invoke(makeReq({ method: 'POST', path })));
        },
    );

    it('does not extend the machine carve-out to PUT /oauth/token', () => {
        expectCsrfError(
            invoke(makeReq({ method: 'PUT', path: '/oauth/token' })),
            HEADER_GATE_MESSAGE,
        );
    });

    it('does not extend the machine carve-out to /oauth/connections', () => {
        expectCsrfError(
            invoke(makeReq({ method: 'POST', path: '/oauth/connections' })),
            HEADER_GATE_MESSAGE,
        );
    });
});

describe('csrfGate origin validation (with a valid X-Requested-From)', () => {
    const web = { 'X-Requested-From': 'fresherflow-web' };
    const INVALID_ORIGIN = 'CSRF Security Violation: Invalid origin.';
    const INVALID_FORMAT = 'CSRF Security Violation: Invalid origin format.';

    it.each([
        'https://fresherflow.in',
        'https://fresherflow.com',
        'https://app.fresherflow.in',
    ])('passes Origin %s on the default allowlist', (origin) => {
        expectPass(invoke(makeReq({ headers: { ...web, origin } })));
    });

    it.each(['http://localhost:3000', 'http://127.0.0.1:3000'])(
        'passes Origin %s (local loopback defaults)',
        (origin) => {
            expectPass(invoke(makeReq({ headers: { ...web, origin } })));
        },
    );

    it('rejects an Origin from an unlisted host', () => {
        expectCsrfError(
            invoke(makeReq({ headers: { ...web, origin: 'https://evil.example' } })),
            INVALID_ORIGIN,
        );
    });

    it('rejects a lookalike host that merely contains an allowed suffix', () => {
        expectCsrfError(
            invoke(makeReq({ headers: { ...web, origin: 'https://fresherflow.in.evil.example' } })),
            INVALID_ORIGIN,
        );
    });

    it('rejects a malformed Origin with the format message', () => {
        expectCsrfError(
            invoke(makeReq({ headers: { ...web, origin: 'not a url' } })),
            INVALID_FORMAT,
        );
    });

    it('falls back to the Referer header when Origin is absent', () => {
        expectPass(invoke(makeReq({
            headers: { ...web, referer: 'https://fresherflow.in/jobs/123' },
        })));
    });

    it('rejects a Referer from an unlisted host', () => {
        expectCsrfError(
            invoke(makeReq({ headers: { ...web, referer: 'https://evil.example/jobs/123' } })),
            INVALID_ORIGIN,
        );
    });

    it('uses ALLOWED_ORIGINS when configured, replacing the defaults', () => {
        process.env.ALLOWED_ORIGINS = 'api.example.com, other.example.com';

        expectPass(invoke(makeReq({
            headers: { ...web, origin: 'https://api.example.com' },
        })));
        expectCsrfError(
            invoke(makeReq({ headers: { ...web, origin: 'https://fresherflow.in' } })),
            INVALID_ORIGIN,
        );
    });

    it('trims whitespace around ALLOWED_ORIGINS entries', () => {
        process.env.ALLOWED_ORIGINS = '  api.example.com , other.example.com ';

        expectPass(invoke(makeReq({
            headers: { ...web, origin: 'https://other.example.com' },
        })));
    });

    it('falls back to the default hosts when ALLOWED_ORIGINS is empty', () => {
        process.env.ALLOWED_ORIGINS = '';

        expectPass(invoke(makeReq({
            headers: { ...web, origin: 'https://fresherflow.in' },
        })));
    });
});

