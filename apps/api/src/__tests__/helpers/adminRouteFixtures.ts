import express, { Request, Response, NextFunction } from 'express';

// Shared scaffolding for the admin authorization suites.
//
// moderator-permissions.test.ts and require-moderator.test.ts both run real
// admin routers against an in-memory account table and the same express error
// envelope. Each suite keeps its own Prisma mock and account shape; only the
// store mechanics and app shell live here.

export interface AccountStore<T extends { id: string }> {
    accounts: Map<string, T>;
    account: (id: string, patch?: Partial<T>) => T;
}

/**
 * In-memory account table. `base` is the suite's default account state, so
 * fields that differ between suites stay visible at the call site.
 */
export function createAccountStore<T extends { id: string }>(
    base: (id: string) => T,
): AccountStore<T> {
    const accounts = new Map<string, T>();

    function account(id: string, patch?: Partial<T>): T {
        const next = { ...base(id), ...patch };
        accounts.set(id, next);
        return next;
    }

    return { accounts, account };
}

/** Admin app shell: JSON body parsing plus the API's error envelope. */
export function buildAdminTestApp(
    mount: (app: express.Application) => void,
): express.Application {
    const app = express();
    app.use(express.json());
    mount(app);
    app.use((err: Error & { statusCode?: number }, _req: Request, res: Response, _next: NextFunction) => {
        res.status(err.statusCode || 500).json({ error: { message: err.message, statusCode: err.statusCode || 500 } });
    });
    return app;
}