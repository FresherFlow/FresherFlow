// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CaptionMobileBulkFab } from './CaptionMobileBulkFab';

/**
 * Characterization tests for the mobile bulk FAB extracted from
 * CaptionsTool. Seam is the props interface: the parent owns the bulk
 * modal open state and passes the selected count; this component only
 * renders the floating button (disabled with a plain "Bulk" label at
 * zero selections, "Bulk (n)" otherwise).
 */

function baseProps() {
    return {
        selectedCount: 0,
        onOpen: vi.fn(),
    };
}

afterEach(() => { cleanup(); });

describe('CaptionMobileBulkFab', () => {
    it('renders the mobile-only fixed wrapper with a disabled plain Bulk button at zero selections', () => {
        const props = baseProps();
        const { container } = render(<CaptionMobileBulkFab {...props} />);

        const wrapper = container.firstChild as HTMLElement;
        expect(wrapper.className).toContain('fixed');
        expect(wrapper.className).toContain('lg:hidden');

        const button = screen.getByRole('button', { name: 'Bulk' }) as HTMLButtonElement;
        expect(button.disabled).toBe(true);
        expect(button.getAttribute('title')).toBe('Bulk caption');
    });

    it('renders an enabled Bulk (n) button with the selection count', () => {
        const props = baseProps();
        render(<CaptionMobileBulkFab {...props} selectedCount={3} />);

        const button = screen.getByRole('button', { name: 'Bulk (3)' }) as HTMLButtonElement;
        expect(button.disabled).toBe(false);
    });

    it('fires onOpen when the enabled button is clicked', () => {
        const props = baseProps();
        render(<CaptionMobileBulkFab {...props} selectedCount={2} />);

        fireEvent.click(screen.getByRole('button', { name: 'Bulk (2)' }));

        expect(props.onOpen).toHaveBeenCalledTimes(1);
    });

    it('flips label and disabled state as the count crosses zero', () => {
        const props = baseProps();
        const { rerender } = render(<CaptionMobileBulkFab {...props} selectedCount={3} />);
        expect((screen.getByRole('button', { name: 'Bulk (3)' }) as HTMLButtonElement).disabled).toBe(false);

        rerender(<CaptionMobileBulkFab {...props} selectedCount={0} />);
        expect((screen.getByRole('button', { name: 'Bulk' }) as HTMLButtonElement).disabled).toBe(true);
    });
});
