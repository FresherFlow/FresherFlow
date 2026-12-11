import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EducationLevel, EmploymentType, LinkHealth, Opportunity, OpportunityCategory, OpportunitySourceKind, OpportunityStatus, Sector } from '@fresherflow/types';

import {
    PROD_SITE_URL,
    filterOpportunitiesBySearch,
    formatBulkCaption,
    getActiveOpportunity,
    getHourOptions,
    getMinOptions,
    getSelectAllOppIds,
    groupOpportunitiesByDateCategory,
    isDateGroupSelected,
    sortDateCategories,
    toggleCollapsedCategory,
    toggleDateGroupSelectedOppIds,
    toggleSelectedOppId,
} from './captionsToolUtils';

/**
 * Characterization tests for the captions helpers extracted from CaptionsTool.
 * They pin the exact bulk-caption wording per platform and the schedule
 * dropdown filtering, so the extraction stays bit-identical.
 */

const STRIPPED_SITE = PROD_SITE_URL.replace(/^https?:\/\//, '');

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
        postedAt: '2026-01-15T00:00:00.000Z',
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
const opp2 = makeOpp({
    id: 'opp-2',
    slug: 'globex-associate-pm',
    company: 'Globex',
    title: 'Associate PM',
    locations: [],
    allowedPassoutYears: [],
});
const allOpps = [opp1, opp2];

describe('formatBulkCaption', () => {
    it('returns an empty string when nothing is selected', () => {
        expect(formatBulkCaption(allOpps, [], 'whatsapp')).toBe('');
        expect(formatBulkCaption(allOpps, [], 'telegram')).toBe('');
        expect(formatBulkCaption(allOpps, [], 'linkedin')).toBe('');
        // The empty check runs before the platform branches, so even the
        // Twitter fallthrough message is not returned for an empty selection.
        expect(formatBulkCaption(allOpps, [], 'twitter')).toBe('');
    });

    it('returns an empty string when selected ids match no opportunity', () => {
        expect(formatBulkCaption(allOpps, ['missing-id'], 'whatsapp')).toBe('');
    });

    it('formats a single opportunity for WhatsApp', () => {
        expect(formatBulkCaption(allOpps, ['opp-1'], 'whatsapp')).toBe(
            `*Today's Verified Fresher Job Updates*\n\n` +
            `1. *Acme — Software Engineer*\n` +
            `> • *Batch:* 2025 / 2026 Batch | *Location:* Bengaluru\n` +
            `> • *Apply:* ${PROD_SITE_URL}/jobs/acme-sde\n\n` +
            `_More jobs: ${STRIPPED_SITE}/jobs_`,
        );
    });

    it('formats a single opportunity for Telegram', () => {
        expect(formatBulkCaption(allOpps, ['opp-1'], 'telegram')).toBe(
            `Today's Fresher Job Updates\n\n` +
            `1. Acme — Software Engineer\n` +
            `• Batch: 2025 / 2026 Batch | Location: Bengaluru\n` +
            `• Apply: ${PROD_SITE_URL}/jobs/acme-sde\n\n` +
            `More jobs: ${STRIPPED_SITE}/jobs`,
        );
    });

    it('formats multiple opportunities for LinkedIn in opportunity order, with fallbacks', () => {
        // Selection order is reversed on purpose: output follows the
        // opportunities array order (filter), not selectedOppIds order.
        expect(formatBulkCaption(allOpps, ['opp-2', 'opp-1'], 'linkedin')).toBe(
            `Top Fresher Jobs Today\n\n` +
            `Here are the latest curated jobs for freshers and recent graduates:\n\n` +
            `1. Acme — Software Engineer\n` +
            `• Batch: 2025 / 2026 Batch | Location: Bengaluru\n` +
            `• Apply: ${PROD_SITE_URL}/jobs/acme-sde\n\n` +
            `2. Globex — Associate PM\n` +
            `• Batch: Any | Location: India\n` +
            `• Apply: ${PROD_SITE_URL}/jobs/globex-associate-pm\n\n` +
            `More jobs: ${STRIPPED_SITE}/jobs\n\n` +
            `#Hiring #Freshers #Jobs #Careers #EngineeringJobs`,
        );
    });

    it('returns the Twitter/X explainer for the twitter platform', () => {
        expect(formatBulkCaption(allOpps, ['opp-1'], 'twitter')).toBe(
            ' Twitter/X is not optimized for long job lists. To maximize engagement, we recommend posting each job as an individual tweet instead.',
        );
    });

    it('prefers an explicit platform override over the preview platform', () => {
        expect(formatBulkCaption(allOpps, ['opp-1'], 'whatsapp', 'telegram')).toBe(
            formatBulkCaption(allOpps, ['opp-1'], 'telegram'),
        );
        expect(formatBulkCaption(allOpps, ['opp-1'], 'whatsapp', 'telegram')).toContain(
            `Today's Fresher Job Updates`,
        );
    });

    it('uses the preview platform when no override is given', () => {
        expect(formatBulkCaption(allOpps, ['opp-1'], 'linkedin')).toContain(
            'Top Fresher Jobs Today',
        );
    });
});

describe('getHourOptions', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const ALL_HOURS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];

    it('returns all 12 hours for a non-today day', () => {
        vi.setSystemTime(new Date(2026, 0, 15, 10, 30));
        expect(getHourOptions('tomorrow', 'AM')).toEqual(ALL_HOURS);
        expect(getHourOptions('tomorrow', 'PM')).toEqual(ALL_HOURS);
        expect(getHourOptions('2026-01-20', 'AM')).toEqual(ALL_HOURS);
    });

    it('filters past AM hours when today is in the morning', () => {
        vi.setSystemTime(new Date(2026, 0, 15, 10, 30));
        expect(getHourOptions('today', 'AM')).toEqual(['10', '11']);
    });

    it('returns all hours for PM selection while it is still morning', () => {
        vi.setSystemTime(new Date(2026, 0, 15, 10, 30));
        expect(getHourOptions('today', 'PM')).toEqual(ALL_HOURS);
    });

    it('returns no AM hours once today has passed noon', () => {
        vi.setSystemTime(new Date(2026, 0, 15, 15, 0));
        expect(getHourOptions('today', 'AM')).toEqual([]);
    });

    it('filters past PM hours when today is in the afternoon', () => {
        vi.setSystemTime(new Date(2026, 0, 15, 15, 0));
        expect(getHourOptions('today', 'PM')).toEqual([
            '03', '04', '05', '06', '07', '08', '09', '10', '11',
        ]);
    });

    it('returns all AM hours just after midnight', () => {
        vi.setSystemTime(new Date(2026, 0, 15, 0, 5));
        expect(getHourOptions('today', 'AM')).toEqual(ALL_HOURS);
    });
});

