// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useCaptionsToolState, type UseCaptionsToolStateArgs } from './useCaptionsToolState';

/**
 * Characterization tests for the send/schedule state extracted from
 * CaptionsTool. Expectations mirror the original inline implementation:
 * same endpoints, payloads, status transitions/timings, toast wording, and
 * localStorage persistence for scheduled posts.
 *
 * Platform availability gating lives in the component JSX (disabled
 * buttons), not in these functions, so no test invents such a guard here.
 */

const toastMocks = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: toastMocks }));

const SCHEDULED_AT = '2026-01-16T09:00:00.000Z';
const SCHEDULED_MS = Date.parse(SCHEDULED_AT);
const ACTIVE_OPPORTUNITY = { id: 'opp-1' };

function jsonResponse(body: unknown, init: { ok?: boolean } = {}) {
    return {
        ok: init.ok ?? true,
        json: async () => body,
    };
}

type FetchHandler = (url: string, init?: RequestInit) => Promise<unknown> | unknown;

let fetchHandler: FetchHandler = async () => jsonResponse({ ok: true });

const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<unknown>>(
    (input, init) => Promise.resolve(fetchHandler(String(input), init)),
);

/** Route fetch by URL, falling back to the original endpoints' happy paths. */
function installFetchMock(overrides: Record<string, (init?: RequestInit) => Promise<unknown> | unknown> = {}) {
    fetchHandler = async (url, init) => {
        const override = overrides[url];
        if (override) return override(init);
        switch (url) {
            case '/api/admin/social/worker-health':
                return jsonResponse({ online: true, uptime: 123456 });
            case '/api/admin/social/platforms':
                return jsonResponse({ telegram: true, x: false, linkedin: true });
            case '/api/admin/social/send':
            case '/api/admin/social/schedule':
                return jsonResponse({ ok: true, jobId: 'job-123' });
            default:
                return jsonResponse({ ok: true });
        }
    };
}

function renderCaptionsHook(overrides: Partial<UseCaptionsToolStateArgs> = {}) {
    const initialProps: UseCaptionsToolStateArgs = {
        activeOpportunity: ACTIVE_OPPORTUNITY,
        isScheduleActive: true,
        scheduledAt: SCHEDULED_AT,
        ...overrides,
    };
    return renderHook((props: UseCaptionsToolStateArgs) => useCaptionsToolState(props), { initialProps });
}

async function renderAndSettle(overrides: Partial<UseCaptionsToolStateArgs> = {}) {
    const rendered = renderCaptionsHook(overrides);
    // Flush the mount-time worker health check.
    await act(async () => {});
    return rendered;
}

beforeEach(() => {
    toastMocks.success.mockClear();
    toastMocks.error.mockClear();
    window.localStorage.clear();
    installFetchMock();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockClear();
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    window.localStorage.clear();
});

describe('checkWorkerHealth', () => {
    it('marks the worker online and stores uptime/platform availability on success', async () => {
        const { result } = await renderAndSettle();

        expect(result.current.workerOnline).toBe(true);
        expect(result.current.workerUptime).toBe(123456);
        expect(result.current.platforms).toEqual({ telegram: true, x: false, linkedin: true });
        expect(result.current.statusLoading).toBe(false);
        const urls = fetchMock.mock.calls.map(([input]) => String(input));
        expect(urls).toContain('/api/admin/social/worker-health');
        expect(urls).toContain('/api/admin/social/platforms');
    });

    it('marks the worker offline and ends loading when the health fetch fails', async () => {
        installFetchMock({
            '/api/admin/social/worker-health': () => {
                throw new Error('network down');
            },
        });

        const { result } = await renderAndSettle();

        expect(result.current.workerOnline).toBe(false);
        expect(result.current.workerUptime).toBeNull();
        expect(result.current.platforms).toEqual({ telegram: false, x: false, linkedin: false });
        expect(result.current.statusLoading).toBe(false);
    });

    it('re-checks on demand via checkWorkerHealth', async () => {
        installFetchMock({
            '/api/admin/social/worker-health': () => {
                throw new Error('network down');
            },
        });
        const { result } = await renderAndSettle();
        expect(result.current.workerOnline).toBe(false);

        installFetchMock();
        await act(async () => {
            await result.current.checkWorkerHealth();
        });

        expect(result.current.workerOnline).toBe(true);
        expect(result.current.workerUptime).toBe(123456);
        expect(result.current.statusLoading).toBe(false);
    });
});

