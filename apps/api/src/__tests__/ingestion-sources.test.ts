import { beforeEach, describe, expect, it, vi } from 'vitest';

// Unit tests for ingestion source management (src/application/ingestion/sources.ts).
// This module is the SSRF/validation gate between an admin-supplied endpoint
// and the connectors that fetch it, and it owns the create defaults, the
// merged-revalidation rule for partial updates, and the due-source filter the
// scheduler consumes. Only the Prisma boundary is mocked (the
// ingestionSource delegate); the real assertSafeEndpoint guard runs, so the
// endpoint cases below assert its actual messages. Limits pinned here are the
// module's documented constants: name 1-120 chars, endpoint 1-1000 chars,
// runFrequencyMinutes an integer in [5, 10080].

const prismaMock = vi.hoisted(() => ({
    ingestionSource: {
        create: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        deleteMany: vi.fn(),
    },
}));

vi.mock('../infrastructure/database/prisma', () => ({
    default: prismaMock,
    prisma: prismaMock,
}));

import {
    createSource,
    deleteSource,
    getSource,
    listDueSources,
    listSources,
    setSourceEnabled,
    SourceValidationError,
    updateSource,
    type SourceInput,
} from '../application/ingestion/sources';
import { UnsafeEndpointError } from '../application/ingestion/safeFetch';

function validInput(overrides: Partial<SourceInput> = {}): SourceInput {
    return {
        name: 'Acme jobs feed',
        sourceType: 'JSON_FEED',
        endpoint: 'https://acme.example/jobs.json',
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.ingestionSource.create.mockImplementation(async (args: { data: unknown }) => ({
        id: 'src-1',
        ...(args.data as Record<string, unknown>),
    }));
});

describe('createSource', () => {
    it('creates a source with the documented defaults and trimmed fields', async () => {
        const created = await createSource(
            validInput({ name: '  Acme jobs feed  ', endpoint: '  https://acme.example/jobs.json  ' }),
        );

        expect(prismaMock.ingestionSource.create).toHaveBeenCalledWith({
            data: {
                name: 'Acme jobs feed',
                sourceType: 'JSON_FEED',
                endpoint: 'https://acme.example/jobs.json',
                enabled: true,
                runFrequencyMinutes: 60,
                defaultCategory: 'EMPLOYMENT',
                createdByUserId: null,
            },
        });
        expect(created.enabled).toBe(true);
        expect(created.runFrequencyMinutes).toBe(60);
    });

    it('keeps explicitly supplied optional fields', async () => {
        await createSource(
            validInput({
                sourceType: 'GREENHOUSE',
                enabled: false,
                runFrequencyMinutes: 15,
                defaultCategory: 'SCHOLARSHIP',
                createdByUserId: 'admin-1',
            }),
        );

        expect(prismaMock.ingestionSource.create).toHaveBeenCalledWith({
            data: {
                name: 'Acme jobs feed',
                sourceType: 'GREENHOUSE',
                endpoint: 'https://acme.example/jobs.json',
                enabled: false,
                runFrequencyMinutes: 15,
                defaultCategory: 'SCHOLARSHIP',
                createdByUserId: 'admin-1',
            },
        });
    });

    it('rejects an empty or whitespace-only name', async () => {
        await expect(createSource(validInput({ name: '   ' }))).rejects.toThrow(
            new SourceValidationError('name must be 1-120 characters'),
        );
        expect(prismaMock.ingestionSource.create).not.toHaveBeenCalled();
    });

    it('rejects a 121-character name but accepts exactly 120', async () => {
        await expect(createSource(validInput({ name: 'a'.repeat(121) }))).rejects.toThrow(
            'name must be 1-120 characters',
        );

        const name120 = 'a'.repeat(120);
        await createSource(validInput({ name: name120 }));
        expect(prismaMock.ingestionSource.create).toHaveBeenCalledWith(
            expect.objectContaining({ data: expect.objectContaining({ name: name120 }) }),
        );
    });

    it('rejects a missing or unsupported sourceType', async () => {
        await expect(
            createSource(validInput({ sourceType: undefined as unknown as SourceInput['sourceType'] })),
        ).rejects.toThrow('sourceType is not supported');
        await expect(
            createSource(validInput({ sourceType: 'RSS' as unknown as SourceInput['sourceType'] })),
        ).rejects.toThrow('sourceType is not supported');
        expect(prismaMock.ingestionSource.create).not.toHaveBeenCalled();
    });

    it('rejects an empty endpoint and one over 1000 characters', async () => {
        await expect(createSource(validInput({ endpoint: '  ' }))).rejects.toThrow(
            'endpoint must be 1-1000 characters',
        );
        await expect(
            createSource(validInput({ endpoint: 'https://acme.example/' + 'a'.repeat(980) })),
        ).rejects.toThrow('endpoint must be 1-1000 characters');
        expect(prismaMock.ingestionSource.create).not.toHaveBeenCalled();
    });

    it('accepts an endpoint of exactly 1000 characters', async () => {
        const endpoint = 'https://acme.example/' + 'a'.repeat(979);
        expect(endpoint).toHaveLength(1000);

        await createSource(validInput({ endpoint }));

        expect(prismaMock.ingestionSource.create).toHaveBeenCalledWith(
            expect.objectContaining({ data: expect.objectContaining({ endpoint }) }),
        );
    });

    it('checks the name before the sourceType and endpoint', async () => {
        await expect(
            createSource(
                validInput({
                    name: '',
                    sourceType: 'RSS' as unknown as SourceInput['sourceType'],
                    endpoint: '',
                }),
            ),
        ).rejects.toThrow('name must be 1-120 characters');
    });
});

