// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useCaptionSchedulePicker } from './useCaptionSchedulePicker';

/**
 * Characterization tests for the schedule time-picker cluster extracted
 * verbatim from CaptionsTool: initial values, the mount-time auto-init,
 * the today-validation effect, and the scheduledAt derivation effect.
 * All dates are local-time literals; expected ISO strings are built from
 * those same literal components, independent of the hook's derivation.
 */

const iso = (year: number, monthIndex: number, day: number, hour: number, minute: number) =>
    new Date(year, monthIndex, day, hour, minute, 0, 0).toISOString();

function renderAt(now: Date) {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    return renderHook(() => useCaptionSchedulePicker());
}

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

describe('auto-init on mount', () => {
    it('defaults to the next hour (09 AM today) when mounted at 08:30', () => {
        const { result } = renderAt(new Date(2026, 0, 15, 8, 30, 0, 0));

        expect(result.current.scheduleDay).toBe('today');
        expect(result.current.scheduleHour).toBe('09');
        expect(result.current.scheduleMinute).toBe('00');
        expect(result.current.scheduleAmPm).toBe('AM');
        expect(result.current.scheduledAt).toBe(iso(2026, 0, 15, 9, 0));
        expect(result.current.isScheduleActive).toBe(false);
        expect(result.current.isTimePickerOpen).toBe(false);
    });

    it('rolls into PM when the next hour is in the afternoon (mounted 15:20)', () => {
        const { result } = renderAt(new Date(2026, 0, 15, 15, 20, 0, 0));

        expect(result.current.scheduleDay).toBe('today');
        expect(result.current.scheduleHour).toBe('04');
        expect(result.current.scheduleMinute).toBe('00');
        expect(result.current.scheduleAmPm).toBe('PM');
        expect(result.current.scheduledAt).toBe(iso(2026, 0, 15, 16, 0));
    });

    it('switches to tomorrow 09 when mounted at 23:30; the mount-ordered today-validation then flips AM/PM to PM', () => {
        // Mount effects run in declaration order against the initial
        // 'today'/09/AM render: auto-init queues tomorrow/09/AM, then the
        // today-validation queues PM (23h is PM). The queued PM wins, so
        // the settled selection is tomorrow 09 PM (= 21:00).
        const { result } = renderAt(new Date(2026, 0, 15, 23, 30, 0, 0));

        expect(result.current.scheduleDay).toBe('tomorrow');
        expect(result.current.scheduleHour).toBe('09');
        expect(result.current.scheduleMinute).toBe('00');
        expect(result.current.scheduleAmPm).toBe('PM');
        expect(result.current.scheduledAt).toBe(iso(2026, 0, 16, 21, 0));
    });
});

describe('scheduledAt derivation via setters', () => {
    it('derives tomorrow, an explicit YYYY-MM-DD day, and 12-hour conversions', () => {
        const { result } = renderAt(new Date(2026, 0, 15, 8, 30, 0, 0));

        act(() => { result.current.setScheduleDay('tomorrow'); });
        expect(result.current.scheduledAt).toBe(iso(2026, 0, 16, 9, 0));

        act(() => { result.current.setScheduleDay('2026-01-20'); });
        expect(result.current.scheduledAt).toBe(iso(2026, 0, 20, 9, 0));

        act(() => { result.current.setScheduleHour('03'); result.current.setScheduleMinute('30'); });
        expect(result.current.scheduledAt).toBe(iso(2026, 0, 20, 3, 30));

        act(() => { result.current.setScheduleAmPm('PM'); });
        expect(result.current.scheduledAt).toBe(iso(2026, 0, 20, 15, 30));

        // 12 PM stays hour 12; 12 AM becomes hour 0.
        act(() => { result.current.setScheduleHour('12'); });
        expect(result.current.scheduledAt).toBe(iso(2026, 0, 20, 12, 30));

        act(() => { result.current.setScheduleAmPm('AM'); });
        expect(result.current.scheduledAt).toBe(iso(2026, 0, 20, 0, 30));
    });

    it('does not today-validate a non-today selection (01 AM tomorrow stays)', () => {
        const { result } = renderAt(new Date(2026, 0, 15, 8, 30, 0, 0));

        act(() => {
            result.current.setScheduleDay('tomorrow');
            result.current.setScheduleHour('01');
            result.current.setScheduleAmPm('AM');
        });

        expect(result.current.scheduleDay).toBe('tomorrow');
        expect(result.current.scheduleHour).toBe('01');
        expect(result.current.scheduleAmPm).toBe('AM');
        expect(result.current.scheduledAt).toBe(iso(2026, 0, 16, 1, 0));
    });
});

