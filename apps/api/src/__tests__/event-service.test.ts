import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Direct-service slice of platform/event.service.ts (eventService.track +
 * flush), previously at 0% lines (isolated probe via applyClick.test.ts:
 * 0/30 lines, 0/20 branches, 0/5 functions).
 *
 * Seam: the singleton service observed at its module boundaries — a mocked
 * ioredis client (no real Redis connection is ever opened) and mocked
 * Prisma. The singleton captures env at import time, so each scenario
 * loads a fresh module instance via vi.resetModules.
 *
 * flush() redesign pinned here: events are peeked with LRANGE from the
 * tail, written with createMany, and only then removed with LTRIM. The
 * previous rpop-then-write loop permanently lost the popped batch when
 * the DB write (or a JSON.parse on a poison item) threw.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        platformEvent: {
            create: vi.fn(),
            createMany: vi.fn(),
        },
    };
    const redisMock = {
        lpush: vi.fn(),
        rpop: vi.fn(),
        lrange: vi.fn(),
        ltrim: vi.fn(),
        instances: [] as Array<{ handlers: Record<string, (err: Error) => void> }>,
        shouldThrow: false,
    };
    const loggerMock = {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
    };
    const envMock: Record<string, unknown> = {};
    return { prismaMock, redisMock, loggerMock, envMock };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
    prisma: h.prismaMock,
}));

vi.mock('@fresherflow/utils', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@fresherflow/utils')>();
    return { ...actual, env: h.envMock, logger: h.loggerMock };
});

vi.mock('ioredis', () => {
    class MockRedis {
        handlers: Record<string, (err: Error) => void> = {};
        constructor() {
            if (h.redisMock.shouldThrow) throw new Error('redis unreachable');
            h.redisMock.instances.push(this as never);
        }
        on(event: string, cb: (err: Error) => void) {
            this.handlers[event] = cb;
            return this;
        }
        lpush = h.redisMock.lpush;
        rpop = h.redisMock.rpop;
        lrange = h.redisMock.lrange;
        ltrim = h.redisMock.ltrim;
    }
    return { Redis: MockRedis, default: MockRedis };
});

const { prismaMock, redisMock, loggerMock, envMock } = h;

const NOW = new Date('2026-04-10T02:30:00.000Z');
const QUEUE_KEY = 'platform:events:buffer';

const BASE_ENV: Record<string, unknown> = {
    NODE_ENV: 'production',
    REDIS_ENABLED: true,
    REDIS_URL: 'redis://test:6379',
};

async function loadService(overrides: Record<string, unknown> = {}) {
    vi.resetModules();
    Object.assign(envMock, BASE_ENV, overrides);
    const mod = await import('../infrastructure/services/platform/event.service');
    return mod.eventService;
}

function bufferedEvent(overrides: Record<string, unknown> = {}) {
    return JSON.stringify({
        type: 'VIEW_JOB',
        opportunityId: 'opp-1',
        userId: 'user-1',
        sessionId: 'sess-1',
        source: 'web',
        metadata: { via: 'test' },
        createdAt: '2026-04-10T01:00:00.000Z',
        ...overrides,
    });
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.clearAllMocks();
    Object.assign(envMock, BASE_ENV);
    redisMock.shouldThrow = false;
    redisMock.instances.length = 0;
    redisMock.lpush.mockResolvedValue(1);
    redisMock.rpop.mockResolvedValue(null);
    redisMock.lrange.mockResolvedValue([]);
    redisMock.ltrim.mockResolvedValue('OK');
    prismaMock.platformEvent.create.mockResolvedValue({ id: 'pe-1' });
    prismaMock.platformEvent.createMany.mockResolvedValue({ count: 1 });
});

afterEach(() => {
    vi.useRealTimers();
});