describe('createSource endpoint SSRF gate (real assertSafeEndpoint)', () => {
    const unsafeEndpoints: Array<[string, string]> = [
        ['not-a-valid-url', 'Ingestion endpoint is not a valid absolute URL'],
        ['http://acme.example/jobs.json', 'Ingestion endpoint must use https'],
        ['ftp://acme.example/jobs.json', 'Ingestion endpoint must use http or https'],
        ['https://10.0.0.5/jobs.json', 'Ingestion endpoint resolves to a private or reserved address'],
        ['https://169.254.169.254/latest/meta-data', 'Ingestion endpoint resolves to a private or reserved address'],
        ['https://localhost/jobs.json', 'Ingestion endpoint resolves to a blocked host'],
        ['https://jobs.internal/jobs.json', 'Ingestion endpoint resolves to a blocked host'],
        ['https://user:secret@acme.example/jobs.json', 'Ingestion endpoint must not contain credentials'],
    ];

    for (const [endpoint, message] of unsafeEndpoints) {
        it('rejects ' + endpoint + ' as a SourceValidationError', async () => {
            const error = await createSource(validInput({ endpoint })).catch((e: unknown) => e);

            expect(error).toBeInstanceOf(SourceValidationError);
            expect(error).not.toBeInstanceOf(UnsafeEndpointError);
            expect((error as Error).message).toBe(message);
            expect(prismaMock.ingestionSource.create).not.toHaveBeenCalled();
        });
    }

    it('propagates unexpected guard errors instead of converting them', async () => {
        // assertSafeEndpoint only raises UnsafeEndpointError for URL problems;
        // anything else (here: env validation failing on the http branch's
        // NODE_ENV read) must propagate unchanged, not become a validation error.
        const originalNodeEnv = process.env.NODE_ENV;
        process.env.NODE_ENV = 'bogus-env';
        try {
            const error = await createSource(validInput({ endpoint: 'http://acme.example/jobs.json' })).catch(
                (e: unknown) => e,
            );

            expect(error).not.toBeInstanceOf(SourceValidationError);
            expect((error as Error).message).toBe('Invalid environment variables');
            expect(prismaMock.ingestionSource.create).not.toHaveBeenCalled();
        } finally {
            if (originalNodeEnv === undefined) {
                delete process.env.NODE_ENV;
            } else {
                process.env.NODE_ENV = originalNodeEnv;
            }
        }
    });
});

