// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { EducationLevel, EmploymentType, LinkHealth, Opportunity, OpportunityCategory, OpportunitySourceKind, OpportunityStatus, Sector } from '@fresherflow/types';

import { CaptionOpportunityList } from './CaptionOpportunityList';

/**
 * Characterization tests for the opportunity list extracted from
 * CaptionsTool: the scroll container, the empty state when no
 * categories remain, per-category group wrappers (header plus rows),
 * collapsed categories hiding their rows, the group-selected label
 * derivation, and the row/group callbacks wired through to
 * CaptionOpportunityRow / CaptionOpportunityGroupHeader. The seam is
 * the list's props interface — grouped/sorted opportunities plus
 * selection state plus callbacks in, JSX out. As implemented, the
 * empty state keys only off sortedCategories being empty; loading
 * and searchQuery are not read by the list (loading gates the whole
 * grid in CaptionsTool, search reaches the list only via the grouped
 * opportunities).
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
    groupedOpportunities: { Today: [makeOpp()] } as Record<string, Opportunity[]>,
    sortedCategories: ['Today'] as string[],
    collapsedCategories: {} as Record<string, boolean>,
    selectedOppIds: [] as string[],
    activeOppId: null as string | null,
    scheduledPosts: {} as Record<string, { platform: string; time: number; jobId?: string }[]>,
    copiedStates: {} as Record<string, boolean>,
    isAdmin: false,
    onToggleCollapse: vi.fn(),
    onToggleGroupSelect: vi.fn(),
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

describe('CaptionOpportunityList', () => {
    it('renders the scroll container with group headers and rows for each category', () => {
        const props = baseProps();
        props.groupedOpportunities = {
            Today: [makeOpp()],
            Yesterday: [makeOpp({ id: 'opp-2', slug: 'globex-designer', company: 'Globex', title: 'Designer' })],
        };
        props.sortedCategories = ['Today', 'Yesterday'];
        const { container } = render(<CaptionOpportunityList {...props} />);

        expect((container.firstChild as HTMLElement).className).toContain('overflow-y-auto');
        expect((container.firstChild as HTMLElement).className).toContain('sm:max-h-144');
        expect(screen.getByText('Today')).toBeTruthy();
        expect(screen.getByText('Yesterday')).toBeTruthy();
        expect(screen.getByText('Acme')).toBeTruthy();
        expect(screen.getByText('Software Engineer')).toBeTruthy();
        expect(screen.getByText('Globex')).toBeTruthy();
        expect(screen.getByText('Designer')).toBeTruthy();
        expect(screen.getAllByRole('checkbox')).toHaveLength(2);
        expect(screen.getAllByRole('button', { name: 'Select Group' })).toHaveLength(2);
    });

    it('renders the empty state and no rows when there are no categories', () => {
        const props = baseProps();
        props.groupedOpportunities = {};
        props.sortedCategories = [];
        render(<CaptionOpportunityList {...props} />);

        expect(screen.getByText('No opportunities found matching search.')).toBeTruthy();
        expect(screen.queryByRole('checkbox')).toBeNull();
        expect(screen.queryByText('Acme')).toBeNull();
    });

    it('hides the rows of a collapsed category but keeps its header and other groups', () => {
        const props = baseProps();
        props.groupedOpportunities = {
            Today: [makeOpp()],
            Yesterday: [makeOpp({ id: 'opp-2', slug: 'globex-designer', company: 'Globex', title: 'Designer' })],
        };
        props.sortedCategories = ['Today', 'Yesterday'];
        props.collapsedCategories = { Today: true };
        render(<CaptionOpportunityList {...props} />);

        expect(screen.getByText('Today')).toBeTruthy();
        expect(screen.queryByText('Software Engineer')).toBeNull();
        expect(screen.getByText('Designer')).toBeTruthy();
        expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    });

    it('wires group header interactions through and derives the Deselect Group label when every opp in the group is selected', () => {
        const props = baseProps();
        props.selectedOppIds = ['opp-1'];
        render(<CaptionOpportunityList {...props} />);

        expect(screen.getByRole('button', { name: 'Deselect Group' })).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Select Group' })).toBeNull();

        fireEvent.click(screen.getByText('Today'));
        expect(props.onToggleCollapse).toHaveBeenCalledTimes(1);
        expect(props.onToggleCollapse).toHaveBeenCalledWith('Today');

        fireEvent.click(screen.getByRole('button', { name: 'Deselect Group' }));
        expect(props.onToggleGroupSelect).toHaveBeenCalledTimes(1);
        expect(props.onToggleGroupSelect).toHaveBeenCalledWith('Today');
        // The button stops propagation, so collapse must not fire again.
        expect(props.onToggleCollapse).toHaveBeenCalledTimes(1);
    });

    it('wires row activate, context-menu open, and select-toggle callbacks through', () => {
        const props = baseProps();
        props.selectedOppIds = ['opp-1'];
        render(<CaptionOpportunityList {...props} />);

        expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true);

        fireEvent.click(screen.getByText('Software Engineer'));
        expect(props.onActivate).toHaveBeenCalledTimes(1);
        expect(props.onActivate).toHaveBeenCalledWith('opp-1');

        fireEvent.contextMenu(screen.getByText('Software Engineer'));
        expect(props.onActivateAndOpen).toHaveBeenCalledTimes(1);
        expect(props.onActivateAndOpen).toHaveBeenCalledWith('opp-1');

        fireEvent.click(screen.getByRole('checkbox'));
        expect(props.onToggleSelect).toHaveBeenCalledTimes(1);
        expect(props.onToggleSelect).toHaveBeenCalledWith('opp-1');
    });

    it('passes scheduled posts for the opp through to its row', () => {
        const props = baseProps();
        const future = Date.now() + 2 * 60 * 60 * 1000;
        props.scheduledPosts = { 'opp-1': [{ platform: 'telegram', time: future, jobId: 'job-1' }] };
        const { container } = render(<CaptionOpportunityList {...props} />);

        const badge = buttonByTitle(container, 'Scheduled at');
        expect(badge.textContent).toContain(new Date(future).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    });

    it('wires the copy callback through for the active row', () => {
        const props = baseProps();
        props.activeOppId = 'opp-1';
        const { container } = render(<CaptionOpportunityList {...props} />);

        fireEvent.click(buttonByTitle(container, 'Acme is hiring Software Engineer'));

        expect(props.onCopy).toHaveBeenCalledTimes(1);
        const [, key] = props.onCopy.mock.calls[0] as unknown as [string, string];
        expect(key).toBe('wa_opp-1');
    });
});