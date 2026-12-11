// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { EducationLevel, EmploymentType, LinkHealth, Opportunity, OpportunityCategory, OpportunitySourceKind, OpportunityStatus, Sector } from '@fresherflow/types';

import { CaptionOpportunityRow } from './CaptionOpportunityRow';

/**
 * Characterization tests for the opportunity row extracted from
 * CaptionsTool: company/title rendering, selected/active styling and
 * checkbox state, activate/context-menu/select callbacks, the copy
 * buttons shown only for the active row, the admin push link, and the
 * schedule badge popover with its cancel callback. The seam is the
 * row's props interface — row data plus selected/active booleans plus
 * callbacks in, JSX out.
 */

function makeOpp(overrides: Partial<Opportunity> = {}): Opportunity {
    return {
        id: 'opp-1',
        slug: 'acme-sde',
        category: OpportunityCategory.EMPLOYMENT,
        employmentTypes: [EmploymentType.FULL_TIME],
        sector: Sector.PRIVATE,
        sourceKind: OpportunitySourceKind.SCRAPED,
        status: OpportunityStatus.PUBLISHED,
        title: 'Software Engineer',
        company: 'Acme',
        description: '',
        allowedDegrees: [EducationLevel.DEGREE],
        allowedCourses: [],
        allowedPassoutYears: [2025, 2026],
        requiredSkills: [],
        locations: ['Bengaluru'],
        linkHealth: LinkHealth.HEALTHY,
        verificationFailures: 0,
        lastVerifiedAt: '2026-01-01T00:00:00.000Z',
        postedAt: new Date().toISOString(),
        sharesCount: 0,
        savesCount: 0,
        clicksCount: 0,
        commentsCount: 0,
        trendingScore: 0,
        postedByUserId: 'user-1',
        adminId: 'admin-1',
        ...overrides,
    };
}

const baseProps = () => ({
    opp: makeOpp(),
    isSelected: false,
    isActive: false,
    scheduledPostsForOpp: [] as { platform: string; time: number; jobId?: string }[],
    copiedStates: {} as Record<string, boolean>,
    isAdmin: false,
    onActivate: vi.fn(),
    onActivateAndOpen: vi.fn(),
    onToggleSelect: vi.fn(),
    onCopy: vi.fn(async () => {}),
    onCancelSchedule: vi.fn(async () => {}),
});

afterEach(() => {
    cleanup();
});

function buttonByTitle(container: HTMLElement, needle: string): HTMLButtonElement {
    const btn = Array.from(container.querySelectorAll('button')).find((b) =>
        (b.getAttribute('title') || '').includes(needle),
    );
    expect(btn, `button with title containing "${needle}"`).toBeTruthy();
    return btn!;
}

