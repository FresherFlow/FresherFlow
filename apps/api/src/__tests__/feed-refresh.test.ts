import { beforeEach, describe, expect, it, vi } from 'vitest';

process.env.REDIS_ENABLED = 'false';

// The API no longer rebuilds feeds in-process. These tests assert the contract
// with the queue instead: which target is queued, and that an enqueue failure
// never fails the write that triggered it. The rebuild itself is covered by
// static-feed-version.test.ts against the real class in @fresherflow/feed.
const enqueueFeedRefresh = vi.fn(async () => undefined);
vi.mock('@fresherflow/queue', () => ({ enqueueFeedRefresh }));

describe('discovery feed refresh wiring', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('queues the discovery feeds by default', async () => {
        const { scheduleDiscoveryFeedRefresh } = await import(
            '../infrastructure/services/opportunity/feedRefresh'
        );

        scheduleDiscoveryFeedRefresh();
        await vi.waitFor(() => {
            expect(enqueueFeedRefresh).toHaveBeenCalledWith('schedule', 'bootstrap');
        });
    });

    it('forwards an explicit target for feeds the default does not rebuild', async () => {
        const { scheduleDiscoveryFeedRefresh } = await import(
            '../infrastructure/services/opportunity/feedRefresh'
        );

        scheduleDiscoveryFeedRefresh('resources');
        await vi.waitFor(() => {
            expect(enqueueFeedRefresh).toHaveBeenCalledWith('schedule', 'resources');
        });
    });

    it('never throws when the rebuild cannot even be queued', async () => {
        // A publish must still succeed when the queue is unavailable: the
        // listing is already written and audited by this point, so a rebuild
        // problem is logged rather than surfaced as a failed publish.
        const { scheduleDiscoveryFeedRefresh } = await import(
            '../infrastructure/services/opportunity/feedRefresh'
        );

        enqueueFeedRefresh.mockRejectedValueOnce(new Error('redis unavailable'));

        expect(() => scheduleDiscoveryFeedRefresh()).not.toThrow();
        await new Promise((resolve) => setTimeout(resolve, 5));

        // The next call is unaffected by the previous failure.
        scheduleDiscoveryFeedRefresh();
        await vi.waitFor(() => {
            expect(enqueueFeedRefresh).toHaveBeenCalledTimes(2);
        });
    });
});
