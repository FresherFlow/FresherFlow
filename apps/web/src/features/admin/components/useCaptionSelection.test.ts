// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EducationLevel, EmploymentType, LinkHealth, Opportunity, OpportunityCategory, OpportunitySourceKind, OpportunityStatus, Sector } from '@fresherflow/types';

import { useCaptionSelection } from './useCaptionSelection';

/**
 * Characterization tests for the feed/selection state extracted from
 * CaptionsTool: the mount-only bootstrap-feed fetch, the search filter,
 * date grouping, and the select-all/toggle handlers. The fetcher is
 * injected (the component passes adminApi.getBootstrapFeed) so the
 * effect timing (mount only) and error path can be pinned directly.
 */

const toastMocks = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: toastMocks }));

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

const opp1 = makeOpp();
const opp2 = makeOpp({ id: 'opp-2', slug: 'globex-associate-pm', company: 'Globex', title: 'Associate PM', locations: [] });
const yesterday = new Date();
yesterday.setDate(yesterday.getDate() - 1);
const opp3 = makeOpp({ id: 'opp-3', slug: 'initech-qa', company: 'Initech', title: 'QA Engineer', locations: ['Pune'], postedAt: yesterday.toISOString() });

type Feed = { opportunities: Opportunity[] } | null;

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (err: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}

let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
    toastMocks.success.mockClear();
    toastMocks.error.mockClear();
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
    cleanup();
    consoleErrorSpy.mockRestore();
});

async function renderWithFeed(feed: Feed | Error) {
    const fetchBootstrapFeed = vi.fn(async (): Promise<Feed> => {
        if (feed instanceof Error) throw feed;
        return feed;
    });
    const rendered = renderHook(() => useCaptionSelection({ fetchBootstrapFeed }));
    await act(async () => {});
    return { ...rendered, fetchBootstrapFeed };
}

describe('feed fetch effect', () => {
    it('starts loading with empty feed state', () => {
        const pending = deferred<Feed>();
        const fetchBootstrapFeed = vi.fn(() => pending.promise);
        const { result } = renderHook(() => useCaptionSelection({ fetchBootstrapFeed }));

        expect(result.current.loading).toBe(true);
        expect(result.current.opportunities).toEqual([]);
        expect(result.current.filteredOpportunities).toEqual([]);
        expect(result.current.groupedOpportunities).toEqual({});
        expect(result.current.sortedCategories).toEqual([]);
        expect(result.current.activeOpportunity).toBeNull();
        expect(result.current.selectedOppIds).toEqual([]);
        expect(result.current.searchQuery).toBe('');
    });

    it('loads opportunities, ends loading, and activates the first opportunity', async () => {
        const { result, fetchBootstrapFeed } = await renderWithFeed({ opportunities: [opp1, opp2] });

        expect(fetchBootstrapFeed).toHaveBeenCalledTimes(1);
        expect(result.current.loading).toBe(false);
        expect(result.current.opportunities).toEqual([opp1, opp2]);
        expect(result.current.activeOppId).toBe('opp-1');
        expect(result.current.activeOpportunity).toBe(opp1);
    });

    it('fetches only on mount, not on re-renders', async () => {
        const { result, fetchBootstrapFeed, rerender } = await renderWithFeed({ opportunities: [opp1] });

        act(() => { result.current.setSearchQuery('acme'); });
        rerender();

        expect(fetchBootstrapFeed).toHaveBeenCalledTimes(1);
    });

    it('leaves the active opportunity null for an empty feed', async () => {
        const { result } = await renderWithFeed({ opportunities: [] });

        expect(result.current.loading).toBe(false);
        expect(result.current.activeOppId).toBeNull();
        expect(result.current.activeOpportunity).toBeNull();
    });

    it('toasts and logs when the feed resolves null', async () => {
        const { result } = await renderWithFeed(null);

        expect(result.current.loading).toBe(false);
        expect(result.current.opportunities).toEqual([]);
        expect(consoleErrorSpy).toHaveBeenCalledWith('[Captions Feed Load Failed]', expect.any(Error));
        expect(toastMocks.error).toHaveBeenCalledWith('Could not load opportunities from feed.');
    });

    it('toasts and logs the rejection when the fetcher fails', async () => {
        const failure = new Error('network down');
        const { result } = await renderWithFeed(failure);

        expect(result.current.loading).toBe(false);
        expect(result.current.opportunities).toEqual([]);
        expect(consoleErrorSpy).toHaveBeenCalledWith('[Captions Feed Load Failed]', failure);
        expect(toastMocks.error).toHaveBeenCalledWith('Could not load opportunities from feed.');
    });
});

