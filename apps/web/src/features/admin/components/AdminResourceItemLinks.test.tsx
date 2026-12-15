// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import type { ResourceItem } from '@fresherflow/types';
import { afterEach, describe, expect, it } from 'vitest';

import { AdminResourceItemLinks } from './AdminResourceItemLinks';

/**
 * Characterization tests for the resource item links extracted from
 * AdminResourcesClient. Seam is the props interface: admin-entered URLs are
 * gated through toSafeOutboundUrl (http(s) only, scheme-less hosts get
 * https) — safe URLs render anchors, rejected ones render plain text.
 */

function makeItem(overrides: Partial<ResourceItem> = {}): ResourceItem {
    return {
        id: 'item-1',
        title: 'Syllabus PDF',
        url: 'https://board.example.com/syllabus.pdf',
        ...overrides,
    } as unknown as ResourceItem;
}

afterEach(() => { cleanup(); });

describe('AdminResourceItemLinks', () => {
    it('renders safe http(s) links as anchors with normalized hrefs', () => {
        render(
            <AdminResourceItemLinks
                items={[
                    makeItem(),
                    makeItem({ id: 'item-2', title: 'Portal', url: 'https://example.com' }),
                ]}
            />,
        );

        const syllabus = screen.getByRole('link', { name: /Syllabus PDF/ });
        expect(syllabus.getAttribute('href')).toBe('https://board.example.com/syllabus.pdf');
        expect(syllabus.getAttribute('target')).toBe('_blank');
        expect(syllabus.getAttribute('rel')).toBe('noopener noreferrer');

        // toSafeOutboundUrl normalizes through URL#toString (trailing slash).
        expect(screen.getByRole('link', { name: /Portal/ }).getAttribute('href')).toBe('https://example.com/');
    });

    it('gives scheme-less hosts an https prefix', () => {
        render(
            <AdminResourceItemLinks
                items={[makeItem({ title: 'Careers', url: 'example.com/careers' })]}
            />,
        );

        expect(screen.getByRole('link', { name: /Careers/ }).getAttribute('href')).toBe('https://example.com/careers');
    });

    it('renders unsafe schemes as plain rejected text instead of anchors', () => {
        render(
            <AdminResourceItemLinks
                items={[
                    makeItem({ title: 'Click me', url: 'javascript:alert(1)' }),
                    makeItem({ id: 'item-2', title: 'Data link', url: 'data:text/html;base64,x' }),
                ]}
            />,
        );

        expect(screen.queryByRole('link')).toBeNull();
        expect(screen.getByText('Click me')).toBeTruthy();
        expect(screen.getByText('Data link')).toBeTruthy();
        expect(screen.getAllByTitle('Link rejected: not an http(s) URL')).toHaveLength(2);
    });

    it('shows only the first two items and a +N more chip for the rest', () => {
        render(
            <AdminResourceItemLinks
                items={[
                    makeItem({ id: 'item-1', title: 'One' }),
                    makeItem({ id: 'item-2', title: 'Two' }),
                    makeItem({ id: 'item-3', title: 'Three' }),
                    makeItem({ id: 'item-4', title: 'Four' }),
                ]}
            />,
        );

        expect(screen.getAllByRole('link')).toHaveLength(2);
        expect(screen.getByText('+2 more')).toBeTruthy();
        expect(screen.queryByText('Three')).toBeNull();
        expect(screen.queryByText('Four')).toBeNull();
    });

    it('renders an empty container for no items', () => {
        const { container } = render(<AdminResourceItemLinks items={[]} />);

        expect(container.firstChild).toBeTruthy();
        expect(screen.queryAllByRole('link')).toHaveLength(0);
        expect(container.textContent).toBe('');
    });
});