describe('sendCaption', () => {
    it('transitions sending -> sent -> idle (4s) with a success toast and POST payload', async () => {
        vi.useFakeTimers();
        let resolveSend!: (response: unknown) => void;
        installFetchMock({
            '/api/admin/social/send': () =>
                new Promise<unknown>((resolve) => {
                    resolveSend = resolve;
                }),
        });
        const { result } = await renderAndSettle();

        let sendPromise!: Promise<void>;
        act(() => {
            sendPromise = result.current.sendCaption('telegram', 'hello caption', 'key-1');
        });
        expect(result.current.sendStatuses['key-1']).toBe('sending');

        await act(async () => {
            resolveSend(jsonResponse({ ok: true }));
            await sendPromise;
        });

        expect(fetchMock).toHaveBeenCalledWith('/api/admin/social/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ platform: 'telegram', text: 'hello caption' }),
        });
        expect(result.current.sendStatuses['key-1']).toBe('sent');
        expect(toastMocks.success).toHaveBeenCalledWith('Sent to Telegram!');

        act(() => {
            vi.advanceTimersByTime(3999);
        });
        expect(result.current.sendStatuses['key-1']).toBe('sent');
        act(() => {
            vi.advanceTimersByTime(1);
        });
        expect(result.current.sendStatuses['key-1']).toBe('idle');
    });

    it('transitions to error -> idle (5s) with an error toast on failure', async () => {
        vi.useFakeTimers();
        installFetchMock({
            '/api/admin/social/send': () => jsonResponse({ ok: false, error: 'upstream down' }, { ok: false }),
        });
        const { result } = await renderAndSettle();

        await act(async () => {
            await result.current.sendCaption('x', 'hello caption', 'key-2');
        });

        expect(result.current.sendStatuses['key-2']).toBe('error');
        expect(toastMocks.error).toHaveBeenCalledWith('X / Twitter failed: upstream down');

        act(() => {
            vi.advanceTimersByTime(4999);
        });
        expect(result.current.sendStatuses['key-2']).toBe('error');
        act(() => {
            vi.advanceTimersByTime(1);
        });
        expect(result.current.sendStatuses['key-2']).toBe('idle');
    });
});

describe('scheduleCaption', () => {
    it('rejects with a toast and no fetch when no time is picked', async () => {
        const { result } = await renderAndSettle({ scheduledAt: '' });
        fetchMock.mockClear();

        await act(async () => {
            await result.current.scheduleCaption('telegram', 'hello caption', 'sched-key');
        });

        expect(toastMocks.error).toHaveBeenCalledWith('Pick a date/time first');
        expect(fetchMock).not.toHaveBeenCalled();
        expect(result.current.scheduleStatuses['sched-key']).toBeUndefined();
    });

    it('rejects with a toast and no fetch when scheduling is not active', async () => {
        const { result } = await renderAndSettle({ isScheduleActive: false });
        fetchMock.mockClear();

        await act(async () => {
            await result.current.scheduleCaption('telegram', 'hello caption', 'sched-key');
        });

        expect(toastMocks.error).toHaveBeenCalledWith('Pick a date/time first');
        expect(fetchMock).not.toHaveBeenCalled();
        expect(result.current.scheduleStatuses['sched-key']).toBeUndefined();
    });

    it('posts the schedule, persists it under the active opportunity, and toasts', async () => {
        vi.useFakeTimers();
        const { result } = await renderAndSettle();

        await act(async () => {
            await result.current.scheduleCaption('x', 'hello caption', 'sched-key');
        });

        expect(fetchMock).toHaveBeenCalledWith('/api/admin/social/schedule', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ platform: 'x', text: 'hello caption', scheduledAt: SCHEDULED_MS }),
        });
        expect(result.current.scheduleStatuses['sched-key']).toBe('sent');
        expect(toastMocks.success).toHaveBeenCalledWith('Scheduled to X / Twitter!');

        const expectedPosts = {
            'opp-1': [{ platform: 'x', time: SCHEDULED_MS, jobId: 'job-123' }],
        };
        expect(result.current.scheduledPosts).toEqual(expectedPosts);
        expect(JSON.parse(window.localStorage.getItem('captions_scheduled_posts') ?? '{}')).toEqual(expectedPosts);

        act(() => {
            vi.advanceTimersByTime(4000);
        });
        expect(result.current.scheduleStatuses['sched-key']).toBe('idle');
    });

    it('transitions to error and persists nothing when scheduling fails', async () => {
        vi.useFakeTimers();
        installFetchMock({
            '/api/admin/social/schedule': () => jsonResponse({ ok: false, error: 'queue full' }, { ok: false }),
        });
        const { result } = await renderAndSettle();

        await act(async () => {
            await result.current.scheduleCaption('telegram', 'hello caption', 'sched-key');
        });

        expect(result.current.scheduleStatuses['sched-key']).toBe('error');
        expect(toastMocks.error).toHaveBeenCalledWith('Schedule failed: queue full');
        expect(result.current.scheduledPosts).toEqual({});
        expect(window.localStorage.getItem('captions_scheduled_posts')).toBeNull();

        act(() => {
            vi.advanceTimersByTime(5000);
        });
        expect(result.current.scheduleStatuses['sched-key']).toBe('idle');
    });
});

