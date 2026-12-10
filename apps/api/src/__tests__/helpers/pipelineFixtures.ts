import { vi } from 'vitest';

// Shared Prisma fake for the Phase 12 ATS / Hiring Pipeline test suites.
//
// Both pipeline-routes.test.ts (HTTP) and pipeline.service.test.ts (unit) run
// against the same in-memory row bags, so the matcher, mock factory and reset
// live here once. Each suite keeps its own seeding and fixtures local.
//
// WHY the matcher is the richer of the two originals: the service reads through
// `OR`/`AND` clauses and compound unique keys, while the route suite only needs
// equality. The superset is behaviourally compatible with both.

export type Row = Record<string, unknown>;
export type Where = Record<string, unknown> | undefined;
export type Args = {
    where?: Where;
    data?: Row;
    orderBy?: unknown;
    select?: unknown;
    include?: unknown;
    skip?: unknown;
    take?: unknown;
};

export type ModelName =
    | 'organizationMembership'
    | 'hiringPipeline'
    | 'recruitmentStage'
    | 'opportunityApplication'
    | 'opportunity'
    | 'user';

export const MODELS: ModelName[] = [
    'organizationMembership',
    'hiringPipeline',
    'recruitmentStage',
    'opportunityApplication',
    'opportunity',
    'user',
];

/** Row bag per model; wiped by resetPrismaMock so no fixture leaks between blocks. */
export const db: Record<ModelName, Row[]> = MODELS.reduce(
    (acc, name) => ({ ...acc, [name]: [] }),
    {} as Record<ModelName, Row[]>,
);

let seq = 0;
export const nextId = (prefix: string): string => `${prefix}-${(seq += 1)}`;

/**
 * Minimal Prisma `where` matcher: equality plus the operators the code under
 * test realistically uses. Enough to assert behaviour without pinning the exact
 * query object the implementation builds. An unrecognised operator shape
 * returns false on purpose, so a surprising query surfaces as a real failure
 * instead of a silent pass.
 */
export function matches(row: Row, where: Where): boolean {
    if (!where) return true;
    for (const [key, expected] of Object.entries(where)) {
        // `OR` is a top-level boolean combinator, not a column comparison, and
        // the board query relies on it. Handled before the generic object branch
        // so it is not mistaken for an operator object.
        if (key === 'OR' && Array.isArray(expected)) {
            if (!expected.some((clause) => matches(row, clause as Where))) return false;
            continue;
        }
        if (key === 'AND' && Array.isArray(expected)) {
            if (!expected.every((clause) => matches(row, clause as Where))) return false;
            continue;
        }
        // Compound unique keys arrive nested, e.g. an upsert on
        // `where: { userId_opportunityId: { userId, opportunityId } }`. Flatten so
        // the columns are compared individually instead of against a missing
        // `userId_opportunityId` property.
        const isOperatorObject =
            expected &&
            typeof expected === 'object' &&
            !Array.isArray(expected) &&
            ['in', 'notIn', 'not', 'contains', 'equals'].some((op) => op in (expected as object));
        if (expected && typeof expected === 'object' && !Array.isArray(expected) && !isOperatorObject) {
            if (!matches(row, expected as Where)) return false;
            continue;
        }
        const actual = row[key];
        if (expected === null) {
            if (actual !== null && actual !== undefined) return false;
            continue;
        }
        if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
            const op = expected as Record<string, unknown>;
            if ('in' in op) {
                if (!Array.isArray(op.in) || !op.in.includes(actual)) return false;
                continue;
            }
            if ('notIn' in op) {
                if (Array.isArray(op.notIn) && op.notIn.includes(actual)) return false;
                continue;
            }
            if ('not' in op) {
                if (matches(row, { [key]: op.not })) return false;
                continue;
            }
            if ('contains' in op) {
                if (!String(actual ?? '').toLowerCase().includes(String(op.contains).toLowerCase())) return false;
                continue;
            }
            return false;
        }
        if (actual !== expected) return false;
    }
    return true;
}

