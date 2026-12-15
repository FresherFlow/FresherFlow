// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ActionType, type User } from '@fresherflow/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GovernmentApplyPortal } from './GovernmentJobDetailPartsPortal';

afterEach(() => {
    cleanup();
});
describe('GovernmentApplyPortal', () => {
    const user = { id: 'user-1' } as unknown as User;

    function baseProps() {
        return {
            details: {},
            applyLink: undefined,
            hasApplyLink: false,
            listingState: 'ACTIVE',
            onApply: vi.fn(),
            isSaved: false,
            onToggleSave: vi.fn(),
            onShare: vi.fn(),
            onCopyLink: vi.fn(),
            isMounted: true,
            user: null,
            tracker: {
                options: [
                    { key: ActionType.APPLIED, label: 'Applied' },
                    { key: ActionType.INTERVIEWED, label: 'Interviewed' },
                ],
                currentAction: null,
                isUpdatingAction: false,
                onSetAction: vi.fn(),
            },
        };
    }

    it('renders the Apply Online CTA by default when an apply link exists and fires onApply on click', () => {
        const props = baseProps();
        render(<GovernmentApplyPortal {...props} hasApplyLink={true} applyLink="https://apply.example.com" />);

        expect(screen.getByRole('heading', { name: 'Important Links' })).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Apply Online' }));
        expect(props.onApply).toHaveBeenCalledTimes(1);
        expect(screen.queryByText('Download Notice')).toBeNull();
    });

    it('renders no CTA when there is no apply link', () => {
        const props = baseProps();
        render(<GovernmentApplyPortal {...props} hasApplyLink={false} />);

        expect(screen.queryByRole('button', { name: 'Apply Online' })).toBeNull();
    });

    it('renders the Closed state instead of the apply button when the listing is EXPIRED', () => {
        const props = baseProps();
        render(<GovernmentApplyPortal {...props} hasApplyLink={true} listingState="EXPIRED" />);

        expect(screen.getByText('Closed')).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Apply Online' })).toBeNull();
    });

    it('renders phase links for admit card, answer key, and result statuses with their URLs', () => {
        const props = baseProps();
        const { rerender } = render(
            <GovernmentApplyPortal
                {...props}
                details={{ applicationStatus: 'ADMIT_CARD_RELEASED', admitCardUrl: 'https://admit.example.com/card.pdf' }}
            />,
        );
        let link = screen.getByRole('link', { name: /Download Admit Card/ });
        expect(link.getAttribute('href')).toBe('https://admit.example.com/card.pdf');
        expect(link.getAttribute('target')).toBe('_blank');

        rerender(
            <GovernmentApplyPortal
                {...props}
                details={{ applicationStatus: 'ANSWER_KEY_RELEASED', answerKeyUrl: 'https://keys.example.com/key.pdf' }}
            />,
        );
        link = screen.getByRole('link', { name: /View Answer Key/ });
        expect(link.getAttribute('href')).toBe('https://keys.example.com/key.pdf');

        rerender(
            <GovernmentApplyPortal
                {...props}
                details={{ applicationStatus: 'RESULT_DECLARED', resultUrl: 'https://results.example.com/list.pdf' }}
            />,
        );
        link = screen.getByRole('link', { name: /View Result/ });
        expect(link.getAttribute('href')).toBe('https://results.example.com/list.pdf');
    });

    it('falls through to the default apply button when a phase status is set but its URL is missing', () => {
        const props = baseProps();
        render(
            <GovernmentApplyPortal
                {...props}
                hasApplyLink={true}
                details={{ applicationStatus: 'ADMIT_CARD_RELEASED' }}
            />,
        );

        expect(screen.getByRole('button', { name: 'Apply Online' })).toBeTruthy();
    });

    it('links Visit Official Portal to the official website, falling back to the apply link', () => {
        const props = baseProps();
        const { rerender } = render(
            <GovernmentApplyPortal
                {...props}
                applyLink="https://apply.example.com"
                details={{ applicationStatus: 'COUNSELLING', officialWebsiteUrl: 'https://board.example.com' }}
            />,
        );
        expect(screen.getByRole('link', { name: /Visit Official Portal/ }).getAttribute('href')).toBe('https://board.example.com');

        rerender(
            <GovernmentApplyPortal
                {...props}
                applyLink="https://apply.example.com"
                details={{ applicationStatus: 'DOCUMENT_VERIFICATION' }}
            />,
        );
        expect(screen.getByRole('link', { name: /Visit Official Portal/ }).getAttribute('href')).toBe('https://apply.example.com');
    });

    it('renders the not-started and window-closed states for UPCOMING and CLOSED/COMPLETED statuses', () => {
        const props = baseProps();
        const { rerender } = render(
            <GovernmentApplyPortal {...props} hasApplyLink={true} details={{ applicationStatus: 'UPCOMING' }} />,
        );
        expect(screen.getByText(/Applications Not Started Yet/)).toBeTruthy();

        rerender(
            <GovernmentApplyPortal {...props} hasApplyLink={true} details={{ applicationStatus: 'CLOSED' }} />,
        );
        expect(screen.getByText('Application Window Closed')).toBeTruthy();

        rerender(
            <GovernmentApplyPortal {...props} hasApplyLink={true} details={{ applicationStatus: 'COMPLETED' }} />,
        );
        expect(screen.getByText('Application Window Closed')).toBeTruthy();
    });

    it('renders every important link row with the notification PDF taking priority for Download Notice', () => {
        const props = baseProps();
        render(
            <GovernmentApplyPortal
                {...props}
                details={{
                    notificationPdfUrl: 'https://cdn.example.com/notice.pdf',
                    officialNotificationUrl: 'https://board.example.com/fw.pdf',
                    officialWebsiteUrl: 'https://board.example.com',
                    admitCardUrl: 'https://admit.example.com/card.pdf',
                    resultUrl: 'https://results.example.com/list.pdf',
                    answerKeyUrl: 'https://keys.example.com/key.pdf',
                    syllabusUrl: 'https://board.example.com/syllabus.pdf',
                    previousPapersUrl: 'https://board.example.com/papers.zip',
                }}
            />,
        );

        for (const label of ['Download Notice', 'Admit Card', 'Exam Result', 'Answer Key', 'Exam Syllabus', 'Previous Papers', 'Official Website']) {
            expect(screen.getByText(label)).toBeTruthy();
        }
        const hrefs = screen.getAllByRole('link').map((l) => l.getAttribute('href'));
        expect(hrefs).toContain('https://cdn.example.com/notice.pdf');
        expect(hrefs).not.toContain('https://board.example.com/fw.pdf');
        expect(hrefs).toContain('https://board.example.com/syllabus.pdf');
        expect(hrefs).toContain('https://board.example.com/papers.zip');
    });

    it('links Download Notice to the official notification URL when no PDF URL exists', () => {
        const props = baseProps();
        render(<GovernmentApplyPortal {...props} details={{ officialNotificationUrl: 'https://board.example.com/fw.pdf' }} />);

        expect(screen.getByText('Download Notice')).toBeTruthy();
        const hrefs = screen.getAllByRole('link').map((l) => l.getAttribute('href'));
        expect(hrefs).toContain('https://board.example.com/fw.pdf');
    });

    it('wires Save (stopping propagation), Share, and Copy Link, and reflects the saved state', () => {
        const props = baseProps();
        const onWrapClick = vi.fn();
        const { rerender } = render(
            <div onClick={onWrapClick}>
                <GovernmentApplyPortal {...props} />
            </div>,
        );

        const save = screen.getByRole('button', { name: 'Save' });
        expect(save.getAttribute('aria-pressed')).toBe('false');
        fireEvent.click(save);
        expect(props.onToggleSave).toHaveBeenCalledTimes(1);
        expect(onWrapClick).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Share' }));
        expect(props.onShare).toHaveBeenCalledTimes(1);
        expect(onWrapClick).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByRole('button', { name: 'Copy Link' }));
        expect(props.onCopyLink).toHaveBeenCalledTimes(1);

        rerender(
            <div onClick={onWrapClick}>
                <GovernmentApplyPortal {...props} isSaved={true} />
            </div>,
        );
        expect(screen.getByRole('button', { name: 'Saved' }).getAttribute('aria-pressed')).toBe('true');
    });

    it('gates the tracker on mount + user, marks the current action, fires onSetAction, and disables while updating', () => {
        const props = baseProps();
        const { rerender } = render(<GovernmentApplyPortal {...props} isMounted={false} user={user} />);
        expect(screen.queryByText('Track Application')).toBeNull();

        rerender(<GovernmentApplyPortal {...props} isMounted={true} user={null} />);
        expect(screen.queryByText('Track Application')).toBeNull();

        rerender(
            <GovernmentApplyPortal
                {...props}
                isMounted={true}
                user={user}
                tracker={{ ...props.tracker, currentAction: ActionType.APPLIED }}
            />,
        );
        expect(screen.getByText('Track Application')).toBeTruthy();
        const applied = screen.getByRole('button', { name: 'Applied' }) as HTMLButtonElement;
        expect(applied.className).toContain('bg-primary');
        fireEvent.click(applied);
        expect(props.tracker.onSetAction).toHaveBeenCalledWith(ActionType.APPLIED);

        rerender(
            <GovernmentApplyPortal
                {...props}
                isMounted={true}
                user={user}
                tracker={{ ...props.tracker, isUpdatingAction: true }}
            />,
        );
        expect((screen.getByRole('button', { name: 'Applied' }) as HTMLButtonElement).disabled).toBe(true);
        expect((screen.getByRole('button', { name: 'Interviewed' }) as HTMLButtonElement).disabled).toBe(true);
    });
});