describe('getMinOptions', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const ALL_MINS = ['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'];

    it('returns all minutes for a non-today day', () => {
        vi.setSystemTime(new Date(2026, 0, 15, 10, 32));
        expect(getMinOptions('tomorrow', '10', 'AM')).toEqual(ALL_MINS);
        expect(getMinOptions('2026-01-20', '10', 'AM')).toEqual(ALL_MINS);
    });

    it('returns only minutes after the current minute within the current hour', () => {
        vi.setSystemTime(new Date(2026, 0, 15, 10, 32));
        expect(getMinOptions('today', '10', 'AM')).toEqual(['35', '40', '45', '50', '55']);
    });

    it('excludes the current minute step itself', () => {
        vi.setSystemTime(new Date(2026, 0, 15, 10, 30));
        expect(getMinOptions('today', '10', 'AM')).toEqual(['35', '40', '45', '50', '55']);
    });

    it('returns all minutes for a future hour today', () => {
        vi.setSystemTime(new Date(2026, 0, 15, 10, 32));
        expect(getMinOptions('today', '11', 'AM')).toEqual(ALL_MINS);
    });

    it('applies the PM conversion when comparing to the current hour', () => {
        vi.setSystemTime(new Date(2026, 0, 15, 15, 32));
        expect(getMinOptions('today', '03', 'PM')).toEqual(['35', '40', '45', '50', '55']);
    });

    it('applies the 12 AM conversion when comparing to the current hour', () => {
        vi.setSystemTime(new Date(2026, 0, 15, 0, 20));
        expect(getMinOptions('today', '12', 'AM')).toEqual([
            '25', '30', '35', '40', '45', '50', '55',
        ]);
    });
});

