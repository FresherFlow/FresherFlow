// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContributeSheetOutcome } from './ContributeSheetOutcome';

afterEach(() => {
    cleanup();
});

describe('ContributeSheetOutcome', () => {
    it('shows the pending-review message for a newly created submission', () => {
        render(<ContributeSheetOutcome outcome={{ kind: 'created', slug: 'acme-swe' }} onDone={vi.fn()} />);

        expect(screen.getByText('Pending review')).toBeTruthy();
        expect(screen.getByRole('heading', { name: 'Submission received' })).toBeTruthy();
        expect(
            screen.getByText(
                'It has not been published yet. It appears in listings only after a moderator approves it.',
            ),
        ).toBeTruthy();
        expect(screen.getByText(/Your share appears under/)).toBeTruthy();
        expect(screen.queryByRole('link', { name: 'View listing' })).toBeNull();
    });

    it('shows the already-listed message and links to the existing listing', () => {
        render(
            <ContributeSheetOutcome
                outcome={{ kind: 'existing', slug: 'acme-software-engineer-2026' }}
                onDone={vi.fn()}
            />,
        );

        expect(screen.getByText('Already listed')).toBeTruthy();
        expect(
            screen.getByRole('heading', { name: 'Looks like we already have this one' }),
        ).toBeTruthy();
        expect(screen.getByText('We folded your link into the existing listing.')).toBeTruthy();

        const link = screen.getByRole('link', { name: 'View listing' });
        expect(link.getAttribute('href')).toBe('/jobs/acme-software-engineer-2026');
        expect(screen.queryByText('Pending review')).toBeNull();
    });

    it('shows the experience-received message for an interview experience', () => {
        render(<ContributeSheetOutcome outcome={{ kind: 'iex' }} onDone={vi.fn()} />);

        expect(screen.getByText('Pending review')).toBeTruthy();
        expect(screen.getByRole('heading', { name: 'Experience received' })).toBeTruthy();
        expect(screen.queryByRole('link', { name: 'View listing' })).toBeNull();
    });

    it('calls onDone when the Done button is clicked', () => {
        const onDone = vi.fn();
        render(<ContributeSheetOutcome outcome={{ kind: 'created', slug: 'acme-swe' }} onDone={onDone} />);

        fireEvent.click(screen.getByRole('button', { name: 'Done' }));

        expect(onDone).toHaveBeenCalledTimes(1);
    });
});