describe('isScheduleActive / isTimePickerOpen', () => {
    it('both default false and follow their setters (incl. functional toggle)', () => {
        const { result } = renderAt(new Date(2026, 0, 15, 8, 30, 0, 0));
        expect(result.current.isScheduleActive).toBe(false);
        expect(result.current.isTimePickerOpen).toBe(false);

        act(() => { result.current.setIsScheduleActive(true); });
        expect(result.current.isScheduleActive).toBe(true);

        act(() => { result.current.setIsTimePickerOpen((v) => !v); });
        expect(result.current.isTimePickerOpen).toBe(true);

        act(() => { result.current.setIsScheduleActive(false); result.current.setIsTimePickerOpen(false); });
        expect(result.current.isScheduleActive).toBe(false);
        expect(result.current.isTimePickerOpen).toBe(false);
    });
});

describe('today-validation effect', () => {
    it('forces PM back when AM is picked while it is already PM today', () => {
        const { result } = renderAt(new Date(2026, 0, 15, 15, 20, 0, 0));
        expect(result.current.scheduleAmPm).toBe('PM');

        act(() => { result.current.setScheduleAmPm('AM'); });

        expect(result.current.scheduleAmPm).toBe('PM');
        expect(result.current.scheduledAt).toBe(iso(2026, 0, 15, 16, 0));
    });

    it('corrects a past hour today to the first valid hour, keeping a still-valid minute', () => {
        const { result } = renderAt(new Date(2026, 0, 15, 8, 30, 0, 0));

        act(() => { result.current.setScheduleMinute('35'); });
        act(() => { result.current.setScheduleHour('01'); });

        expect(result.current.scheduleHour).toBe('08');
        expect(result.current.scheduleMinute).toBe('35');
        expect(result.current.scheduledAt).toBe(iso(2026, 0, 15, 8, 35));
    });

    it('corrects a past minute in the current hour to the first valid minute', () => {
        const { result } = renderAt(new Date(2026, 0, 15, 8, 30, 0, 0));

        act(() => { result.current.setScheduleHour('08'); });

        expect(result.current.scheduleHour).toBe('08');
        expect(result.current.scheduleMinute).toBe('35');
        expect(result.current.scheduledAt).toBe(iso(2026, 0, 15, 8, 35));
    });

    it('increments to the next valid hour at :00 when no minutes remain this hour', () => {
        const { result } = renderAt(new Date(2026, 0, 15, 8, 55, 0, 0));
        expect(result.current.scheduleHour).toBe('09');

        act(() => { result.current.setScheduleHour('08'); });

        expect(result.current.scheduleHour).toBe('09');
        expect(result.current.scheduleMinute).toBe('00');
        expect(result.current.scheduledAt).toBe(iso(2026, 0, 15, 9, 0));
    });

    it('switches to tomorrow 09 AM when no minutes remain in the last valid hour today', () => {
        const { result } = renderAt(new Date(2026, 0, 15, 8, 30, 0, 0));

        // Advance "now" to 11:55, then pick 11 AM today: the last valid
        // AM hour with no minutes left, so validation rolls to tomorrow.
        vi.setSystemTime(new Date(2026, 0, 15, 11, 55, 0, 0));
        act(() => { result.current.setScheduleHour('11'); });

        expect(result.current.scheduleDay).toBe('tomorrow');
        expect(result.current.scheduleHour).toBe('09');
        expect(result.current.scheduleMinute).toBe('00');
        expect(result.current.scheduleAmPm).toBe('AM');
        expect(result.current.scheduledAt).toBe(iso(2026, 0, 16, 9, 0));
    });
});