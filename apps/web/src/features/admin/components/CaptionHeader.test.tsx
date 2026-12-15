// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CaptionHeader } from './CaptionHeader';

/**
 * Characterization tests for the title/worker-status header extracted from
 * CaptionsTool. Seam is the props interface: worker status values, the
 * refresh callback, the admin flag, and the theme-switcher slot (passed as
 * a ReactNode so the bar itself never calls useTheme) in, JSX out.
 */

function baseProps() {
    return {
        statusLoading: false,
        workerOnline: false,
        workerUptime: null as number | null,
        onRefresh: vi.fn(),
        isAdmin: false,
        themeSwitcher: <span>theme-switcher-slot</span>,
    };
}

afterEach(() => { cleanup(); });

function buttonByTitle(container: HTMLElement, title: string): HTMLButtonElement {
    const btn = Array.from(container.querySelectorAll('button')).find((b) => b.getAttribute('title') === title);
    expect(btn, 'button with title ' + title).toBeTruthy();
    return btn!;
}

describe('CaptionHeader', () => {
    it('renders the title and subtitle with worker offline status in muted text when the worker is down', () => {
        const props = baseProps();
        const { container } = render(<CaptionHeader {...props} />);

        expect(screen.getByText('Social Captions Generator')).toBeTruthy();
        expect(screen.getByText('Generate & send captions to Telegram, X, LinkedIn.')).toBeTruthy();

        const status = screen.getByText('worker offline');
        expect(status.className).toContain('text-muted-foreground');
        expect(container.querySelector('svg.animate-spin')).toBeNull();
    });

    it('shows checking… with a spinning indicator while status is loading, even when the worker is online', () => {
        const props = baseProps();
        const { container } = render(<CaptionHeader {...props} statusLoading={true} workerOnline={true} workerUptime={125} />);

        const status = screen.getByText('checking…');
        expect(status.className).toContain('text-success');
        expect(container.querySelector('svg.animate-spin')).toBeTruthy();
        expect(screen.queryByText(/worker online/)).toBeNull();
    });

    it('renders worker online without an uptime suffix when workerUptime is null', () => {
        const props = baseProps();
        render(<CaptionHeader {...props} workerOnline={true} workerUptime={null} />);

        const status = screen.getByText('worker online');
        expect(status.className).toContain('text-success');
        expect(status.className).toContain('dark:text-success');
    });

    it('suffixes the formatted uptime when online, and treats an uptime of 0 as no suffix', () => {
        const props = baseProps();
        const { rerender } = render(<CaptionHeader {...props} workerOnline={true} workerUptime={125} />);
        expect(screen.getByText('worker online · 2m')).toBeTruthy();

        rerender(<CaptionHeader {...props} workerOnline={true} workerUptime={0} />);
        expect(screen.getByText('worker online')).toBeTruthy();
    });

    it('fires the refresh callback when the Refresh button is clicked', () => {
        const props = baseProps();
        const { container } = render(<CaptionHeader {...props} />);

        fireEvent.click(buttonByTitle(container, 'Refresh'));

        expect(props.onRefresh).toHaveBeenCalledTimes(1);
    });

    it('renders the theme-switcher slot for non-admins and hides it for admins', () => {
        const props = baseProps();
        const { rerender } = render(<CaptionHeader {...props} isAdmin={false} />);
        expect(screen.getByText('theme-switcher-slot')).toBeTruthy();

        rerender(<CaptionHeader {...props} isAdmin={true} />);
        expect(screen.queryByText('theme-switcher-slot')).toBeNull();
    });
});
