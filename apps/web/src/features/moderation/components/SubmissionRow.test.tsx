// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SubmissionRow, type CommunitySubmission } from './SubmissionRow';

/**
 * Characterization tests for the submission row extracted from
 * CommunitySubmissionsQueue. Seam is the props interface: the submission,
 * parent-owned busy/rejecting/reason state, and the bundled row-action
 * handlers in; Card JSX out. The row owns no state of its own.
 */

function makeSubmission(overrides: Partial<CommunitySubmission> = {}): CommunitySubmission {
    return {
        id: 'sub-1',
        sourceUrl: 'https://example.com/job-posting',
        applyUrl: null,
        title: 'Backend Intern',
        company: 'Acme Corp',
        description: 'A great internship',
        status: 'PENDING_REVIEW',
        createdAt: '2026-01-15T10:30:00.000Z',
        extractedData: null,
        opportunityId: null,
        submittedBy: null,
        opportunity: null,
        ...overrides,
    };
}

function baseProps(overrides: Partial<Parameters<typeof SubmissionRow>[0]> = {}) {
    return {
        submission: makeSubmission(),
        busy: false,
        rejecting: false,
        rejectReason: '',
        handlers: {
            onStartReject: vi.fn(),
            onCancelReject: vi.fn(),
            onRejectReasonChange: vi.fn(),
            onApprove: vi.fn(),
            onReject: vi.fn(),
            onPreview: vi.fn(),
        },
        ...overrides,
    };
}

afterEach(() => { cleanup(); });

describe('SubmissionRow', () => {
    it('renders title, company, guest submitter with contact and formatted date, source link, and description', () => {
        render(
            <SubmissionRow
                {...baseProps({
                    submission: makeSubmission({
                        extractedData: { guestName: 'Jane Guest', guestContact: 'jane@example.com' },
                    }),
                })}
            />,
        );

        expect(screen.getByText('Backend Intern')).toBeTruthy();
        expect(screen.getByText(/Acme Corp/)).toBeTruthy();
        expect(screen.getByText(/Jane Guest \(guest · jane@example\.com\)/)).toBeTruthy();
        const sourceLink = screen.getByRole('link', { name: /example\.com\/job-posting/ });
        expect(sourceLink.getAttribute('href')).toBe('https://example.com/job-posting');
        expect(screen.getByText('A great internship')).toBeTruthy();
    });

    it('renders Details added and MCP badges when the flags are set', () => {
        render(
            <SubmissionRow
                {...baseProps({
                    submission: makeSubmission({
                        extractedData: { withDetails: true, submittedVia: 'mcp' },
                    }),
                })}
            />,
        );

        expect(screen.getByText('Details added')).toBeTruthy();
        expect(screen.getByText('MCP')).toBeTruthy();
    });

    it('omits badges, company, and description when absent; falls back to @username then Unknown submitter', () => {
        const { rerender } = render(
            <SubmissionRow
                {...baseProps({
                    submission: makeSubmission({
                        company: null,
                        description: null,
                        submittedBy: { id: 'u1', fullName: 'Jane User', username: 'jane', email: null },
                    }),
                })}
            />,
        );

        expect(screen.queryByText('Details added')).toBeNull();
        expect(screen.queryByText('MCP')).toBeNull();
        expect(screen.getByText(/@jane/)).toBeTruthy();

        rerender(<SubmissionRow {...baseProps()} />);
        expect(screen.getByText(/Unknown/)).toBeTruthy();
    });

    it('shows the stored rejection reason on rejected submissions', () => {
        render(
            <SubmissionRow
                {...baseProps({
                    submission: makeSubmission({
                        status: 'REJECTED',
                        extractedData: { rejectionReason: 'Link is dead' },
                    }),
                })}
            />,
        );

        expect(screen.getByText(/Reason: Link is dead/)).toBeTruthy();
    });

    it('fires approve, start-reject, and preview handlers for a pending submission', () => {
        const props = baseProps();
        render(<SubmissionRow {...props} />);

        fireEvent.click(screen.getByRole('button', { name: /Approve/ }));
        expect(props.handlers.onApprove).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByRole('button', { name: /Reject/ }));
        expect(props.handlers.onStartReject).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByRole('button', { name: /Preview/ }));
        expect(props.handlers.onPreview).toHaveBeenCalledTimes(1);
    });

    it('disables all actions and shows Working… while busy', () => {
        render(<SubmissionRow {...baseProps({ busy: true })} />);

        const approve = screen.getByRole('button', { name: /Working/ }) as HTMLButtonElement;
        expect(approve.disabled).toBe(true);
        expect((screen.getByRole('button', { name: /Reject/ }) as HTMLButtonElement).disabled).toBe(true);
        expect((screen.getByRole('button', { name: /Preview/ }) as HTMLButtonElement).disabled).toBe(true);
    });

    it('hides approve/reject for non-pending submissions and shows View only when published with an opportunity', () => {
        const props = baseProps({
            submission: makeSubmission({
                status: 'PUBLISHED',
                opportunity: { id: 'opp-1', slug: 'acme-backend-intern', title: 'Backend Intern', company: 'Acme Corp', status: 'PUBLISHED', deletedAt: null },
            }),
        });
        const { rerender } = render(<SubmissionRow {...props} />);

        expect(screen.queryByRole('button', { name: /Approve/ })).toBeNull();
        expect(screen.queryByRole('button', { name: /Reject/ })).toBeNull();
        expect(screen.getByRole('link', { name: 'View' }).getAttribute('href')).toBe('/jobs/acme-backend-intern');

        rerender(
            <SubmissionRow
                {...baseProps({ submission: makeSubmission({ status: 'PUBLISHED', opportunity: null }) })}
            />,
        );
        expect(screen.queryByRole('link', { name: 'View' })).toBeNull();
    });

    it('renders the rejection panel when rejecting, wiring reason input and confirm/cancel to handlers', () => {
        const props = baseProps({ rejecting: true, rejectReason: 'Incomplete details' });
        render(<SubmissionRow {...props} />);

        expect(screen.getByText('Reason (shown to the contributor)')).toBeTruthy();
        const input = screen.getByLabelText('Rejection reason') as HTMLInputElement;
        expect(input.id).toBe('reject-sub-1');
        expect(input.value).toBe('Incomplete details');
        expect(input.getAttribute('placeholder')).toBe('e.g. Link is dead or the role is not entry-level');

        fireEvent.change(input, { target: { value: 'Missing info' } });
        expect(props.handlers.onRejectReasonChange).toHaveBeenCalledWith('Missing info');

        fireEvent.click(screen.getByRole('button', { name: 'Confirm reject' }));
        expect(props.handlers.onReject).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(props.handlers.onCancelReject).toHaveBeenCalledTimes(1);
    });

    it('disables the rejection panel controls while busy', () => {
        render(<SubmissionRow {...baseProps({ rejecting: true, busy: true })} />);

        expect((screen.getByLabelText('Rejection reason') as HTMLInputElement).disabled).toBe(true);
        expect((screen.getByRole('button', { name: 'Confirm reject' }) as HTMLButtonElement).disabled).toBe(true);
        expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(true);
    });
});