describe('search, grouping, and active opportunity', () => {
    it('filters by search query and regroups the filtered list', async () => {
        const { result } = await renderWithFeed({ opportunities: [opp1, opp2, opp3] });

        expect(result.current.sortedCategories).toEqual(['Today', 'Yesterday']);

        act(() => { result.current.setSearchQuery('globex'); });
        expect(result.current.filteredOpportunities).toEqual([opp2]);
        expect(result.current.groupedOpportunities).toEqual({ Today: [opp2] });
        expect(result.current.sortedCategories).toEqual(['Today']);

        act(() => { result.current.setSearchQuery(''); });
        expect(result.current.filteredOpportunities).toEqual([opp1, opp2, opp3]);
    });

    it('switches the active opportunity by id', async () => {
        const { result } = await renderWithFeed({ opportunities: [opp1, opp2] });

        act(() => { result.current.setActiveOppId('opp-2'); });
        expect(result.current.activeOpportunity).toBe(opp2);

        act(() => { result.current.setActiveOppId(null); });
        expect(result.current.activeOpportunity).toBeNull();
    });
});

describe('selection handlers', () => {
    it('toggleSelectOpp appends then removes an id', async () => {
        const { result } = await renderWithFeed({ opportunities: [opp1, opp2] });

        act(() => { result.current.toggleSelectOpp('opp-2'); });
        expect(result.current.selectedOppIds).toEqual(['opp-2']);

        act(() => { result.current.toggleSelectOpp('opp-1'); });
        expect(result.current.selectedOppIds).toEqual(['opp-2', 'opp-1']);

        act(() => { result.current.toggleSelectOpp('opp-2'); });
        expect(result.current.selectedOppIds).toEqual(['opp-1']);
    });

    it('handleSelectAll selects the filtered list, then clears when counts match', async () => {
        const { result } = await renderWithFeed({ opportunities: [opp1, opp2, opp3] });

        act(() => { result.current.setSearchQuery('bengaluru'); });
        act(() => { result.current.handleSelectAll(); });
        expect(result.current.selectedOppIds).toEqual(['opp-1']);

        act(() => { result.current.setSearchQuery(''); });
        act(() => { result.current.handleSelectAll(); });
        expect(result.current.selectedOppIds).toEqual(['opp-1', 'opp-2', 'opp-3']);

        act(() => { result.current.handleSelectAll(); });
        expect(result.current.selectedOppIds).toEqual([]);
    });

    it('toggleSelectDateGroup adds and removes a whole date group', async () => {
        const { result } = await renderWithFeed({ opportunities: [opp1, opp2, opp3] });

        act(() => { result.current.toggleSelectOpp('opp-3'); });
        act(() => { result.current.toggleSelectDateGroup('Today'); });
        expect(result.current.selectedOppIds).toEqual(['opp-3', 'opp-1', 'opp-2']);

        act(() => { result.current.toggleSelectDateGroup('Today'); });
        expect(result.current.selectedOppIds).toEqual(['opp-3']);
    });

    it('toggleCollapseCategory flips one category at a time', async () => {
        const { result } = await renderWithFeed({ opportunities: [opp1, opp3] });

        act(() => { result.current.toggleCollapseCategory('Today'); });
        expect(result.current.collapsedCategories).toEqual({ Today: true });

        act(() => { result.current.toggleCollapseCategory('Yesterday'); });
        expect(result.current.collapsedCategories).toEqual({ Today: true, Yesterday: true });

        act(() => { result.current.toggleCollapseCategory('Today'); });
        expect(result.current.collapsedCategories).toEqual({ Today: false, Yesterday: true });
    });
});
