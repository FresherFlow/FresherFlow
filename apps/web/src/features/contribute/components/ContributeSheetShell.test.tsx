// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContributeSheetShell } from './ContributeSheetShell';
import { TYPE_META } from './contributeSheetConstants';

afterEach(() => {
    cleanup();
});

const shellProps = () => ({
    open: true,
    onOpenChange: vi.fn(),
    submitting: false,
    meta: TYPE_META.JOB,
});

describe('ContributeSheetShell', () => {
    it('renders the JOB meta title and description in the header', () => {
        render(
            <ContributeSheetShell {...shellProps()} meta={TYPE_META.JOB}>
                <p>Sheet body sentinel</p>
            </ContributeSheetShell>,
        );

        expect(screen.getByRole('heading', { name: 'Share a job or internship' })).toBeTruthy();
        expect(
            screen.getByText('Paste the official link. A moderator reviews it before it goes live.'),
        ).toBeTruthy();
    });

    it('renders the WALKIN meta title and description in the header', () => {
        render(
            <ContributeSheetShell {...shellProps()} meta={TYPE_META.WALKIN}>
                <p>Sheet body sentinel</p>
            </ContributeSheetShell>,
        );

        expect(screen.getByRole('heading', { name: 'Share a walk-in drive' })).toBeTruthy();
        expect(
            screen.getByText('Direct hiring drive with a date and venue. Reviewed before it goes live.'),
        ).toBeTruthy();
        expect(screen.queryByText('Share a job or internship')).toBeNull();
    });

    it('renders the INTERVIEW_EXPERIENCE meta title and description in the header', () => {
        render(
            <ContributeSheetShell {...shellProps()} meta={TYPE_META.INTERVIEW_EXPERIENCE}>
                <p>Sheet body sentinel</p>
            </ContributeSheetShell>,
        );

        expect(screen.getByRole('heading', { name: 'Share an interview experience' })).toBeTruthy();
        expect(
            screen.getByText('Help your batch know what to expect: rounds, questions, result.'),
        ).toBeTruthy();
    });

    it('renders whatever meta it is given, rather than looking a type up itself', () => {
        render(
            <ContributeSheetShell
                {...shellProps()}
                meta={{ title: 'Custom contribute title', description: 'Custom contribute description' }}
            >
                <p>Sheet body sentinel</p>
            </ContributeSheetShell>,
        );

        expect(screen.getByRole('heading', { name: 'Custom contribute title' })).toBeTruthy();
        expect(screen.getByText('Custom contribute description')).toBeTruthy();
    });

    it('falls back to the Contribute title and no description text when meta is null', () => {
        render(
            <ContributeSheetShell {...shellProps()} meta={null}>
                <p>Sheet body sentinel</p>
            </ContributeSheetShell>,
        );

        const heading = screen.getByRole('heading', { name: 'Contribute' });
        expect(heading).toBeTruthy();
        expect(
            screen.queryByText('Paste the official link. A moderator reviews it before it goes live.'),
        ).toBeNull();
        // Radix still mounts a (empty) description element so the dialog stays described.
        const header = heading.parentElement;
        expect(header?.getAttribute('class')).toContain(
            'shrink-0 border-b border-border px-6 pb-4 pr-12 pt-5 text-left',
        );
        expect(header?.children[1]?.textContent).toBe('');
    });

    it('keeps the header classes and renders children inside the sheet content', () => {
        render(
            <ContributeSheetShell {...shellProps()}>
                <p>Sheet body sentinel</p>
            </ContributeSheetShell>,
        );

        expect(screen.getByText('Sheet body sentinel')).toBeTruthy();

        const heading = screen.getByRole('heading', { name: 'Share a job or internship' });
        expect(heading.parentElement?.getAttribute('class')).toContain(
            'shrink-0 border-b border-border px-6 pb-4 pr-12 pt-5 text-left',
        );

        const content = document.querySelector('[data-slot="sheet-content"]');
        expect(content).toBeTruthy();
        expect(content?.getAttribute('class')).toContain('flex w-full flex-col gap-0 p-0 sm:max-w-[640px]');
        expect(content?.contains(screen.getByText('Sheet body sentinel'))).toBe(true);
    });

    it('shows the new meta when meta changes', () => {
        const props = shellProps();
        const { rerender } = render(
            <ContributeSheetShell {...props} meta={TYPE_META.JOB}>
                <p>Sheet body sentinel</p>
            </ContributeSheetShell>,
        );

        rerender(
            <ContributeSheetShell {...props} meta={TYPE_META.WALKIN}>
                <p>Sheet body sentinel</p>
            </ContributeSheetShell>,
        );

        expect(screen.getByRole('heading', { name: 'Share a walk-in drive' })).toBeTruthy();
        expect(screen.queryByRole('heading', { name: 'Share a job or internship' })).toBeNull();
    });

    it('renders nothing of the header or children when closed', () => {
        render(
            <ContributeSheetShell {...shellProps()} open={false}>
                <p>Sheet body sentinel</p>
            </ContributeSheetShell>,
        );

        expect(screen.queryByRole('heading', { name: 'Share a job or internship' })).toBeNull();
        expect(screen.queryByText('Sheet body sentinel')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    });

    it('presents its own Close button from the sheet content', () => {
        render(
            <ContributeSheetShell {...shellProps()}>
                <p>Sheet body sentinel</p>
            </ContributeSheetShell>,
        );

        expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
    });

    it('calls onOpenChange with false when Close is clicked and not submitting', () => {
        const props = shellProps();
        render(
            <ContributeSheetShell {...props}>
                <p>Sheet body sentinel</p>
            </ContributeSheetShell>,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Close' }));

        expect(props.onOpenChange).toHaveBeenCalledTimes(1);
        expect(props.onOpenChange).toHaveBeenCalledWith(false);
    });

    it('blocks the close while submitting, so onOpenChange is not called', () => {
        const props = shellProps();
        render(
            <ContributeSheetShell {...props} submitting>
                <p>Sheet body sentinel</p>
            </ContributeSheetShell>,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Close' }));

        expect(props.onOpenChange).not.toHaveBeenCalled();
        expect(screen.getByRole('heading', { name: 'Share a job or internship' })).toBeTruthy();
    });
});
