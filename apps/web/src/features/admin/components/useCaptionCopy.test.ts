// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useCaptionCopy } from './useCaptionCopy';

/**
 * Characterization tests for the clipboard-copy logic extracted verbatim
 * from CaptionsTool: per-key copied state, the 2000ms reset, the success
 * and failure toasts, and the clipboard write itself.
 */

const toastMocks = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: toastMocks }));

const writeTextMock = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
    toastMocks.success.mockClear();
    toastMocks.error.mockClear();
    writeTextMock.mockReset();
    writeTextMock.mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'clipboard', {
        value: { writeText: writeTextMock },
        configurable: true,
    });
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('useCaptionCopy', () => {
    it('starts with no copied keys', () => {
        const { result } = renderHook(() => useCaptionCopy());

        expect(result.current.copiedStates).toEqual({});
    });

    it('copies text, marks the key copied, and toasts success', async () => {
        const { result } = renderHook(() => useCaptionCopy());

        await act(async () => {
            await result.current.copyToClipboard('wa caption', 'wa_opp-1');
        });

        expect(writeTextMock).toHaveBeenCalledTimes(1);
        expect(writeTextMock).toHaveBeenCalledWith('wa caption');
        expect(result.current.copiedStates).toEqual({ 'wa_opp-1': true });
        expect(toastMocks.success).toHaveBeenCalledTimes(1);
        expect(toastMocks.success).toHaveBeenCalledWith('Caption copied!');
        expect(toastMocks.error).not.toHaveBeenCalled();
    });

    it('resets the key to false after exactly 2000ms', async () => {
        vi.useFakeTimers();
        const { result } = renderHook(() => useCaptionCopy());

        await act(async () => {
            await result.current.copyToClipboard('tg caption', 'tg_opp-1');
        });
        expect(result.current.copiedStates).toEqual({ 'tg_opp-1': true });

        act(() => {
            vi.advanceTimersByTime(1999);
        });
        expect(result.current.copiedStates).toEqual({ 'tg_opp-1': true });

        act(() => {
            vi.advanceTimersByTime(1);
        });
        expect(result.current.copiedStates).toEqual({ 'tg_opp-1': false });
    });

    it('toasts failure and sets no copied state when the clipboard write rejects', async () => {
        writeTextMock.mockRejectedValueOnce(new Error('NotAllowedError'));
        const { result } = renderHook(() => useCaptionCopy());

        await act(async () => {
            await result.current.copyToClipboard('li caption', 'li_opp-1');
        });

        expect(writeTextMock).toHaveBeenCalledWith('li caption');
        expect(result.current.copiedStates).toEqual({});
        expect(toastMocks.error).toHaveBeenCalledTimes(1);
        expect(toastMocks.error).toHaveBeenCalledWith('Failed to copy text.');
        expect(toastMocks.success).not.toHaveBeenCalled();
    });

    it('resets each key independently on its own 2000ms timer', async () => {
        vi.useFakeTimers();
        const { result } = renderHook(() => useCaptionCopy());

        await act(async () => {
            await result.current.copyToClipboard('first', 'wa_opp-1');
        });

        act(() => {
            vi.advanceTimersByTime(1000);
        });

        await act(async () => {
            await result.current.copyToClipboard('second', 'tg_opp-1');
        });
        expect(result.current.copiedStates).toEqual({ 'wa_opp-1': true, 'tg_opp-1': true });

        // First key's timer fires; the second key is still within its window.
        act(() => {
            vi.advanceTimersByTime(1000);
        });
        expect(result.current.copiedStates).toEqual({ 'wa_opp-1': false, 'tg_opp-1': true });

        act(() => {
            vi.advanceTimersByTime(1000);
        });
        expect(result.current.copiedStates).toEqual({ 'wa_opp-1': false, 'tg_opp-1': false });
    });

    it('keeps an earlier copied key set when a later copy for another key fails', async () => {
        const { result } = renderHook(() => useCaptionCopy());

        await act(async () => {
            await result.current.copyToClipboard('ok', 'bulk');
        });
        writeTextMock.mockRejectedValueOnce(new Error('NotAllowedError'));
        await act(async () => {
            await result.current.copyToClipboard('nope', 'bulk_m');
        });

        expect(result.current.copiedStates).toEqual({ bulk: true });
        expect(toastMocks.error).toHaveBeenCalledWith('Failed to copy text.');
    });

    it('does not cancel the first reset timer when the same key is copied again (original behaviour)', async () => {
        vi.useFakeTimers();
        const { result } = renderHook(() => useCaptionCopy());

        await act(async () => {
            await result.current.copyToClipboard('first', 'bulk');
        });
        act(() => {
            vi.advanceTimersByTime(1500);
        });
        await act(async () => {
            await result.current.copyToClipboard('second', 'bulk');
        });
        expect(result.current.copiedStates).toEqual({ bulk: true });

        // The timer from the first copy fires 2000ms after that copy,
        // clearing the key even though the second copy is only 500ms old.
        act(() => {
            vi.advanceTimersByTime(500);
        });
        expect(result.current.copiedStates).toEqual({ bulk: false });
    });
});
