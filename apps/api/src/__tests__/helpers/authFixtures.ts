import express from 'express';
import cookieParser from 'cookie-parser';
import { vi } from 'vitest';

// Shared module fakes for the auth route suites.
//
// auth-mfa.test.ts and auth-session.test.ts both mount real auth routers with
// the same service boundaries faked. Their Prisma surfaces differ (2FA and
// passkeys vs sessions), so each suite keeps its own prismaMock; only the
// identical service mocks, app shell and refresh-token fixture live here.

export const authServiceMock = {
    AuthService: {
        generateOtp: vi.fn(() => '123456'),
        verifyOtp: vi.fn(),
        verifyGoogleIdToken: vi.fn(),
        handshake: vi.fn(),
    },
};

export const emailServiceMock = {
    EmailService: {
        sendOtp: vi.fn(),
    },
};

export const firebaseMock = {
    getFirebaseAuth: vi.fn().mockReturnValue({
        createCustomToken: vi.fn().mockResolvedValue('mocked-firebase-custom-token'),
        verifyIdToken: vi.fn(),
    }),
    getFirebaseApp: vi.fn().mockReturnValue({}),
};

/**
 * App shell shared by both suites: cookies, JSON and the same error envelope.
 * The caller mounts its routes through `mount`, before the error handler.
 */
export function buildAuthTestApp(mount: (app: express.Application) => void): express.Application {
    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    mount(app);
    app.use((err: Error & { statusCode?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
        res.status(err.statusCode || 500).json({ error: { message: err.message } });
    });
    return app;
}

/** Both suites echo the created refresh-token row back from its input. */
export const refreshTokenCreate = async (args: { data: Record<string, unknown> }) => ({
    id: 'rt-1',
    ...args.data,
});