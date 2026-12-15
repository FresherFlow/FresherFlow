// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { LiveTicker } from './LiveTicker';

/**
 * Characterization tests for the live ticker extracted from
 * CategoryPageView. Seam is the props interface: ticker items in, marquee
 * anchors out. Duplication is as implemented: 1 item pads to 4 base copies,
 * 2 items alternate to 4, otherwise items pass through — then the base list
 * is doubled for the CSS loop. No aria-hidden deduplication exists.
 */

type TickerItem = { label: string; href: string; tag: string; tagColor: string };

const alpha: TickerItem = { label: 'Alpha Job', href: 'https://a.example.com/1', tag: 'New', tagColor: 'bg-success/10 text-success' };
const beta: TickerItem = { label: 'Beta Job', href: 'https://b.example.com/2', tag: 'Apply Now', tagColor: 'bg-primary/10' };
const gamma: TickerItem = { label: 'Gamma Job', href: 'https://c.example.com/3', tag: '', tagColor: '' };

afterEach(() => { cleanup(); });

function hrefs(container: HTMLElement): (string | null)[] {
    return Array.from(container.querySelectorAll('a')).map((a) => a.getAttribute('href'));
}

describe('LiveTicker', () => {
    it('renders a LIVE badge and doubled links for three items, suppressing Apply Now and empty tags', () => {
        const { container } = render(<LiveTicker items={[alpha, beta, gamma]} />);

        expect(screen.getByText('LIVE')).toBeTruthy();
        expect(hrefs(container)).toEqual([
            alpha.href,
            beta.href,
            gamma.href,
            alpha.href,
            beta.href,
            gamma.href,
        ]);
        expect(screen.getAllByText('Alpha Job')).toHaveLength(2);
        expect(screen.getAllByText('Gamma Job')).toHaveLength(2);

        const newChips = screen.getAllByText('New');
        expect(newChips).toHaveLength(2);
        expect(newChips[0]?.className).toContain('bg-success/10');
        expect(screen.queryByText('Apply Now')).toBeNull();

        const marquee = container.querySelector('.will-change-transform') as HTMLElement;
        // jsdom serializes the shorthand duration-first ('24s linear infinite ticker').
        expect(marquee.style.animation).toContain('24s');
        expect(marquee.style.animation).toContain('ticker');
    });

    it('pads a single item to four base copies (eight links after doubling) with a 28s animation', () => {
        const { container } = render(<LiveTicker items={[alpha]} />);

        expect(hrefs(container)).toHaveLength(8);
        expect(new Set(hrefs(container))).toEqual(new Set([alpha.href]));
        const marquee = container.querySelector('.will-change-transform') as HTMLElement;
        expect(marquee.style.animation).toContain('28s');
        expect(marquee.style.animation).toContain('ticker');
    });

    it('alternates two items to four base copies (eight links after doubling)', () => {
        const { container } = render(<LiveTicker items={[alpha, beta]} />);

        expect(hrefs(container)).toEqual([
            alpha.href,
            beta.href,
            alpha.href,
            beta.href,
            alpha.href,
            beta.href,
            alpha.href,
            beta.href,
        ]);
    });

    it('renders nothing when there are no items', () => {
        const { container } = render(<LiveTicker items={[]} />);

        expect(container.firstChild).toBeNull();
        expect(screen.queryByText('LIVE')).toBeNull();
    });
});