function compare(a: Row, b: Row, spec?: unknown): number {
    if (!spec) return 0;
    for (const entry of (Array.isArray(spec) ? spec : [spec]) as Array<Record<string, 'asc' | 'desc'>>) {
        for (const [key, dir] of Object.entries(entry)) {
            if (a[key] === b[key]) continue;
            const cmp = (a[key] as number) < (b[key] as number) ? -1 : 1;
            return dir === 'desc' ? -cmp : cmp;
        }
    }
    return 0;
}

/**
 * Hydrates a row for an `include`/`select` request.
 *
 * WHY the mock needs this: the service reads `pipeline.stages` and
 * `application.currentStage`, which Prisma materialises from `include`. Without
 * it those properties are `undefined` and the test fails on the mock rather
 * than on the behaviour under test. Only the relations the service actually
 * traverses are resolved; anything else is returned untouched.
 */
function hydrate(row: Row | null, args: Args): Row | null {
    if (!row) return null;
    const include = args.include as Record<string, any> | undefined;
    if (!include) return row;

    const out: Row = { ...row };
    if (include.stages) {
        out.stages = db.recruitmentStage
            .filter((s) => s.pipelineId === row.id)
            .sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0));
    }
    if (include.currentStage) {
        out.currentStage = row.currentStageId
            ? db.recruitmentStage.find((s) => s.id === row.currentStageId) ?? null
            : null;
    }
    if (include.user) {
        out.user = db.user.find((u) => u.id === row.userId) ?? null;
    }
    if (include.opportunity) {
        out.opportunity = db.opportunity.find((o) => o.id === row.opportunityId) ?? null;
    }
    return out;
}

/** Applies Prisma's `skip`/`take` window, which the service relies on for paging. */
function applyWindow<T>(rows: T[], args: Args): T[] {
    const skip = Number(args.skip ?? 0);
    const take = args.take === undefined ? undefined : Number(args.take);
    const sliced = rows.slice(skip);
    return take === undefined ? sliced : sliced.slice(0, take);
}

export interface MockModel {
    findMany: ReturnType<typeof vi.fn>;
    findFirst: ReturnType<typeof vi.fn>;
    findUnique: ReturnType<typeof vi.fn>;
    findUniqueOrThrow: ReturnType<typeof vi.fn>;
    count: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    createMany: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    updateMany: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
    deleteMany: ReturnType<typeof vi.fn>;
    upsert: ReturnType<typeof vi.fn>;
}