describe('cancelSchedule', () => {
    const seed = {
        'opp-1': [
            { platform: 'telegram', time: SCHEDULED_MS, jobId: 'job-1' },
            { platform: 'x', time: SCHEDULED_MS, jobId: 'job-2' },
        ],
    };

    function seedScheduledPosts() {
        window.localStorage.setItem('captions_scheduled_posts', JSON.stringify(seed));
    }

    it('hydrates scheduled posts from localStorage', async () => {
        seedScheduledPosts();

        const { result } = await renderAndSettle();

        expect(result.current.scheduledPosts).toEqual(seed);
    });

    it('removes the post locally without fetching when there is no jobId', async () => {
        seedScheduledPosts();
        const { result } = await renderAndSettle();
        fetchMock.mockClear();

        await act(async () => {
            await result.current.cancelSchedule('opp-1', 'telegram', '');
        });

        expect(fetchMock).not.toHaveBeenCalled();
        expect(result.current.scheduledPosts).toEqual({
            'opp-1': [{ platform: 'x', time: SCHEDULED_MS, jobId: 'job-2' }],
        });
        expect(JSON.parse(window.localStorage.getItem('captions_scheduled_posts') ?? '{}')).toEqual({
            'opp-1': [{ platform: 'x', time: SCHEDULED_MS, jobId: 'job-2' }],
        });
        expect(toastMocks.success).toHaveBeenCalledWith('Cancelled schedule for Telegram');
    });

    it('DELETEs the schedule by jobId and removes the post on success', async () => {
        seedScheduledPosts();
        const { result } = await renderAndSettle();
        fetchMock.mockClear();

        await act(async () => {
            await result.current.cancelSchedule('opp-1', 'telegram', 'job-1');
        });

        expect(fetchMock).toHaveBeenCalledWith('/api/admin/social/schedule', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jobId: 'job-1' }),
        });
        expect(result.current.scheduledPosts).toEqual({
            'opp-1': [{ platform: 'x', time: SCHEDULED_MS, jobId: 'job-2' }],
        });
        expect(toastMocks.success).toHaveBeenCalledWith('Cancelled schedule for Telegram');
    });

    it('keeps the post and toasts the cleaned error when cancel fails', async () => {
        seedScheduledPosts();
        installFetchMock({
            '/api/admin/social/schedule': () => jsonResponse({ ok: false, error: 'gone' }, { ok: false }),
        });
        const { result } = await renderAndSettle();

        await act(async () => {
            await result.current.cancelSchedule('opp-1', 'telegram', 'job-1');
        });

        expect(toastMocks.error).toHaveBeenCalledWith('Could not cancel: gone');
        expect(result.current.scheduledPosts).toEqual(seed);
    });
});
