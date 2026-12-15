// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WalkInDriveDetails } from './WalkInDriveDetails';

/**
 * Characterization tests for the walk-in drive-details section extracted
 * from JobFields in ContributeSheetFields. Seam is the props interface:
 * form values, the setValue writer, and field errors in; drive date/time
 * and venue fields out. The section is rendered only for walk-ins by the
 * parent; it owns no state of its own.
 */

function baseProps() {
    return {
        values: {} as Record<string, string>,
        setValue: vi.fn(),
        fieldErrors: {} as Record<string, string>,
    };
}

afterEach(() => { cleanup(); });

describe('WalkInDriveDetails', () => {
    it('renders all drive fields with their current values and the end-date minimum from the start date', () => {
        const props = baseProps();
        render(
            <WalkInDriveDetails
                {...props}
                values={{
                    driveStartDate: '2026-03-01',
                    driveEndDate: '2026-03-02',
                    driveStartTime: '10:00',
                    driveEndTime: '16:00',
                    venueAddress: 'Acme HQ, Park Street',
                }}
            />,
        );

        expect(screen.getByRole('heading', { name: 'Drive details' })).toBeTruthy();
        expect(screen.getByLabelText(/Start date/)).toHaveProperty('value', '2026-03-01');
        expect(screen.getByLabelText(/End date/)).toHaveProperty('value', '2026-03-02');
        expect(screen.getByLabelText(/Start time/)).toHaveProperty('value', '10:00');
        expect(screen.getByLabelText(/End time/)).toHaveProperty('value', '16:00');
        expect(screen.getByLabelText(/Venue address/)).toHaveProperty('value', 'Acme HQ, Park Street');
        expect(screen.getByLabelText(/End date/).getAttribute('min')).toBe('2026-03-01');
    });

    it('fires setValue with the exact field key and typed value on change', () => {
        const props = baseProps();
        render(<WalkInDriveDetails {...props} />);

        fireEvent.change(screen.getByLabelText(/Start date/), { target: { value: '2026-04-01' } });
        expect(props.setValue).toHaveBeenCalledWith('driveStartDate', '2026-04-01');

        fireEvent.change(screen.getByLabelText(/End time/), { target: { value: '17:30' } });
        expect(props.setValue).toHaveBeenCalledWith('driveEndTime', '17:30');

        fireEvent.change(screen.getByLabelText(/Venue address/), { target: { value: 'New Venue' } });
        expect(props.setValue).toHaveBeenCalledWith('venueAddress', 'New Venue');
        expect(props.setValue).toHaveBeenCalledTimes(3);
    });

    it('shows date-range, time-range, and venue errors wired to their inputs via aria attributes', () => {
        const props = baseProps();
        render(
            <WalkInDriveDetails
                {...props}
                fieldErrors={{
                    dateRange: 'Add the drive dates.',
                    timeRange: 'Add the drive times.',
                    venueAddress: 'Add the venue address.',
                }}
            />,
        );

        expect(document.getElementById('cs-dateRange-error')?.textContent).toBe('Add the drive dates.');
        expect(document.getElementById('cs-timeRange-error')?.textContent).toBe('Add the drive times.');
        expect(document.getElementById('cs-venueAddress-error')?.textContent).toBe('Add the venue address.');

        const startDate = screen.getByLabelText(/Start date/);
        expect(startDate.getAttribute('aria-invalid')).toBe('true');
        expect(startDate.getAttribute('aria-describedby')).toBe('cs-dateRange-error');
        const startTime = screen.getByLabelText(/Start time/);
        expect(startTime.getAttribute('aria-invalid')).toBe('true');
        expect(startTime.getAttribute('aria-describedby')).toBe('cs-timeRange-error');
        const venue = screen.getByLabelText(/Venue address/);
        expect(venue.getAttribute('aria-invalid')).toBe('true');
        expect(venue.getAttribute('aria-describedby')).toBe('cs-venueAddress-error');
    });

    it('renders empty fields with no minimum on the end date and no invalid flags when there are no errors', () => {
        const props = baseProps();
        render(<WalkInDriveDetails {...props} />);

        expect(screen.getByLabelText(/Start date/)).toHaveProperty('value', '');
        expect(screen.getByLabelText(/End date/).getAttribute('min')).toBeNull();
        expect(screen.getByLabelText(/Start date/).getAttribute('aria-invalid')).toBe('false');
        expect(screen.getByLabelText(/Start date/).getAttribute('aria-describedby')).toBeNull();
        expect(screen.queryByText('Add the drive dates.')).toBeNull();
    });
});
