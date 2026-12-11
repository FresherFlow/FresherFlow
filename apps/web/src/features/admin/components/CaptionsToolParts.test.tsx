// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
    LinkedInBrandIcon,
    PillDropdown,
    TelegramBrandIcon,
    WhatsAppBrandIcon,
    XBrandIcon,
} from './CaptionsToolParts';

// PillDropdown scrolls the focused option into view on open; jsdom has no
// layout engine, so stub it like a real browser would provide it.
beforeAll(() => {
    HTMLElement.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
    cleanup();
});

describe('brand icons', () => {
    const cases = [
        { name: 'Telegram', Icon: TelegramBrandIcon, fill: 'var(--color-brand-telegram)' },
        { name: 'WhatsApp', Icon: WhatsAppBrandIcon, fill: 'var(--color-brand-whatsapp)' },
        { name: 'LinkedIn', Icon: LinkedInBrandIcon, fill: 'var(--color-brand-linkedin)' },
        { name: 'X', Icon: XBrandIcon, fill: 'currentColor' },
    ];

    for (const { name, Icon, fill } of cases) {
        it(`renders a single-path svg for ${name} with its brand fill`, () => {
            const { container } = render(<Icon className="w-4 h-4" />);

            const svg = container.querySelector('svg');
            expect(svg).toBeTruthy();
            expect(svg?.getAttribute('viewBox')).toBe('0 0 24 24');
            expect(svg?.getAttribute('fill')).toBe(fill);
            expect(svg?.getAttribute('class')).toBe('w-4 h-4');

            const paths = container.querySelectorAll('path');
            expect(paths.length).toBe(1);
            expect(paths[0].getAttribute('d')?.length).toBeGreaterThan(50);
        });

        it(`renders ${name} without a className`, () => {
            const { container } = render(<Icon />);
            expect(container.querySelector('svg')).toBeTruthy();
            expect(container.querySelectorAll('path').length).toBe(1);
        });
    }
});

describe('PillDropdown', () => {
    it('shows the label and current value, with options closed initially', () => {
        render(
            <PillDropdown label="AM/PM" value="AM" options={['AM', 'PM']} onChange={vi.fn()} />,
        );

        expect(screen.getByText('AM/PM')).toBeTruthy();
        expect(screen.getByRole('button', { name: /AM/ })).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'PM' })).toBeNull();
    });

    it('opens its options on click and calls onChange with the picked value', () => {
        const onChange = vi.fn();
        render(<PillDropdown value="AM" options={['AM', 'PM']} onChange={onChange} />);

        fireEvent.click(screen.getByRole('button', { name: /AM/ }));

        // The trigger still shows the controlled value 'AM', so 'AM' matches
        // both the trigger and the AM option; 'PM' is the option alone.
        expect(screen.getAllByRole('button', { name: 'AM' }).length).toBe(2);
        expect(screen.getByRole('button', { name: 'PM' })).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: 'PM' }));

        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith('PM');
        // Picking a value closes the menu again.
        expect(screen.queryByRole('button', { name: 'PM' })).toBeNull();
    });

    it('calls onChange with AM when the AM option is picked', () => {
        const onChange = vi.fn();
        render(<PillDropdown value="PM" options={['AM', 'PM']} onChange={onChange} />);

        fireEvent.click(screen.getByRole('button', { name: /PM/ }));
        fireEvent.click(screen.getByRole('button', { name: 'AM' }));

        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith('AM');
    });
});
