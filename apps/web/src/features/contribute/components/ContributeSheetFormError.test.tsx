// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { ContributeSheetFormError } from './ContributeSheetFormError';

afterEach(() => {
    cleanup();
});

const formErrorProps = () => ({
    error: 'A job link and a title are required.' as string | null,
    errorRef: createRef<HTMLDivElement>(),
});

describe('ContributeSheetFormError', () => {
    it('renders the current error message with the try-again hint', () => {
        render(<ContributeSheetFormError {...formErrorProps()} />);

        expect(screen.getByText('A job link and a title are required.')).toBeTruthy();
        expect(
            screen.getByText('Fix the highlighted field below and try again.'),
        ).toBeTruthy();
    });

    it('renders the error as an assertive alert carrying the cs-form-error id the form describes itself by', () => {
        const props = formErrorProps();
        render(<ContributeSheetFormError {...props} />);

        const alert = screen.getByRole('alert');
        expect(alert.getAttribute('id')).toBe('cs-form-error');
        expect(alert.getAttribute('aria-live')).toBe('assertive');
        expect(alert.getAttribute('class')).toContain(
            'rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2.5',
        );
        expect(screen.getByText('A job link and a title are required.').getAttribute('class')).toBe(
            'text-[13px] font-medium text-destructive',
        );
        expect(
            screen
                .getByText('Fix the highlighted field below and try again.')
                .getAttribute('class'),
        ).toBe('mt-0.5 text-xs text-muted-foreground');
        // The parent form points aria-describedby at this id while an error shows.
        expect(document.getElementById('cs-form-error')).toBe(alert);
    });

    it('renders nothing when there is no error', () => {
        const props = formErrorProps();
        const { container } = render(<ContributeSheetFormError {...props} error={null} />);

        expect(container.firstChild).toBeNull();
        expect(screen.queryByRole('alert')).toBeNull();
        expect(document.getElementById('cs-form-error')).toBeNull();
        expect(props.errorRef.current).toBeNull();
    });

    it('attaches the parent errorRef to the alert element so the parent scroll effect can reach it', () => {
        const props = formErrorProps();
        render(<ContributeSheetFormError {...props} />);

        expect(props.errorRef.current).toBe(screen.getByRole('alert'));
        expect(props.errorRef.current?.getAttribute('id')).toBe('cs-form-error');
    });

    it('shows the new error when the error changes and disappears when it clears', () => {
        const props = formErrorProps();
        const { rerender } = render(<ContributeSheetFormError {...props} />);

        rerender(
            <ContributeSheetFormError {...props} error="Drive dates and venue address are required." />,
        );
        expect(screen.getByText('Drive dates and venue address are required.')).toBeTruthy();
        expect(screen.queryByText('A job link and a title are required.')).toBeNull();

        rerender(<ContributeSheetFormError {...props} error={null} />);
        expect(screen.queryByRole('alert')).toBeNull();
        expect(props.errorRef.current).toBeNull();
    });
});
