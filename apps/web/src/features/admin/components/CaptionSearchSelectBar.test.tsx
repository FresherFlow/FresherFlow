// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CaptionSearchSelectBar } from './CaptionSearchSelectBar';

/**
 * Characterization tests for the search/select-all bar extracted from
 * CaptionsTool. Seam is the props interface: the parent owns the search
 * query, the select-all handler, and the all-filtered-selected predicate
 * (selectedOppIds.length === filteredOpportunities.length, as implemented
 * inline); this component only renders the input and toggle button.
 */

function baseProps() {
    return {
        searchQuery: '',
        onSearchQueryChange: vi.fn(),
        isAllFilteredSelected: false,
        onSelectAll: vi.fn(),
    };
}

afterEach(() => { cleanup(); });

describe('CaptionSearchSelectBar', () => {
    it('renders the search input with its placeholder and current query value', () => {
        const props = baseProps();
        render(<CaptionSearchSelectBar {...props} searchQuery="acme" />);

        const input = screen.getByPlaceholderText('Search by company or role...') as HTMLInputElement;
        expect(input.type).toBe('text');
        expect(input.value).toBe('acme');
        expect(input.className).toContain('pl-9');
    });

    it('reports typed text through onSearchQueryChange with the new value', () => {
        const props = baseProps();
        render(<CaptionSearchSelectBar {...props} />);

        const input = screen.getByPlaceholderText('Search by company or role...');
        fireEvent.change(input, { target: { value: 'globex' } });

        expect(props.onSearchQueryChange).toHaveBeenCalledTimes(1);
        expect(props.onSearchQueryChange).toHaveBeenCalledWith('globex');
    });

    it('shows Select All when not every filtered opportunity is selected and calls the handler on click', () => {
        const props = baseProps();
        render(<CaptionSearchSelectBar {...props} isAllFilteredSelected={false} />);

        const button = screen.getByRole('button', { name: 'Select All' });
        expect(button.className).toContain('shrink-0');
        fireEvent.click(button);

        expect(props.onSelectAll).toHaveBeenCalledTimes(1);
    });

    it('shows Clear All when every filtered opportunity is selected and still calls the same handler on click', () => {
        const props = baseProps();
        const { rerender } = render(<CaptionSearchSelectBar {...props} isAllFilteredSelected={false} />);
        expect(screen.queryByRole('button', { name: 'Clear All' })).toBeNull();

        rerender(<CaptionSearchSelectBar {...props} isAllFilteredSelected={true} />);
        const button = screen.getByRole('button', { name: 'Clear All' });
        fireEvent.click(button);

        expect(props.onSelectAll).toHaveBeenCalledTimes(1);
    });
});