describe('CaptionOpportunityRow', () => {
    it('renders company and title with an unchecked checkbox when not selected', () => {
        const props = baseProps();
        render(<CaptionOpportunityRow {...props} />);

        expect(screen.getByText('Acme')).toBeTruthy();
        expect(screen.getByText('Software Engineer')).toBeTruthy();
        expect(screen.getByRole('checkbox')).toBeTruthy();
        expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
    });

    it('shows the inactive styling and no copy buttons when not active', () => {
        const props = baseProps();
        const { container } = render(<CaptionOpportunityRow {...props} />);

        expect((container.firstChild as HTMLElement).className).toContain('bg-secondary/20');
        expect((container.firstChild as HTMLElement).className).not.toContain('bg-primary/5');
        // Copy buttons are only rendered for the active row.
        expect(Array.from(container.querySelectorAll('button')).some((b) => (b.getAttribute('title') || '').includes('Acme is hiring'))).toBe(false);
    });

    it('shows the active styling and a checked checkbox when active and selected', () => {
        const props = baseProps();
        const { container } = render(<CaptionOpportunityRow {...props} isActive isSelected />);

        expect((container.firstChild as HTMLElement).className).toContain('bg-primary/5');
        expect((container.firstChild as HTMLElement).className).toContain('pl-3.5');
        expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
        // The left accent bar is only rendered for the active row.
        expect(container.querySelector('.bg-primary.w-1')).toBeTruthy();
    });

    it('calls onActivate with the opportunity id when the row is clicked', () => {
        const props = baseProps();
        render(<CaptionOpportunityRow {...props} />);

        fireEvent.click(screen.getByText('Software Engineer'));

        expect(props.onActivate).toHaveBeenCalledTimes(1);
        expect(props.onActivate).toHaveBeenCalledWith('opp-1');
    });

    it('calls onActivateAndOpen (and not onActivate) on context menu', () => {
        const props = baseProps();
        render(<CaptionOpportunityRow {...props} />);

        fireEvent.contextMenu(screen.getByText('Software Engineer'));

        expect(props.onActivateAndOpen).toHaveBeenCalledTimes(1);
        expect(props.onActivateAndOpen).toHaveBeenCalledWith('opp-1');
        expect(props.onActivate).not.toHaveBeenCalled();
    });

    it('calls onToggleSelect with the opportunity id when the checkbox is clicked, without activating', () => {
        const props = baseProps();
        render(<CaptionOpportunityRow {...props} />);

        fireEvent.click(screen.getByRole('checkbox'));

        expect(props.onToggleSelect).toHaveBeenCalledTimes(1);
        expect(props.onToggleSelect).toHaveBeenCalledWith('opp-1');
        expect(props.onActivate).not.toHaveBeenCalled();
    });

    it('calls onCopy with the whatsapp caption and wa key for the whatsapp copy button', () => {
        const props = baseProps();
        const { container } = render(<CaptionOpportunityRow {...props} isActive />);

        fireEvent.click(buttonByTitle(container, 'Acme is hiring Software Engineer'));

        expect(props.onCopy).toHaveBeenCalledTimes(1);
        const [text, key] = props.onCopy.mock.calls[0] as unknown as [string, string];
        expect(key).toBe('wa_opp-1');
        expect(text).toContain('*Acme is hiring Software Engineer*');
    });

    it('calls onCopy with the opportunity url and link key for the link copy button', () => {
        const props = baseProps();
        const { container } = render(<CaptionOpportunityRow {...props} isActive />);

        // The link button's title is the bare opportunity URL; the whatsapp
        // caption title also contains that URL, so match the URL title exactly
        // (starts with http and contains no caption text/newlines).
        const linkButton = Array.from(container.querySelectorAll('button')).find((b) => {
            const title = b.getAttribute('title') || '';
            return title.startsWith('http') && title.includes('/jobs/acme-sde') && !title.includes('\n');
        });
        expect(linkButton).toBeTruthy();
        fireEvent.click(linkButton!);

        expect(props.onCopy).toHaveBeenCalledTimes(1);
        const [text, key] = props.onCopy.mock.calls[0] as unknown as [string, string];
        expect(key).toBe('link_opp-1');
        expect(text).toContain('/jobs/acme-sde');
    });

    it('shows the admin push link only for admins, pointing at /admin/push with the push query', () => {
        const adminProps = baseProps();
        const { container, rerender } = render(<CaptionOpportunityRow {...adminProps} isActive isAdmin />);

        const link = container.querySelector('a[title="Send Push Notification"]') as HTMLAnchorElement | null;
        expect(link).toBeTruthy();
        expect(link!.getAttribute('href')).toContain('/admin/push?title=');
        expect(decodeURIComponent(link!.getAttribute('href') || '')).toContain('Acme is hiring: Software Engineer');
        expect(decodeURIComponent(link!.getAttribute('href') || '')).toContain('Location: Bengaluru');

        rerender(<CaptionOpportunityRow {...adminProps} isActive isAdmin={false} />);
        expect(container.querySelector('a[title="Send Push Notification"]')).toBeNull();
    });

    it('renders no schedule badge when there are no future scheduled posts', () => {
        const props = baseProps();
        const { container } = render(
            <CaptionOpportunityRow {...props} scheduledPostsForOpp={[{ platform: 'telegram', time: Date.now() - 60_000, jobId: 'job-past' }]} />,
        );

        expect(Array.from(container.querySelectorAll('button')).some((b) => (b.getAttribute('title') || '').startsWith('Scheduled at'))).toBe(false);
        expect(screen.queryByText('Scheduled Posts')).toBeNull();
    });

    it('shows the schedule badge for a future post and opens the popover on click', () => {
        const props = baseProps();
        const future = Date.now() + 2 * 60 * 60 * 1000;
        const { container } = render(
            <CaptionOpportunityRow {...props} scheduledPostsForOpp={[{ platform: 'telegram', time: future, jobId: 'job-1' }]} />,
        );

        const badge = buttonByTitle(container, 'Scheduled at');
        expect(badge.textContent).toContain(new Date(future).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
        expect(screen.queryByText('Scheduled Posts')).toBeNull();

        fireEvent.click(badge);

        expect(screen.getByText('Scheduled Posts')).toBeTruthy();
        expect(screen.getByText('Telegram')).toBeTruthy();
        expect(screen.getByTitle('Cancel schedule')).toBeTruthy();
    });

    it('calls onCancelSchedule with opp id, platform and jobId, and closes the popover when the last post at that time is cancelled', async () => {
        const props = baseProps();
        const future = Date.now() + 2 * 60 * 60 * 1000;
        const { container } = render(
            <CaptionOpportunityRow {...props} scheduledPostsForOpp={[{ platform: 'telegram', time: future, jobId: 'job-1' }]} />,
        );

        fireEvent.click(buttonByTitle(container, 'Scheduled at'));
        fireEvent.click(screen.getByTitle('Cancel schedule'));

        expect(props.onCancelSchedule).toHaveBeenCalledTimes(1);
        expect(props.onCancelSchedule).toHaveBeenCalledWith('opp-1', 'telegram', 'job-1');
        await waitFor(() => expect(screen.queryByText('Scheduled Posts')).toBeNull());
    });

    it('keeps the popover open when another platform remains scheduled at the same time', async () => {
        const props = baseProps();
        const future = Date.now() + 2 * 60 * 60 * 1000;
        const { container } = render(
            <CaptionOpportunityRow
                {...props}
                scheduledPostsForOpp={[
                    { platform: 'telegram', time: future, jobId: 'job-1' },
                    { platform: 'x', time: future, jobId: 'job-2' },
                ]}
            />,
        );

        fireEvent.click(buttonByTitle(container, 'Scheduled at'));
        expect(screen.getByText('Telegram')).toBeTruthy();
        expect(screen.getByText('X / Twitter')).toBeTruthy();

        fireEvent.click(screen.getAllByTitle('Cancel schedule')[0]);

        expect(props.onCancelSchedule).toHaveBeenCalledWith('opp-1', 'telegram', 'job-1');
        // The x post remains at this time, so the popover stays open.
        await waitFor(() => expect(screen.getByText('Scheduled Posts')).toBeTruthy());
        expect(screen.getByText('X / Twitter')).toBeTruthy();
    });
});