export function buildModel(name: ModelName): MockModel {
    const rows = db[name];
    return {
        findMany: vi.fn(async (args: Args = {}) =>
            applyWindow(
                rows.filter((r) => matches(r, args.where)).sort((a, b) => compare(a, b, args.orderBy)),
                args
            ).map((r) => hydrate(r, args))
        ),
        findFirst: vi.fn(async (args: Args = {}) => {
            const found = rows
                .filter((r) => matches(r, args.where))
                .sort((a, b) => compare(a, b, args.orderBy))[0];
            return hydrate(found ?? null, args);
        }),
        findUnique: vi.fn(async (args: Args = {}) =>
            hydrate(rows.find((r) => matches(r, args.where)) ?? null, args)
        ),
        findUniqueOrThrow: vi.fn(async (args: Args = {}) => {
            const row = rows.find((r) => matches(r, args.where));
            if (!row) throw new Error(`MockModel ${name}: no row for ${JSON.stringify(args.where)}`);
            return row;
        }),
        count: vi.fn(async (args: Args = {}) => rows.filter((r) => matches(r, args.where)).length),
        create: vi.fn(async (args: Args) => {
            const data = (args.data ?? {}) as Row;
            // Nested writes. The service creates stages through
            // `hiringPipeline.create({ data: { stages: { create: [...] } } })`
            // rather than a second top-level call, so a mock that ignores the
            // nested key leaves the pipeline with no stages at all. Resolving it
            // here keeps the test asserting on real rows.
            const { stages, ...columns } = data as Row & { stages?: { create: Row[] } };
            const row: Row = { id: nextId(name), ...columns };
            rows.push(row);
            if (stages && typeof stages === 'object') {
                for (const spec of stages.create ?? []) {
                    db.recruitmentStage.push({
                        id: nextId('recruitmentStage'),
                        pipelineId: row.id,
                        ...spec,
                    });
                }
            }
            return row;
        }),
        createMany: vi.fn(async (args: { data: Row[] }) => {
            for (const data of args.data) rows.push({ id: nextId(name), ...data });
            return { count: args.data.length };
        }),
        update: vi.fn(async (args: Args) => {
            const row = rows.find((r) => matches(r, args.where));
            if (!row) return null;
            Object.assign(row, args.data ?? {});
            return row;
        }),
        updateMany: vi.fn(async (args: Args) => {
            let n = 0;
            for (const row of rows) {
                if (!matches(row, args.where)) continue;
                Object.assign(row, args.data ?? {});
                n += 1;
            }
            return { count: n };
        }),
        delete: vi.fn(async (args: Args) => {
            const idx = rows.findIndex((r) => matches(r, args.where));
            return idx === -1 ? null : rows.splice(idx, 1)[0];
        }),
        deleteMany: vi.fn(async (args: Args = {}) => {
            const before = rows.length;
            for (let i = rows.length - 1; i >= 0; i -= 1) {
                if (matches(rows[i], args.where)) rows.splice(i, 1);
            }
            return { count: before - rows.length };
        }),
        // Upsert keyed on the composite unique ([userId, opportunityId]) — what
        // makes candidate application creation idempotent.
        upsert: vi.fn(async (args: { where: Row; create: Row; update?: Row }) => {
            const existing = rows.find((r) => matches(r, args.where));
            if (existing) {
                Object.assign(existing, args.update ?? {});
                return existing;
            }
            const row: Row = { id: nextId(name), ...args.create };
            rows.push(row);
            return row;
        }),
    };
}

export interface PrismaMock extends Record<ModelName, MockModel> {
    $transaction: ReturnType<typeof vi.fn>;
    $queryRaw: ReturnType<typeof vi.fn>;
}

export const prismaMock: PrismaMock = {
    organizationMembership: buildModel('organizationMembership'),
    hiringPipeline: buildModel('hiringPipeline'),
    recruitmentStage: buildModel('recruitmentStage'),
    opportunityApplication: buildModel('opportunityApplication'),
    opportunity: buildModel('opportunity'),
    user: buildModel('user'),
    // Supports both Prisma transaction shapes: interactive `fn(tx)` and the
    // batched `[op, op]` form, so either implementation style still works.
    // The batched form MUST be awaited through Promise.all — returning the array
    // hands the caller an array of pending promises, so destructuring it yields
    // promises where results are expected.
    $transaction: vi.fn(async (arg: unknown) => {
        if (typeof arg === 'function') {
            return (arg as (tx: PrismaMock) => unknown)(prismaMock);
        }
        return Promise.all(arg as unknown[]);
    }),
    $queryRaw: vi.fn(async () => []),
};

/** Wipes every row bag, resets id sequencing and clears all mock call history. */
export function resetPrismaMock(): void {
    for (const name of MODELS) db[name].length = 0;
    seq = 0;
    for (const name of MODELS) {
        for (const fn of Object.values(prismaMock[name])) fn.mockClear();
    }
    prismaMock.$transaction.mockClear();
    prismaMock.$queryRaw.mockClear();
}

// Organization / template identifiers both suites seed against.
export const ORG_A = 'org-a';
export const ORG_B = 'org-b';
export const TEMPLATE_ID = 'pipeline-template';
