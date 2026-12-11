// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContributeSheetDraftBanner } from './ContributeSheetDraftBanner';

afterEach(() => {
    cleanup();
});

const bannerProps = () => ({
    draftBanner: 'none' as const,
    hasDraft: false,
    onRestore: vi.fn(),
    onDiscard: vi.fn(),
});

describe('ContributeSheetDraftBanner', () => {
    it('offers to resume the draft when draftBanner is offer and a draft exists', () => {
        render(<ContributeSheetDraftBanner {...bannerProps()} draftBanner="offer" hasDraft />);

        expect(screen.getByText('Resume your draft?')).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Discard' })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Resume' })).toBeTruthy();
    });

    it('calls onRestore when Resume is clicked', () => {
        const props = bannerProps();
        render(<ContributeSheetDraftBanner {...props} draftBanner="offer" hasDraft />);

        fireEvent.click(screen.getByRole('button', { name: 'Resume' }));

        expect(props.onRestore).toHaveBeenCalledTimes(1);
        expect(props.onDiscard).not.toHaveBeenCalled();
    });

    it('calls onDiscard when Discard is clicked', () => {
        const props = bannerProps();
        render(<ContributeSheetDraftBanner {...props} draftBanner="offer" hasDraft />);

        fireEvent.click(screen.getByRole('button', { name: 'Discard' }));

        expect(props.onDiscard).toHaveBeenCalledTimes(1);
        expect(props.onRestore).not.toHaveBeenCalled();
    });

    it('does not offer resume when there is no draft, even if draftBanner is offer', () => {
        render(<ContributeSheetDraftBanner {...bannerProps()} draftBanner="offer" hasDraft={false} />);

        expect(screen.queryByText('Resume your draft?')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull();
    });

    it('renders nothing when draftBanner is none, even if a draft exists', () => {
        render(<ContributeSheetDraftBanner {...bannerProps()} draftBanner="none" hasDraft />);

        expect(screen.queryByText('Resume your draft?')).toBeNull();
        expect(screen.queryByText('Draft restored.')).toBeNull();
    });

    it('shows the restored status when draftBanner is restored', () => {
        render(<ContributeSheetDraftBanner {...bannerProps()} draftBanner="restored" hasDraft />);

        expect(screen.getByRole('status').textContent).toBe('Draft restored.');
        expect(screen.queryByText('Resume your draft?')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
    });

    it('shows the restored status regardless of hasDraft', () => {
        render(<ContributeSheetDraftBanner {...bannerProps()} draftBanner="restored" hasDraft={false} />);

        expect(screen.getByRole('status').textContent).toBe('Draft restored.');
    });
});
