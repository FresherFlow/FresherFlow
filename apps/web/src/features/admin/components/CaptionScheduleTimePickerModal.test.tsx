// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CaptionScheduleTimePickerModal } from './CaptionScheduleTimePickerModal';

// PillDropdown scrolls the focused option into view on open; jsdom has no
// layout engine, so stub it like a real browser would provide it.
beforeAll(() => {
    HTMLElement.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
    cleanup();
});

const baseProps = () => ({
    scheduledAt: '2026-12-10T12:00:00.000Z',
    scheduleDay: 'tomorrow',
    scheduleHour: '09',
    scheduleMinute: '00',
    scheduleAmPm: 'AM' as const,
    onClose: vi.fn(),
    onScheduleDayChange: vi.fn(),
    onScheduleHourChange: vi.fn(),
    onScheduleMinuteChange: vi.fn(),
    onScheduleAmPmChange: vi.fn(),
});

describe('CaptionScheduleTimePickerModal', () => {
    it('renders the title, scheduled time and the four pickers with their current values', () => {
        render(<CaptionScheduleTimePickerModal {...baseProps()} />);

        expect(screen.getByText('Schedule Time')).toBeTruthy();
        // The formatted scheduledAt info line (full date + short time).
        const info = screen.getByText(/2026/).textContent ?? '';
        expect(info).toContain('2026');

        expect(screen.getByText('Day')).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Tomorrow' })).toBeTruthy();
        expect(screen.getByText('Hour')).toBeTruthy();
        expect(screen.getByRole('button', { name: '09' })).toBeTruthy();
        expect(screen.getByText('Min')).toBeTruthy();
        expect(screen.getByRole('button', { name: '00' })).toBeTruthy();
        expect(screen.getByText('AM/PM')).toBeTruthy();
        expect(screen.getByRole('button', { name: 'AM' })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Confirm Schedule Time' })).toBeTruthy();
        // Options stay closed until a picker is opened.
        expect(screen.queryByRole('button', { name: 'PM' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Today' })).toBeNull();
    });

    it('shows Today for a today schedule day', () => {
        render(<CaptionScheduleTimePickerModal {...baseProps()} scheduleDay="today" />);

        expect(screen.getByRole('button', { name: 'Today' })).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Tomorrow' })).toBeNull();
    });

    it('falls back to the raw value for a day outside the next 7 days', () => {
        render(<CaptionScheduleTimePickerModal {...baseProps()} scheduleDay="2027-01-15" />);

        expect(screen.getByRole('button', { name: '2027-01-15' })).toBeTruthy();
    });

    it('calls onClose when Confirm Schedule Time is clicked', () => {
        const props = baseProps();
        render(<CaptionScheduleTimePickerModal {...props} />);

        fireEvent.click(screen.getByRole('button', { name: 'Confirm Schedule Time' }));

        expect(props.onClose).toHaveBeenCalledTimes(1);
    });

    it('calls onClose when the close button is clicked', () => {
        const props = baseProps();
        render(<CaptionScheduleTimePickerModal {...props} />);

        fireEvent.click(screen.getByRole('button', { name: 'Close' }));

        expect(props.onClose).toHaveBeenCalledTimes(1);
    });

    it('calls onClose when the backdrop is clicked', () => {
        const props = baseProps();
        const { container } = render(<CaptionScheduleTimePickerModal {...props} />);

        const backdrop = Array.from(container.querySelectorAll('div')).find((d) =>
            d.className.includes('bg-black/50'),
        );
        expect(backdrop).toBeTruthy();
        fireEvent.click(backdrop!);

        expect(props.onClose).toHaveBeenCalledTimes(1);
    });

    it('calls onScheduleDayChange with today when the Today option is picked', () => {
        const props = baseProps();
        render(<CaptionScheduleTimePickerModal {...props} />);

        fireEvent.click(screen.getByRole('button', { name: 'Tomorrow' }));
        fireEvent.click(screen.getByRole('button', { name: 'Today' }));

        expect(props.onScheduleDayChange).toHaveBeenCalledTimes(1);
        expect(props.onScheduleDayChange).toHaveBeenCalledWith('today');
    });

    it('calls onScheduleDayChange with tomorrow when the Tomorrow option is picked', () => {
        const props = baseProps();
        render(<CaptionScheduleTimePickerModal {...props} scheduleDay="today" />);

        fireEvent.click(screen.getByRole('button', { name: 'Today' }));
        fireEvent.click(screen.getByRole('button', { name: 'Tomorrow' }));

        expect(props.onScheduleDayChange).toHaveBeenCalledTimes(1);
        expect(props.onScheduleDayChange).toHaveBeenCalledWith('tomorrow');
    });

    it('calls onScheduleDayChange with the ISO date value for a later day option', () => {
        const props = baseProps();
        render(<CaptionScheduleTimePickerModal {...props} />);

        const thirdDay = new Date();
        thirdDay.setDate(thirdDay.getDate() + 2);
        const thirdLabel = thirdDay.toLocaleDateString([], { weekday: 'short', day: 'numeric' });

        fireEvent.click(screen.getByRole('button', { name: 'Tomorrow' }));
        fireEvent.click(screen.getByRole('button', { name: thirdLabel }));

        expect(props.onScheduleDayChange).toHaveBeenCalledTimes(1);
        const value = props.onScheduleDayChange.mock.calls[0][0] as string;
        expect(value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(value).not.toBe('today');
        expect(value).not.toBe('tomorrow');
    });

    it('calls onScheduleHourChange with the picked hour', () => {
        const props = baseProps();
        render(<CaptionScheduleTimePickerModal {...props} />);

        fireEvent.click(screen.getByRole('button', { name: '09' }));
        fireEvent.click(screen.getByRole('button', { name: '03' }));

        expect(props.onScheduleHourChange).toHaveBeenCalledTimes(1);
        expect(props.onScheduleHourChange).toHaveBeenCalledWith('03');
    });

    it('calls onScheduleMinuteChange with the picked minute', () => {
        const props = baseProps();
        render(<CaptionScheduleTimePickerModal {...props} />);

        fireEvent.click(screen.getByRole('button', { name: '00' }));
        fireEvent.click(screen.getByRole('button', { name: '30' }));

        expect(props.onScheduleMinuteChange).toHaveBeenCalledTimes(1);
        expect(props.onScheduleMinuteChange).toHaveBeenCalledWith('30');
    });

    it('calls onScheduleAmPmChange with the picked AM/PM option', () => {
        const props = baseProps();
        render(<CaptionScheduleTimePickerModal {...props} />);

        fireEvent.click(screen.getByRole('button', { name: 'AM' }));
        fireEvent.click(screen.getByRole('button', { name: 'PM' }));

        expect(props.onScheduleAmPmChange).toHaveBeenCalledTimes(1);
        expect(props.onScheduleAmPmChange).toHaveBeenCalledWith('PM');
    });
});
