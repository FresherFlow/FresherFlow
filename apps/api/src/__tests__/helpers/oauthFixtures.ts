import express from 'express';
import { vi } from 'vitest';

// Shared scaffolding for the OAuth route suites.
//
// oauth-authorize-loop.test.ts and oauth-discovery.test.ts mount the same
// router behind the same express chain, with Prisma faked at the module
// boundary and Redis absent (rate limiters fall back to memory). Each suite
// keeps its own fixture data and assertions; only the wiring lives here.

export interface OAuthPrismaMock {
    oAuthClient: {
        findUnique: ReturnType<typeof vi.fn>;
        create: ReturnType<typeof vi.fn>;
    };
}

/** The one Prisma surface the OAuth routes touch. */
export function createOAuthPrismaMock(): OAuthPrismaMock {
    return {
        oAuthClient: {
            findUnique: vi.fn(),
            create: vi.fn(),
        },
    };
}

/**
 * Pass-through auth middleware: these suites exercise the OAuth handshake,
 * not JWT parsing, so auth failures are not part of their scenarios.
 */
export const oauthAuthMiddlewareMock = {
    requireAuth: (_req: express.Request, _res: express.Response, next: () => void) => next(),
    optionalAuth: (_req: express.Request, _res: express.Response, next: () => void) => next(),
};

/**
 * Shared env defaults. A suite passes the extra URLs it depends on so the
 * difference between suites stays visible at the call site.
 */
export function setOAuthTestEnv(extra: Record<string, string> = {}): void {
    process.env.API_URL = 'http://127.0.0.1:5000';
    process.env.MCP_PUBLIC_URL = 'http://127.0.0.1:8787';
    Object.assign(process.env, extra);
}

export interface OAuthTestModules {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    errorHandler: any;
    resetRateLimitStoreForTests: () => void;
    oauthRoutes: express.Router;
}

let cached: OAuthTestModules | undefined;

/**
 * Imports the app modules after the suite's vi.mock declarations are in place,
 * and caches them: re-importing per case would re-run route setup.
 */
export async function loadOAuthTestModules(): Promise<OAuthTestModules> {
    if (cached) return cached;
    const [ehMod, rlMod, oauthMod] = await Promise.all([
        import('../../middleware/errorHandler'),
        import('../../middleware/rateLimit'),
        import('../../routes/oauth'),
    ]);
    cached = {
        errorHandler: ehMod.errorHandler,
        resetRateLimitStoreForTests: rlMod.resetRateLimitStoreForTests,
        oauthRoutes: oauthMod.default,
    };
    return cached;
}

/** Loads the modules, then clears mock history and the in-memory rate-limit store. */
export async function resetOAuthTestState(): Promise<OAuthTestModules> {
    const modules = await loadOAuthTestModules();
    vi.clearAllMocks();
    modules.resetRateLimitStoreForTests();
    return modules;
}

/** Minimal app: the OAuth router plus the API's real error handler. */
export function buildOAuthApp(modules: OAuthTestModules): express.Application {
    const app = express();
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));
    app.use(modules.oauthRoutes);
    app.use(modules.errorHandler);
    return app;
}