describe('createSource runFrequencyMinutes bounds', () => {
    for (const frequency of [0, 4, 60.5, 10_081]) {
        it('rejects runFrequencyMinutes ' + frequency, async () => {
            await expect(createSource(validInput({ runFrequencyMinutes: frequency }))).rejects.toThrow(
                'runFrequencyMinutes must be an integer between 5 and 10080',
            );
            expect(prismaMock.ingestionSource.create).not.toHaveBeenCalled();
        });
    }

    for (const frequency of [5, 10_080]) {
        it('accepts the boundary runFrequencyMinutes ' + frequency, async () => {
            await createSource(validInput({ runFrequencyMinutes: frequency }));

            expect(prismaMock.ingestionSource.create).toHaveBeenCalledWith(
                expect.objectContaining({ data: expect.objectContaining({ runFrequencyMinutes: frequency }) }),
            );
        });
    }
});
describe('updateSource', () => {
    const existing = { id: 'src-1' };
    const current = {
        id: 'src-1',
        name: 'Acme jobs feed',
        sourceType: 'JSON_FEED',
        endpoint: 'https://acme.example/jobs.json',
        runFrequencyMinutes: 60,
    };

    beforeEach(() => {
        prismaMock.ingestionSource.update.mockImplementation(async (args: { where: { id: string }; data: Record<string, unknown> }) => ({
            id: args.where.id,
            ...args.data,
        }));
    });

    it('returns null for a missing source and never updates', async () => {
        prismaMock.ingestionSource.findUnique.mockResolvedValue(null);

        await expect(updateSource('missing', { enabled: false })).resolves.toBeNull();

        expect(prismaMock.ingestionSource.update).not.toHaveBeenCalled();
        expect(prismaMock.ingestionSource.findUnique).toHaveBeenCalledTimes(1);
    });

    it('applies an enabled-only update without re-validating the stored fields', async () => {
        prismaMock.ingestionSource.findUnique.mockResolvedValue(existing);

        await updateSource('src-1', { enabled: false });

        expect(prismaMock.ingestionSource.findUnique).toHaveBeenCalledTimes(1);
        expect(prismaMock.ingestionSource.update).toHaveBeenCalledWith({
            where: { id: 'src-1' },
            data: { enabled: false },
        });
    });

    it('re-validates a name-only update against the stored endpoint and sourceType', async () => {
        prismaMock.ingestionSource.findUnique
            .mockResolvedValueOnce(existing)
            .mockResolvedValueOnce(current);

        await updateSource('src-1', { name: '  Renamed feed  ' });

        expect(prismaMock.ingestionSource.findUnique).toHaveBeenLastCalledWith({
            where: { id: 'src-1' },
            select: { name: true, sourceType: true, endpoint: true, runFrequencyMinutes: true },
        });
        expect(prismaMock.ingestionSource.update).toHaveBeenCalledWith({
            where: { id: 'src-1' },
            data: { name: 'Renamed feed' },
        });
    });

    it('rejects an endpoint-only update to a private address', async () => {
        prismaMock.ingestionSource.findUnique
            .mockResolvedValueOnce(existing)
            .mockResolvedValueOnce(current);

        const error = await updateSource('src-1', { endpoint: 'https://192.168.1.10/jobs.json' }).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(SourceValidationError);
        expect((error as Error).message).toBe('Ingestion endpoint resolves to a private or reserved address');
        expect(prismaMock.ingestionSource.update).not.toHaveBeenCalled();
    });

    it('rejects a sourceType-only update to an unsupported type', async () => {
        prismaMock.ingestionSource.findUnique
            .mockResolvedValueOnce(existing)
            .mockResolvedValueOnce(current);

        await expect(
            updateSource('src-1', { sourceType: 'RSS' as unknown as SourceInput['sourceType'] }),
        ).rejects.toThrow('sourceType is not supported');
        expect(prismaMock.ingestionSource.update).not.toHaveBeenCalled();
    });

    it('maps every updatable field, trims name/endpoint, and ignores createdByUserId', async () => {
        prismaMock.ingestionSource.findUnique
            .mockResolvedValueOnce(existing)
            .mockResolvedValueOnce(current);

        await updateSource('src-1', {
            name: '  New name ',
            sourceType: 'WORKDAY',
            endpoint: ' https://workday.example/feed ',
            enabled: true,
            defaultCategory: 'EVENT',
            runFrequencyMinutes: 30,
            createdByUserId: 'someone-else',
        });

        expect(prismaMock.ingestionSource.update).toHaveBeenCalledWith({
            where: { id: 'src-1' },
            data: {
                name: 'New name',
                sourceType: 'WORKDAY',
                endpoint: 'https://workday.example/feed',
                enabled: true,
                defaultCategory: 'EVENT',
                runFrequencyMinutes: 30,
            },
        });
    });

    it('rejects a frequency-only update below the minimum', async () => {
        // Fix: frequency-only updates now go through merged validation, so an
        // out-of-range frequency is rejected like it is on create.
        prismaMock.ingestionSource.findUnique
            .mockResolvedValueOnce(existing)
            .mockResolvedValueOnce(current);

        await expect(updateSource('src-1', { runFrequencyMinutes: 2 })).rejects.toThrow(
            new SourceValidationError('runFrequencyMinutes must be an integer between 5 and 10080'),
        );
        expect(prismaMock.ingestionSource.update).not.toHaveBeenCalled();
    });

    it('returns null when the row vanishes between lookups', async () => {
        // Fix: when the second lookup finds no row, updateSource returns null
        // (like a missing id) instead of validating undefined fallbacks and
        // reporting a misleading sourceType error.
        prismaMock.ingestionSource.findUnique
            .mockResolvedValueOnce(existing)
            .mockResolvedValueOnce(null);

        await expect(updateSource('src-1', { name: 'Renamed' })).resolves.toBeNull();
        expect(prismaMock.ingestionSource.update).not.toHaveBeenCalled();
    });
});
describe('setSourceEnabled and deleteSource', () => {
    it('returns true when setSourceEnabled flips one row', async () => {
        prismaMock.ingestionSource.updateMany.mockResolvedValue({ count: 1 });

        await expect(setSourceEnabled('src-1', false)).resolves.toBe(true);

        expect(prismaMock.ingestionSource.updateMany).toHaveBeenCalledWith({
            where: { id: 'src-1' },
            data: { enabled: false },
        });
    });

    it('returns false when setSourceEnabled matches no row', async () => {
        prismaMock.ingestionSource.updateMany.mockResolvedValue({ count: 0 });

        await expect(setSourceEnabled('missing', true)).resolves.toBe(false);
    });

    it('returns true when deleteSource removes one row and false when it removes none', async () => {
        prismaMock.ingestionSource.deleteMany.mockResolvedValue({ count: 1 });
        await expect(deleteSource('src-1')).resolves.toBe(true);
        expect(prismaMock.ingestionSource.deleteMany).toHaveBeenCalledWith({ where: { id: 'src-1' } });

        prismaMock.ingestionSource.deleteMany.mockResolvedValue({ count: 0 });
        await expect(deleteSource('missing')).resolves.toBe(false);
    });
});