describe('isDateGroupSelected', () => {
    const grouped: Record<string, Opportunity[]> = {
        Today: [opp1, opp2],
        Yesterday: [makeOpp({ id: 'opp-3', slug: 'initech-qa' })],
    };

    it('returns true when every opportunity in the group is selected', () => {
        expect(isDateGroupSelected('Today', grouped, ['opp-1', 'opp-2'])).toBe(true);
        expect(isDateGroupSelected('Yesterday', grouped, ['opp-3'])).toBe(true);
    });

    it('returns false when only part of the group is selected', () => {
        expect(isDateGroupSelected('Today', grouped, ['opp-1'])).toBe(false);
    });

    it('returns false when nothing in the group is selected', () => {
        expect(isDateGroupSelected('Today', grouped, [])).toBe(false);
    });

    it('returns false for a missing group', () => {
        expect(isDateGroupSelected('No such day', grouped, ['opp-1', 'opp-2'])).toBe(false);
    });

    it('returns false for an empty group', () => {
        expect(isDateGroupSelected('Today', { Today: [] }, [])).toBe(false);
    });
});
describe('filterOpportunitiesBySearch', () => {
    it('returns every opportunity for an empty query', () => {
        expect(filterOpportunitiesBySearch(allOpps, '')).toEqual(allOpps);
    });

    it('matches company, title, and location case-insensitively', () => {
        expect(filterOpportunitiesBySearch(allOpps, 'ACME')).toEqual([opp1]);
        expect(filterOpportunitiesBySearch(allOpps, 'associate pm')).toEqual([opp2]);
        expect(filterOpportunitiesBySearch(allOpps, 'bengaluru')).toEqual([opp1]);
    });

    it('returns no opportunities when nothing matches', () => {
        expect(filterOpportunitiesBySearch(allOpps, 'initech')).toEqual([]);
    });

    it('tolerates opportunities without locations', () => {
        const noLocations = makeOpp({ id: 'opp-9', company: 'NoLoc', locations: undefined as unknown as string[] });
        expect(filterOpportunitiesBySearch([noLocations], 'noloc')).toEqual([noLocations]);
        expect(filterOpportunitiesBySearch([noLocations], 'bengaluru')).toEqual([]);
    });
});

describe('getActiveOpportunity', () => {
    it('returns the opportunity with the active id', () => {
        expect(getActiveOpportunity(allOpps, 'opp-2')).toBe(opp2);
    });

    it('returns null when the active id is null or unknown', () => {
        expect(getActiveOpportunity(allOpps, null)).toBeNull();
        expect(getActiveOpportunity(allOpps, 'missing-id')).toBeNull();
    });
});

describe('groupOpportunitiesByDateCategory', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 0, 15, 12, 0, 0, 0));
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const on = (year: number, monthIndex: number, day: number) =>
        new Date(year, monthIndex, day, 9, 0, 0, 0).toISOString();

    it('groups by Today/Yesterday/dated label in first-encounter order', () => {
        const older = makeOpp({ id: 'opp-old', postedAt: on(2026, 0, 13) });
        const todayOpp = makeOpp({ id: 'opp-today', postedAt: on(2026, 0, 15) });
        const yesterdayOpp = makeOpp({ id: 'opp-yday', postedAt: on(2026, 0, 14) });
        const todayToo = makeOpp({ id: 'opp-today-2', postedAt: on(2026, 0, 15) });

        const grouped = groupOpportunitiesByDateCategory([older, todayOpp, yesterdayOpp, todayToo]);

        // The dated label is locale-formatted by getDateCategory, so pin
        // the older opportunity by membership under the non-Today/Yesterday key.
        const keys = Object.keys(grouped);
        expect(keys).toHaveLength(3);
        expect(keys[1]).toBe('Today');
        expect(keys[2]).toBe('Yesterday');
        expect(grouped[keys[0]]).toEqual([older]);
        expect(grouped['Today']).toEqual([todayOpp, todayToo]);
        expect(grouped['Yesterday']).toEqual([yesterdayOpp]);
    });

    it('groups a missing postedAt under Unspecified', () => {
        const noDate = makeOpp({ id: 'opp-nodate', postedAt: undefined as unknown as string });
        expect(groupOpportunitiesByDateCategory([noDate])).toEqual({ Unspecified: [noDate] });
    });

    it('returns an empty record for no opportunities', () => {
        expect(groupOpportunitiesByDateCategory([])).toEqual({});
    });
});

describe('sortDateCategories', () => {
    it('orders Today, Yesterday, then dated categories newest first', () => {
        const grouped: Record<string, Opportunity[]> = {
            '2026-01-13': [opp1],
            Yesterday: [opp1],
            '2026-01-14': [opp1],
            Today: [opp1],
        };

        expect(sortDateCategories(grouped)).toEqual([
            'Today',
            'Yesterday',
            '2026-01-14',
            '2026-01-13',
        ]);
    });

    it('returns an empty list for no groups', () => {
        expect(sortDateCategories({})).toEqual([]);
    });
});

