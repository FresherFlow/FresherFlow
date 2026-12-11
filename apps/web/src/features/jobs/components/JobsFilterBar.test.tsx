// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JobsFilterBar, type JobsFilterBarFilters } from './JobsFilterBar';

const baseFilters: JobsFilterBarFilters = {
    location: null,
    year: null,
    closingSoon: false,
    saved: false,
    sector: null,
    qualification: null,
    course: null,
    workMode: null,
    skills: [],
    source: [],
    company: [],
};

const aggregates = {
    locations: { Bengaluru: 12, Pune: 5 },
    skills: { React: 20 },
    sources: {},
    years: { '2026': 40 },
    companies: { Acme: 3 },
};

function renderFilterBar(overrides: Partial<JobsFilterBarFilters> = {}) {
    const setFiltersMock = vi.fn();
    const setFilters = setFiltersMock as unknown as React.Dispatch<
        React.SetStateAction<JobsFilterBarFilters>
    >;
    const filters = { ...baseFilters, ...overrides };
    render(
        <JobsFilterBar
            filters={filters}
            setFilters={setFilters}
            isLoggedIn={false}
            aggregates={aggregates}
        />,
    );
    return { filters, setFiltersMock };
}

afterEach(() => {
    cleanup();
});

describe('JobsFilterBar', () => {
    it('renders the core filter pills for the jobs feed', () => {
        renderFilterBar();

        for (const label of ['Location', 'Batch', 'Skills', 'Work Mode', 'Course', 'Company']) {
            expect(screen.getByRole('button', { name: label })).toBeTruthy();
        }
        expect(screen.getByRole('button', { name: 'Location' }).getAttribute('aria-expanded')).toBe(
            'false',
        );
        expect(screen.queryByText('All Locations')).toBeNull();
    });

    it('marks the Batch pill active only when a year is selected', () => {
        renderFilterBar();
        expect(screen.getByRole('button', { name: 'Batch' }).className).not.toContain('bg-accent');

        cleanup();
        renderFilterBar({ year: 2026 });

        expect(screen.getByRole('button', { name: 'Batch' }).className).toContain('bg-accent');
        expect(screen.getByRole('button', { name: 'Batch' }).className).toContain('font-semibold');
    });

    it('opens the location panel showing aggregate locations with counts', () => {
        renderFilterBar();

        fireEvent.click(screen.getByRole('button', { name: 'Location' }));

        expect(screen.getByRole('button', { name: 'Location' }).getAttribute('aria-expanded')).toBe(
            'true',
        );
        expect(screen.getByRole('button', { name: 'All Locations' })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Bengaluru (12)' })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Pune (5)' })).toBeTruthy();
    });

    it('calls setFilters with the picked location and preserves other filters', () => {
        const { filters, setFiltersMock } = renderFilterBar({ workMode: ['REMOTE'] });

        fireEvent.click(screen.getByRole('button', { name: 'Location' }));
        fireEvent.click(screen.getByRole('button', { name: 'Bengaluru (12)' }));

        expect(setFiltersMock).toHaveBeenCalledTimes(1);
        expect(setFiltersMock).toHaveBeenCalledWith({ ...filters, location: 'Bengaluru' });
    });

    it('adds a work mode filter when a work-mode row is clicked', () => {
        const { filters, setFiltersMock } = renderFilterBar();

        fireEvent.click(screen.getByRole('button', { name: 'Work Mode' }));
        fireEvent.click(screen.getByRole('button', { name: 'Remote' }));

        expect(setFiltersMock).toHaveBeenCalledTimes(1);
        expect(setFiltersMock).toHaveBeenCalledWith({ ...filters, workMode: ['REMOTE'] });
    });
});