describe('listSources and getSource', () => {
    it('lists all sources name-ordered with no where clause by default', async () => {
        const rows = [{ id: 'src-2', name: 'Beta' }, { id: 'src-1', name: 'Acme' }];
        prismaMock.ingestionSource.findMany.mockResolvedValue(rows);

        await expect(listSources()).resolves.toBe(rows);

        expect(prismaMock.ingestionSource.findMany).toHaveBeenCalledWith({
            where: undefined,
            orderBy: { name: 'asc' },
        });
    });

    it('restricts to enabled sources when enabledOnly is set', async () => {
        prismaMock.ingestionSource.findMany.mockResolvedValue([]);

        await listSources({ enabledOnly: true });

        expect(prismaMock.ingestionSource.findMany).toHaveBeenCalledWith({
            where: { enabled: true },
            orderBy: { name: 'asc' },
        });
    });

    it('returns the row for getSource and null when absent', async () => {
        const row = { id: 'src-1', name: 'Acme jobs feed' };
        prismaMock.ingestionSource.findUnique.mockResolvedValueOnce(row);
        await expect(getSource('src-1')).resolves.toBe(row);
        expect(prismaMock.ingestionSource.findUnique).toHaveBeenCalledWith({ where: { id: 'src-1' } });

        prismaMock.ingestionSource.findUnique.mockResolvedValueOnce(null);
        await expect(getSource('missing')).resolves.toBeNull();
    });
});

describe('listDueSources', () => {
    const NOW = new Date('2026-01-15T12:00:00.000Z');
    const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);

    function dueRow(overrides: Record<string, unknown>) {
        return {
            id: 'src-1',
            name: 'Feed',
            sourceType: 'JSON_FEED',
            endpoint: 'https://acme.example/jobs.json',
            defaultCategory: 'EMPLOYMENT',
            runFrequencyMinutes: 60,
            lastRunAt: null,
            ...overrides,
        };
    }

    it('returns enabled sources with the scheduler select shape', async () => {
        prismaMock.ingestionSource.findMany.mockResolvedValue([]);

        await expect(listDueSources(NOW)).resolves.toEqual([]);

        expect(prismaMock.ingestionSource.findMany).toHaveBeenCalledWith({
            where: { enabled: true },
            select: {
                id: true,
                name: true,
                sourceType: true,
                endpoint: true,
                defaultCategory: true,
                runFrequencyMinutes: true,
                lastRunAt: true,
            },
        });
    });

    it('treats never-run and exactly-due sources as due, and future dues as not due', async () => {
        prismaMock.ingestionSource.findMany.mockResolvedValue([
            dueRow({ id: 'never-run', lastRunAt: null, runFrequencyMinutes: 60 }),
            dueRow({ id: 'exactly-due', lastRunAt: minutesAgo(60), runFrequencyMinutes: 60 }),
            dueRow({ id: 'one-minute-early', lastRunAt: minutesAgo(59), runFrequencyMinutes: 60 }),
            dueRow({ id: 'overdue-fast', lastRunAt: minutesAgo(30), runFrequencyMinutes: 15 }),
            dueRow({ id: 'early-fast', lastRunAt: minutesAgo(10), runFrequencyMinutes: 15 }),
        ]);

        const due = await listDueSources(NOW);

        expect(due.map((s) => s.id)).toEqual(['never-run', 'exactly-due', 'overdue-fast']);
    });
    it('defaults to the current time when no now is supplied', async () => {
        prismaMock.ingestionSource.findMany.mockResolvedValue([
            dueRow({ id: 'never-run', lastRunAt: null }),
            dueRow({ id: 'just-ran', lastRunAt: new Date() }),
        ]);

        const due = await listDueSources();

        expect(due.map((s) => s.id)).toEqual(['never-run']);
    });
});