describe('toggleSelectedOppId', () => {
    it('appends an unselected id at the end', () => {
        expect(toggleSelectedOppId([], 'opp-1')).toEqual(['opp-1']);
        expect(toggleSelectedOppId(['opp-1'], 'opp-2')).toEqual(['opp-1', 'opp-2']);
    });

    it('removes a selected id, preserving the order of the rest', () => {
        expect(toggleSelectedOppId(['opp-1', 'opp-2', 'opp-3'], 'opp-2')).toEqual(['opp-1', 'opp-3']);
    });

    it('does not mutate the input array', () => {
        const selected = ['opp-1'];
        toggleSelectedOppId(selected, 'opp-2');
        toggleSelectedOppId(selected, 'opp-1');
        expect(selected).toEqual(['opp-1']);
    });
});

describe('getSelectAllOppIds', () => {
    it('selects every filtered opportunity when not all are selected', () => {
        expect(getSelectAllOppIds([], allOpps)).toEqual(['opp-1', 'opp-2']);
        expect(getSelectAllOppIds(['opp-1'], allOpps)).toEqual(['opp-1', 'opp-2']);
    });

    it('clears the selection when the selected count equals the filtered count', () => {
        expect(getSelectAllOppIds(['opp-1', 'opp-2'], allOpps)).toEqual([]);
    });

    it('compares lengths only: an equal-length but different selection still clears', () => {
        // The original handler compared lengths, not id sets, so a
        // selection of outside ids with the same count clears to [].
        expect(getSelectAllOppIds(['outside-1', 'outside-2'], allOpps)).toEqual([]);
    });

    it('returns an empty selection when both lists are empty', () => {
        expect(getSelectAllOppIds([], [])).toEqual([]);
    });
});

describe('toggleDateGroupSelectedOppIds', () => {
    const grouped: Record<string, Opportunity[]> = {
        Today: [opp1, opp2],
        Yesterday: [makeOpp({ id: 'opp-3', slug: 'initech-qa' })],
    };

    it('adds the whole group when it is not fully selected, without duplicates', () => {
        expect(toggleDateGroupSelectedOppIds('Today', grouped, [])).toEqual(['opp-1', 'opp-2']);
        expect(toggleDateGroupSelectedOppIds('Today', grouped, ['opp-1'])).toEqual(['opp-1', 'opp-2']);
        expect(toggleDateGroupSelectedOppIds('Today', grouped, ['opp-3'])).toEqual(['opp-3', 'opp-1', 'opp-2']);
    });

    it('removes the whole group when it is fully selected, keeping outside ids', () => {
        expect(toggleDateGroupSelectedOppIds('Today', grouped, ['opp-1', 'opp-2'])).toEqual([]);
        expect(toggleDateGroupSelectedOppIds('Today', grouped, ['opp-3', 'opp-1', 'opp-2'])).toEqual(['opp-3']);
    });

    it('leaves the selection unchanged (as a new array) for a missing group', () => {
        const selected = ['opp-1'];
        const next = toggleDateGroupSelectedOppIds('No such day', grouped, selected);
        expect(next).toEqual(['opp-1']);
        expect(next).not.toBe(selected);
    });

    it('decides from the decision list but transforms the current list when both are given', () => {
        // Pins the original handler shape: the all-selected decision read
        // the render-closure selection, while the filter/union ran inside
        // the state updater on the previous value.
        expect(
            toggleDateGroupSelectedOppIds('Today', grouped, ['opp-1', 'opp-2'], ['opp-3', 'opp-1', 'opp-2']),
        ).toEqual(['opp-3']);
        expect(
            toggleDateGroupSelectedOppIds('Today', grouped, ['opp-1'], ['opp-1', 'opp-2']),
        ).toEqual(['opp-1', 'opp-2']);
    });
});

describe('toggleCollapsedCategory', () => {
    it('collapses an expanded category and expands a collapsed one', () => {
        expect(toggleCollapsedCategory({}, 'Today')).toEqual({ Today: true });
        expect(toggleCollapsedCategory({ Today: true }, 'Today')).toEqual({ Today: false });
    });

    it('preserves other categories without mutating the input', () => {
        const collapsed = { Yesterday: true };
        expect(toggleCollapsedCategory(collapsed, 'Today')).toEqual({ Yesterday: true, Today: true });
        expect(collapsed).toEqual({ Yesterday: true });
    });
});