describe('EventService construction', () => {
    it('falls back to direct DB when REDIS_ENABLED=false even with a URL set', async () => {
        const svc = await loadService({ REDIS_ENABLED: false });

        await svc.track({ type: 'VIEW_JOB' as never });

        expect(redisMock.instances).toHaveLength(0);
        expect(prismaMock.platformEvent.create).toHaveBeenCalledTimes(1);
    });

    it('falls back to direct DB when REDIS_URL is unset', async () => {
        const svc = await loadService({ REDIS_URL: undefined });

        await svc.track({ type: 'VIEW_JOB' as never });

        expect(redisMock.instances).toHaveLength(0);
        expect(prismaMock.platformEvent.create).toHaveBeenCalledTimes(1);
    });

    it('warns and falls back to direct DB when the Redis client constructor throws', async () => {
        redisMock.shouldThrow = true;
        const svc = await loadService();

        expect(loggerMock.warn).toHaveBeenCalledWith(
            'Failed to initialize Redis for Event Buffer, falling back to direct DB',
        );
        await svc.track({ type: 'VIEW_JOB' as never });
        expect(prismaMock.platformEvent.create).toHaveBeenCalledTimes(1);
    });

    it('registers a Redis error handler that warns', async () => {
        await loadService();

        const handlers = redisMock.instances[0].handlers;
        expect(typeof handlers.error).toBe('function');
        handlers.error(new Error('connection lost'));
        expect(loggerMock.warn).toHaveBeenCalledWith('Redis Event Buffer error', expect.any(Error));
    });
});

describe('EventService.track', () => {
    it('buffers to Redis with an ISO createdAt stamp and skips the DB', async () => {
        const svc = await loadService();

        await svc.track({
            type: 'CLICK_APPLY' as never,
            opportunityId: 'opp-1',
            userId: 'user-1',
            sessionId: 'sess-1',
            source: 'web',
            metadata: { via: 'test' },
        });

        expect(redisMock.lpush).toHaveBeenCalledTimes(1);
        const [key, raw] = redisMock.lpush.mock.calls[0];
        expect(key).toBe(QUEUE_KEY);
        expect(JSON.parse(raw as string)).toEqual({
            type: 'CLICK_APPLY',
            opportunityId: 'opp-1',
            userId: 'user-1',
            sessionId: 'sess-1',
            source: 'web',
            metadata: { via: 'test' },
            createdAt: NOW.toISOString(),
        });
        expect(prismaMock.platformEvent.create).not.toHaveBeenCalled();
    });

    it('falls back to a direct DB write with an unknown source default when the buffer push fails', async () => {
        const svc = await loadService();
        redisMock.lpush.mockRejectedValue(new Error('redis down'));

        await svc.track({ type: 'VIEW_JOB' as never, opportunityId: 'opp-1' });

        expect(loggerMock.warn).toHaveBeenCalledWith(
            'Redis buffer failed, falling back to direct DB write',
            expect.any(Error),
        );
        expect(prismaMock.platformEvent.create).toHaveBeenCalledWith({
            data: {
                type: 'VIEW_JOB',
                opportunityId: 'opp-1',
                userId: undefined,
                sessionId: undefined,
                source: 'unknown',
                metadata: {},
            },
        });
    });

    it('writes directly to the DB with provided fields when Redis is unavailable', async () => {
        const svc = await loadService({ REDIS_ENABLED: false });

        await svc.track({
            type: 'VIEW_JOB' as never,
            opportunityId: 'opp-1',
            userId: 'user-2',
            sessionId: 'sess-9',
            source: 'push_notification',
            metadata: { ref: 'push' },
        });

        expect(prismaMock.platformEvent.create).toHaveBeenCalledWith({
            data: {
                type: 'VIEW_JOB',
                opportunityId: 'opp-1',
                userId: 'user-2',
                sessionId: 'sess-9',
                source: 'push_notification',
                metadata: { ref: 'push' },
            },
        });
    });

    it('swallows direct-DB failures into the error log and resolves', async () => {
        const svc = await loadService({ REDIS_ENABLED: false });
        const boom = new Error('db down');
        prismaMock.platformEvent.create.mockRejectedValue(boom);

        await expect(svc.track({ type: 'VIEW_JOB' as never })).resolves.toBeUndefined();
        expect(loggerMock.error).toHaveBeenCalledWith('Failed to record platform event (Direct Fallback)', boom);
    });
});

