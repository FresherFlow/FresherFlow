// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CaptionOpportunityGroupHeader } from './CaptionOpportunityGroupHeader';

/**
 * Characterization tests for the opportunity group header extracted
 * from CaptionsTool: category label rendering, the collapsed/expanded
 * chevron indicator as implemented (ChevronRight when collapsed,
 * ChevronDown when expanded), the Select Group / Deselect Group label
 * driven by the group-selected boolean, and the header/button click
 * callbacks. The seam is the header's props interface — category
 * label plus collapsed/group-selected booleans plus callbacks in,
 * JSX out. Note: the header as implemented renders no item count, so
 * there is no count prop to characterize.
 */

const baseProps = () => ({
    category: 'Today',
    isCollapsed: false,
    isGroupSelected: false,
    onToggleCollapse: vi.fn(),
    onToggleGroupSelect: vi.fn(),
});

afterEach(() => {
    cleanup();
});

describe('CaptionOpportunityGroupHeader', () => {
    it('renders the category label with the Select Group button when the group is not selected', () => {
        render(<CaptionOpportunityGroupHeader {...baseProps()} />);

        expect(screen.getByText('Today')).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Select Group' })).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Deselect Group' })).toBeNull();
    });

    it('renders the Deselect Group button when the group is selected', () => {
        render(<CaptionOpportunityGroupHeader {...baseProps()} isGroupSelected />);

        expect(screen.getByText('Today')).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Deselect Group' })).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Select Group' })).toBeNull();
    });

    it('shows the right chevron when collapsed and the down chevron when expanded', () => {
        const props = baseProps();
        const { container, rerender } = render(
            <CaptionOpportunityGroupHeader {...props} isCollapsed />,
        );

        // Heroicons outline chevron paths as rendered today.
        const pathD = () =>
            Array.from(container.querySelectorAll('svg path')).map((p) => p.getAttribute('d'));
        expect(pathD()).toContain('m8.25 4.5 7.5 7.5-7.5 7.5');

        rerender(<CaptionOpportunityGroupHeader {...props} isCollapsed={false} />);

        expect(pathD()).toContain('m19.5 8.25-7.5 7.5-7.5-7.5');
        expect(pathD()).not.toContain('m8.25 4.5 7.5 7.5-7.5 7.5');
    });

    it('calls onToggleCollapse with the category when the header is clicked', () => {
        const props = baseProps();
        render(<CaptionOpportunityGroupHeader {...props} />);

        fireEvent.click(screen.getByText('Today'));

        expect(props.onToggleCollapse).toHaveBeenCalledTimes(1);
        expect(props.onToggleCollapse).toHaveBeenCalledWith('Today');
        expect(props.onToggleGroupSelect).not.toHaveBeenCalled();
    });

    it('calls onToggleGroupSelect with the category on button click, without toggling collapse', () => {
        const props = baseProps();
        render(<CaptionOpportunityGroupHeader {...props} />);

        fireEvent.click(screen.getByRole('button', { name: 'Select Group' }));

        expect(props.onToggleGroupSelect).toHaveBeenCalledTimes(1);
        expect(props.onToggleGroupSelect).toHaveBeenCalledWith('Today');
        // The button stops propagation, so the header collapse handler must not fire.
        expect(props.onToggleCollapse).not.toHaveBeenCalled();
    });
});
