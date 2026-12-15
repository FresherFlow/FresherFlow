// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContributeSheetSubmitFooter } from './ContributeSheetSubmitFooter';

afterEach(() => {
    cleanup();
});

const footerProps = () => ({
    submitting: false,
    type: 'JOB' as const,
});

describe('ContributeSheetSubmitFooter', () => {
    it('renders the Share for review CTA for a job when not submitting', () => {
        render(<ContributeSheetSubmitFooter {...footerProps()} type="JOB" />);

        const button = screen.getByRole('button', { name: 'Share for review' });
        expect(button).toBeTruthy();
        expect((button as HTMLButtonElement).disabled).toBe(false);
        expect(button.getAttribute('type')).toBe('submit');
    });

    it('renders the Share for review CTA for a walk-in when not submitting', () => {
        render(<ContributeSheetSubmitFooter {...footerProps()} type="WALKIN" />);

        const button = screen.getByRole('button', { name: 'Share for review' });
        expect((button as HTMLButtonElement).disabled).toBe(false);
        expect(screen.queryByRole('button', { name: 'Submit experience' })).toBeNull();
    });

    it('renders the Submit experience CTA for an interview experience when not submitting', () => {
        render(<ContributeSheetSubmitFooter {...footerProps()} type="INTERVIEW_EXPERIENCE" />);

        const button = screen.getByRole('button', { name: 'Submit experience' });
        expect((button as HTMLButtonElement).disabled).toBe(false);
        expect(screen.queryByRole('button', { name: 'Share for review' })).toBeNull();
    });

    it('shows Sharing and disables the button while submitting a job', () => {
        render(<ContributeSheetSubmitFooter {...footerProps()} type="JOB" submitting />);

        const button = screen.getByRole('button', { name: 'Sharing…' });
        expect((button as HTMLButtonElement).disabled).toBe(true);
        expect(screen.queryByRole('button', { name: 'Share for review' })).toBeNull();
    });

    it('shows Sharing and disables the button while submitting an interview experience', () => {
        render(
            <ContributeSheetSubmitFooter {...footerProps()} type="INTERVIEW_EXPERIENCE" submitting />,
        );

        const button = screen.getByRole('button', { name: 'Sharing…' });
        expect((button as HTMLButtonElement).disabled).toBe(true);
        expect(screen.queryByRole('button', { name: 'Submit experience' })).toBeNull();
    });

    it('submits the enclosing form when clicked, rather than handling a click itself', () => {
        const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
        render(
            <form onSubmit={onSubmit}>
                <ContributeSheetSubmitFooter {...footerProps()} type="JOB" />
            </form>,
        );

        const button = screen.getByRole('button', { name: 'Share for review' });
        expect(button.getAttribute('type')).toBe('submit');

        fireEvent.click(button);

        expect(onSubmit).toHaveBeenCalledTimes(1);
    });
});