describe('EventService.flush', () => {
    it('returns immediately without Redis', async () => {
        const svc = await loadService({ REDIS_ENABLED: false });

        await svc.flush();

        expect(redisMock.lrange).not.toHaveBeenCalled();
        expect(prismaMock.platformEvent.createMany).not.toHaveBeenCalled();
    });

    it('does nothing on an empty buffer', async () => {
        const svc = await loadService();
        redisMock.lrange.mockResolvedValue([]);

        await svc.flush();

        expect(prismaMock.platformEvent.createMany).not.toHaveBeenCalled();
        expect(loggerMock.info).not.toHaveBeenCalledWith(expect.stringContaining('Flushed'));
    });

    it('peeks the oldest batch, writes it, then trims exactly those entries', async () => {
        const svc = await loadService();
        redisMock.lrange.mockResolvedValue([bufferedEvent(), bufferedEvent({ type: 'CLICK_APPLY', source: undefined })]);

        await svc.flush();

        expect(redisMock.lrange).toHaveBeenCalledWith(QUEUE_KEY, -50, -1);
        expect(redisMock.rpop).not.toHaveBeenCalled();
        expect(prismaMock.platformEvent.createMany).toHaveBeenCalledWith({
            data: [
                {
                    type: 'VIEW_JOB',
                    opportunityId: 'opp-1',
                    userId: 'user-1',
                    sessionId: 'sess-1',
                    source: 'web',
                    metadata: { via: 'test' },
                    createdAt: new Date('2026-04-10T01:00:00.000Z'),
                },
                {
                    type: 'CLICK_APPLY',
                    opportunityId: 'opp-1',
                    userId: 'user-1',
                    sessionId: 'sess-1',
                    source: 'unknown',
                    metadata: { via: 'test' },
                    createdAt: new Date('2026-04-10T01:00:00.000Z'),
                },
            ],
        });
        expect(redisMock.ltrim).toHaveBeenCalledWith(QUEUE_KEY, 0, -3);
        expect(loggerMock.info).toHaveBeenCalledWith('Flushed 2 platform events to database');
    });

    it('Fix: retains buffered events when the DB write fails (trim only after a successful write)', async () => {
        const svc = await loadService();
        redisMock.lrange.mockResolvedValue([bufferedEvent()]);
        prismaMock.platformEvent.createMany.mockRejectedValue(new Error('db down'));

        await expect(svc.flush()).resolves.toBeUndefined();

        expect(redisMock.ltrim).not.toHaveBeenCalled();
        expect(loggerMock.error).toHaveBeenCalledWith('Failed to flush buffered events', expect.any(Error));
    });

    it('Fix: skips a poison (non-JSON) buffered item, writes the rest, and still trims', async () => {
        const svc = await loadService();
        redisMock.lrange.mockResolvedValue([bufferedEvent(), 'not-json{', bufferedEvent({ type: 'CLICK_APPLY' })]);

        await svc.flush();

        expect(prismaMock.platformEvent.createMany.mock.calls[0][0].data).toHaveLength(2);
        expect(redisMock.ltrim).toHaveBeenCalledWith(QUEUE_KEY, 0, -4);
        expect(loggerMock.info).toHaveBeenCalledWith('Flushed 2 platform events to database');
        expect(loggerMock.warn).toHaveBeenCalledWith(
            'Skipping malformed buffered platform event',
            expect.anything(),
        );
    });

    it('logs and resolves when the buffer read itself fails', async () => {
        const svc = await loadService();
        redisMock.lrange.mockRejectedValue(new Error('redis down'));

        await expect(svc.flush()).resolves.toBeUndefined();

        expect(prismaMock.platformEvent.createMany).not.toHaveBeenCalled();
        expect(loggerMock.error).toHaveBeenCalledWith('Failed to flush buffered events', expect.any(Error));
    });
});