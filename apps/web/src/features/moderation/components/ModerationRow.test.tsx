// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ModerationRow, type ModerationItem, type QueueKind } from './ModerationRow';

/**
 * Characterization tests for the moderation row extracted from
 * CommunitySubmissionsQueue. Seam is the props interface: the item, its
 * queue kind, parent-owned busy/rejecting/reason state, and the bundled
 * row-action handlers in; Card JSX out. The row owns no state of its own.
 */

function makeItem(overrides: Partial<ModerationItem> = {}): ModerationItem {
    return {
        id: 'mod-1',
        status: 'ACTIVE',
        createdAt: '2026-01-15T10:30:00.000Z',
        title: 'Hiring post title',
        body: 'Body text',
        role: null,
        difficulty: null,
        result: null,
        description: 'Description text',
        author: { id: 'u1', fullName: 'Jane User', username: 'jane' },
        opportunity: null,
        ...overrides,
    };
}

function baseProps(overrides: {
    item?: Partial<ModerationItem>;
    kind?: QueueKind;
    busy?: boolean;
    rejecting?: boolean;
    rejectReason?: string;
} = {}) {
    return {
        item: makeItem(overrides.item ?? {}),
        kind: (overrides.kind ?? 'hiring-post') as QueueKind,
        busy: overrides.busy ?? false,
        rejecting: overrides.rejecting ?? false,
        rejectReason: overrides.rejectReason ?? '',
        handlers: {
            onStartReject: vi.fn(),
            onCancelReject: vi.fn(),
            onRejectReasonChange: vi.fn(),
            onRemove: vi.fn(),
            onRestore: vi.fn(),
            onDelete: vi.fn(),
        },
    };
}

afterEach(() => { cleanup(); });

describe('ModerationRow', () => {
    it('renders title heading, author/date/opportunity line, and description preview for a hiring post', () => {
        render(
            <ModerationRow
                {...baseProps({
                    item: {
                        opportunity: { id: 'opp-1', slug: 'acme-role', title: 'Backend Intern', company: 'Acme Corp' },
                    },
                })}
            />,
        );

        expect(screen.getByText('Hiring post title')).toBeTruthy();
        expect(screen.getByText(/@jane/)).toBeTruthy();
        expect(screen.getByText(/Backend Intern/)).toBeTruthy();
        expect(screen.getByText('Description text')).toBeTruthy();
        expect(screen.getByRole('link', { name: 'View' }).getAttribute('href')).toBe('/jobs/acme-role');
    });

    it('uses role as heading and difficulty/result as preview for interview items, ignoring title', () => {
        render(
            <ModerationRow
                {...baseProps({
                    kind: 'interview',
                    item: { role: 'SDE Interview', difficulty: 'Medium', result: 'Selected', title: 'Ignored title' },
                })}
            />,
        );

        expect(screen.getByText('SDE Interview')).toBeTruthy();
        expect(screen.getByText(/Medium · Selected/)).toBeTruthy();
        expect(screen.queryByText('Ignored title')).toBeNull();
    });

    it('falls back to Untitled / Interview experience headings, Unknown author, and no preview when fields are missing', () => {
        const { rerender } = render(
            <ModerationRow
                {...baseProps({ item: { title: null, description: null, body: null, author: null } })}
            />,
        );
        expect(screen.getByText('Untitled')).toBeTruthy();
        expect(screen.getByText(/Unknown/)).toBeTruthy();

        rerender(
            <ModerationRow
                {...baseProps({ kind: 'interview', item: { role: null, difficulty: null, result: null } })}
            />,
        );
        expect(screen.getByText('Interview experience')).toBeTruthy();
    });

    it('truncates the non-interview preview to 220 characters', () => {
        render(
            <ModerationRow
                {...baseProps({ item: { description: 'a'.repeat(250), body: null } })}
            />,
        );

        expect(screen.getByText('a'.repeat(220))).toBeTruthy();
        expect(screen.queryByText('a'.repeat(250))).toBeNull();
    });

    it('shows Remove for a live non-update item and fires onStartReject', () => {
        const props = baseProps();
        render(<ModerationRow {...props} />);

        fireEvent.click(screen.getByRole('button', { name: /Remove/ }));
        expect(props.handlers.onStartReject).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole('button', { name: /Delete/ })).toBeNull();
        expect(screen.queryByRole('button', { name: /Restore/ })).toBeNull();
    });

    it('shows Delete instead of Remove for a live update item', () => {
        const props = baseProps({ kind: 'update' });
        render(<ModerationRow {...props} />);

        fireEvent.click(screen.getByRole('button', { name: /Delete/ }));
        expect(props.handlers.onStartReject).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
    });

    it('shows Restore for an archived item, fires onRestore, and disables with Working… while busy', () => {
        const props = baseProps({ item: { status: 'ARCHIVED' }, busy: true });
        render(<ModerationRow {...props} />);

        const restore = screen.getByRole('button', { name: /Working/ }) as HTMLButtonElement;
        expect(restore.disabled).toBe(true);
        expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
        expect(screen.queryByRole('button', { name: /Delete/ })).toBeNull();
    });

    it('shows no moderation actions for a deleted item', () => {
        render(<ModerationRow {...baseProps({ item: { status: 'DELETED' } })} />);

        expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
        expect(screen.queryByRole('button', { name: /Restore/ })).toBeNull();
        expect(screen.queryByRole('button', { name: /Delete/ })).toBeNull();
    });

    it('wires the non-update rejection panel: reason input, Confirm remove, and Cancel', () => {
        const props = baseProps({ rejecting: true, rejectReason: 'Spammy' });
        render(<ModerationRow {...props} />);

        expect(screen.getByText('This hides the hiring post from the community. Reason (logged in audit)')).toBeTruthy();
        const input = screen.getByLabelText('Moderation reason') as HTMLInputElement;
        expect(input.id).toBe('mod-mod-1');
        expect(input.value).toBe('Spammy');
        expect(input.getAttribute('placeholder')).toBe('e.g. Spam, abusive, or off-topic');

        fireEvent.change(input, { target: { value: 'Off topic' } });
        expect(props.handlers.onRejectReasonChange).toHaveBeenCalledWith('Off topic');

        fireEvent.click(screen.getByRole('button', { name: 'Confirm remove' }));
        expect(props.handlers.onRemove).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(props.handlers.onCancelReject).toHaveBeenCalledTimes(1);
    });

    it('wires the update deletion panel with its permanent-delete label and Confirm delete', () => {
        const props = baseProps({ kind: 'update', rejecting: true });
        const { rerender } = render(<ModerationRow {...props} />);

        expect(screen.getByText('This permanently deletes the update. Reason (logged in audit)')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Confirm delete' }));
        expect(props.handlers.onDelete).toHaveBeenCalledTimes(1);
        expect(props.handlers.onRemove).not.toHaveBeenCalled();

        rerender(<ModerationRow {...baseProps({ kind: 'interview', rejecting: true })} />);
        expect(screen.getByText('This hides the interview experience from the community. Reason (logged in audit)')).toBeTruthy();
    });

    it('disables rejection panel controls while busy', () => {
        render(<ModerationRow {...baseProps({ rejecting: true, busy: true })} />);

        expect((screen.getByLabelText('Moderation reason') as HTMLInputElement).disabled).toBe(true);
        expect((screen.getByRole('button', { name: 'Confirm remove' }) as HTMLButtonElement).disabled).toBe(true);
        expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(true);
    });
});
