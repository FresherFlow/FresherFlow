import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SavedSearchFilters } from '@fresherflow/types';

/**
 * Saved-search matcher (src/application/saved-search/matcher.ts).
 *
 * Before this suite the file sat at 27.63% line coverage (21/76 lines,
 * 18.42% branches in coverage-summary.json): only the happy path through
 * savedSearchAlerts.test.ts exercised it. It is the lowest-coverage
 * feasible critical module after the excluded entrypoints, thin route
 * wrappers/facades and network-coupled files: a pure predicate plus a
 * Prisma where-builder that between them decide who gets a saved-search
 * alert (savedSearchAlert.service) and which rows a saved-search run
 * returns (fresherNeedsSavedSearches.service).
 *
 * Seam: the four public exports, observed directly (pure inputs, literal
 * outputs). Only the database enum boundary is mocked, via
 * helpers/dbEnums exactly as savedSearchAlerts.test.ts does; no Prisma
 * client is touched. closingSoon branches run under fake timers pinned
 * to a fixed instant so the 72h window is asserted on exact boundaries.
 *
 * Predicate/builder divergences formerly recorded here as bugs are now
 * aligned on the BUILDER side (predicate semantics are canonical: the
 * alert-delivery path uses the predicate, and the builder's own doc
 * promises to mirror it). Alignment shape:
 *  - type government maps to sector GOVERNMENT; feedType walkins/internships AND with
 *    type instead of being suppressed by it; type/feedType values are
 *    trim/lower normalised in the builder.
 *  - batch uses !== undefined (batch 0 is a real filter).
 *  - closingSoon carries both bounds (gt now, lte now+72h).
 *  - minSalary/maxSalary encode the predicate ceiling/floor rules,
 *    including undisclosed-salary pass-through and inverted ranges.
 *  - company/city/tag are intentionally ABSENT from the Prisma where:
 *    case/trim-insensitive matching on scalar lists (has/hasSome are
 *    exact-match) and on stored values cannot be expressed faithfully,
 *    and an exact has() would drop predicate-passing rows. The builder
 *    is therefore a superset for those three dimensions and callers
 *    MUST post-filter candidates with doesOpportunityMatchFilters
 *    whenever savedSearchNeedsPostFilter(filters) is true (see
 *    fresherNeedsSavedSearches.service execute/count paths). Length
 *    guards (>120 company / >80 city/tag) live in that helper.
 *
 * Note also: filters.q / workModes / skills / roles / experience exist
 * on SavedSearchFilters but neither half of this module reads them.
 */

vi.mock('@fresherflow/database', async () => ({
    ...(await import('./helpers/dbEnums')),
}));

import {
    buildSavedSearchWhere,
    doesOpportunityMatchFilters,
    hasInstitutionOverlap,
    savedSearchNeedsPostFilter,
    selectAlertKindForMatch,
} from '../application/saved-search/matcher';
import type { MatchableOpportunity } from '../application/saved-search/matcher';

function makeOpp(overrides: Partial<MatchableOpportunity> = {}): MatchableOpportunity {
    return {
        id: 'opp-1',
        company: 'Acme Corp',
        locations: ['Bengaluru', 'Hyderabad'],
        tags: ['backend', 'node'],
        requiredSkills: ['TypeScript'],
        allowedPassoutYears: [2025, 2026],
        salaryMin: 400,
        salaryMax: 600,
        expiresAt: new Date('2026-12-01T00:00:00.000Z'),
        category: 'EMPLOYMENT',
        sector: 'PRIVATE',
        employmentTypes: ['FULL_TIME'],
        recruitmentMethod: 'REGULAR',
        workMode: 'ONSITE',
        ...overrides,
    };
}

describe('doesOpportunityMatchFilters: empty and company/city/tag/batch dimensions', () => {
    it('matches everything when no filters are set', () => {
        expect(doesOpportunityMatchFilters(makeOpp(), {})).toBe(true);
        expect(doesOpportunityMatchFilters(makeOpp({ company: 'Other', locations: [] }), {})).toBe(true);
    });

    it('matches company case-insensitively with surrounding whitespace trimmed', () => {
        expect(doesOpportunityMatchFilters(makeOpp(), { company: '  acme corp ' })).toBe(true);
        expect(doesOpportunityMatchFilters(makeOpp(), { company: 'ACME CORP' })).toBe(true);
    });

    it('requires the exact company name, not a substring', () => {
        expect(doesOpportunityMatchFilters(makeOpp(), { company: 'Acme' })).toBe(false);
        expect(doesOpportunityMatchFilters(makeOpp(), { company: 'Acme Corp Ltd' })).toBe(false);
    });

    it('applies a 120-character company filter but ignores a 121-character one', () => {
        expect(doesOpportunityMatchFilters(makeOpp(), { company: 'a'.repeat(120) })).toBe(false);
        expect(doesOpportunityMatchFilters(makeOpp(), { company: 'a'.repeat(121) })).toBe(true);
    });

    it('matches city case-insensitively against any listed location', () => {
        expect(doesOpportunityMatchFilters(makeOpp(), { city: 'bengaluru' })).toBe(true);
        expect(doesOpportunityMatchFilters(makeOpp(), { city: ' Hyderabad ' })).toBe(true);
        expect(doesOpportunityMatchFilters(makeOpp(), { city: 'Pune' })).toBe(false);
    });

    it('does not match a city filter when locations are missing at runtime', () => {
        const opp = makeOpp({ locations: undefined as unknown as string[] });
        expect(doesOpportunityMatchFilters(opp, { city: 'Bengaluru' })).toBe(false);
    });

    it('ignores an 81-character city filter but applies an 80-character one', () => {
        expect(doesOpportunityMatchFilters(makeOpp({ locations: [] }), { city: 'x'.repeat(81) })).toBe(true);
        expect(doesOpportunityMatchFilters(makeOpp({ locations: [] }), { city: 'x'.repeat(80) })).toBe(false);
    });

    it('matches a tag against tags or requiredSkills, case-insensitively', () => {
        expect(doesOpportunityMatchFilters(makeOpp(), { tag: 'Node' })).toBe(true);
        expect(doesOpportunityMatchFilters(makeOpp(), { tag: 'typescript' })).toBe(true);
        expect(doesOpportunityMatchFilters(makeOpp(), { tag: 'python' })).toBe(false);
    });

    it('does not match a tag filter when tags and skills are both null', () => {
        const opp = makeOpp({ tags: null, requiredSkills: null });
        expect(doesOpportunityMatchFilters(opp, { tag: 'node' })).toBe(false);
    });

    it('ignores an 81-character tag filter', () => {
        const opp = makeOpp({ tags: [], requiredSkills: [] });
        expect(doesOpportunityMatchFilters(opp, { tag: 'x'.repeat(81) })).toBe(true);
    });

    it('requires the batch year to be listed, and treats batch 0 as a real filter', () => {
        expect(doesOpportunityMatchFilters(makeOpp(), { batch: 2026 })).toBe(true);
        expect(doesOpportunityMatchFilters(makeOpp(), { batch: 2027 })).toBe(false);
        expect(doesOpportunityMatchFilters(makeOpp(), { batch: 0 })).toBe(false);
    });
});

describe('doesOpportunityMatchFilters: salary dimensions', () => {
    it('passes minSalary at the exact ceiling and fails one unit above it', () => {
        expect(doesOpportunityMatchFilters(makeOpp(), { minSalary: 600 })).toBe(true);
        expect(doesOpportunityMatchFilters(makeOpp(), { minSalary: 601 })).toBe(false);
    });

    it('falls back to salaryMin as the ceiling when salaryMax is undisclosed', () => {
        const opp = makeOpp({ salaryMax: null, salaryMin: 400 });
        expect(doesOpportunityMatchFilters(opp, { minSalary: 400 })).toBe(true);
        expect(doesOpportunityMatchFilters(opp, { minSalary: 401 })).toBe(false);
    });

    it('never excludes on minSalary when salary is fully undisclosed', () => {
        const opp = makeOpp({ salaryMax: null, salaryMin: null });
        expect(doesOpportunityMatchFilters(opp, { minSalary: 999999 })).toBe(true);
    });

    it('fails minSalary for an inverted range on the ceiling (salaryMax) alone', () => {
        // salaryMin 1000 >= 500 must NOT rescue the match: the predicate
        // ceiling is salaryMax (400 < 500). The builder encodes the same rule.
        const opp = makeOpp({ salaryMin: 1000, salaryMax: 400 });
        expect(doesOpportunityMatchFilters(opp, { minSalary: 500 })).toBe(false);
    });

    it('ignores a null minSalary filter entirely', () => {
        const opp = makeOpp({ salaryMin: 1, salaryMax: 1 });
        const filters = { minSalary: null as unknown as number };
        expect(doesOpportunityMatchFilters(opp, filters)).toBe(true);
    });

    it('passes maxSalary at the exact floor and fails one unit below it', () => {
        expect(doesOpportunityMatchFilters(makeOpp(), { maxSalary: 400 })).toBe(true);
        expect(doesOpportunityMatchFilters(makeOpp(), { maxSalary: 399 })).toBe(false);
    });

    it('never excludes on maxSalary when salaryMin is undisclosed, however large salaryMax is', () => {
        const opp = makeOpp({ salaryMin: null, salaryMax: 999999 });
        expect(doesOpportunityMatchFilters(opp, { maxSalary: 100 })).toBe(true);
    });

    it('ignores a null maxSalary filter entirely', () => {
        const opp = makeOpp({ salaryMin: 999999 });
        const filters = { maxSalary: null as unknown as number };
        expect(doesOpportunityMatchFilters(opp, filters)).toBe(true);
    });
});

describe('doesOpportunityMatchFilters: legacy type dimension', () => {
    it('job requires category EMPLOYMENT', () => {
        expect(doesOpportunityMatchFilters(makeOpp(), { type: 'job' })).toBe(true);
        expect(doesOpportunityMatchFilters(makeOpp({ category: 'GOVERNMENT' }), { type: 'job' })).toBe(false);
        expect(doesOpportunityMatchFilters(makeOpp({ category: null }), { type: 'job' })).toBe(false);
    });

    it('internship requires EMPLOYMENT and an INTERNSHIP employment type', () => {
        const filters = { type: 'internship' };
        expect(doesOpportunityMatchFilters(makeOpp({ employmentTypes: ['FULL_TIME', 'INTERNSHIP'] }), filters)).toBe(true);
        expect(doesOpportunityMatchFilters(makeOpp({ employmentTypes: ['FULL_TIME'] }), filters)).toBe(false);
        expect(doesOpportunityMatchFilters(makeOpp({ category: 'GOVERNMENT', employmentTypes: ['INTERNSHIP'] }), filters)).toBe(false);
        expect(doesOpportunityMatchFilters(makeOpp({ employmentTypes: null }), filters)).toBe(false);
    });

    it('walkin requires recruitmentMethod WALK_IN', () => {
        expect(doesOpportunityMatchFilters(makeOpp({ recruitmentMethod: 'WALK_IN' }), { type: 'walkin' })).toBe(true);
        expect(doesOpportunityMatchFilters(makeOpp({ recruitmentMethod: 'REGULAR' }), { type: 'walkin' })).toBe(false);
        expect(doesOpportunityMatchFilters(makeOpp({ recruitmentMethod: null }), { type: 'walkin' })).toBe(false);
    });

    // Fix: legacy type 'government' is a Sector, not a category
    // (OpportunityCategory has no GOVERNMENT member). It matches the
    // GOVERNMENT sector regardless of category, mirroring
    // resolveLegacyTypeFilter ({ sector: 'GOVERNMENT' }).
    it('government requires sector GOVERNMENT', () => {
        expect(doesOpportunityMatchFilters(makeOpp({ sector: 'GOVERNMENT' }), { type: 'government' })).toBe(true);
        expect(doesOpportunityMatchFilters(makeOpp({ sector: 'government' }), { type: 'government' })).toBe(true);
        expect(doesOpportunityMatchFilters(makeOpp({ category: 'GOVERNMENT' }), { type: 'government' })).toBe(false);
        expect(doesOpportunityMatchFilters(makeOpp({ category: 'EMPLOYMENT', sector: 'PRIVATE' }), { type: 'government' })).toBe(false);
        expect(doesOpportunityMatchFilters(makeOpp({ sector: null }), { type: 'government' })).toBe(false);
    });

    it('normalises legacy type casing and whitespace', () => {
        expect(doesOpportunityMatchFilters(makeOpp(), { type: ' Job ' })).toBe(true);
        expect(
            doesOpportunityMatchFilters(makeOpp({ employmentTypes: ['INTERNSHIP'] }), { type: 'INTERNSHIP' })
        ).toBe(true);
    });

    it('applies type and feedType together (AND semantics on the predicate side)', () => {
        const filters = { type: 'job', feedType: 'walkins' };
        expect(doesOpportunityMatchFilters(makeOpp({ recruitmentMethod: 'WALK_IN' }), filters)).toBe(true);
        expect(doesOpportunityMatchFilters(makeOpp({ recruitmentMethod: 'REGULAR' }), filters)).toBe(false);
    });

    it('ignores an unrecognised legacy type', () => {
        expect(doesOpportunityMatchFilters(makeOpp({ category: 'EVENT' }), { type: 'banana' })).toBe(true);
    });
});

describe('doesOpportunityMatchFilters: feedType dimension', () => {
    it('walkins requires WALK_IN', () => {
        expect(doesOpportunityMatchFilters(makeOpp({ recruitmentMethod: 'WALK_IN' }), { feedType: 'walkins' })).toBe(true);
        expect(doesOpportunityMatchFilters(makeOpp({ recruitmentMethod: 'ON_CAMPUS' }), { feedType: 'walkins' })).toBe(false);
    });

    it('internships checks employmentTypes only, unlike the legacy internship type', () => {
        const filters = { feedType: 'internships' };
        expect(doesOpportunityMatchFilters(makeOpp({ category: 'GOVERNMENT', employmentTypes: ['INTERNSHIP'] }), filters)).toBe(true);
        expect(doesOpportunityMatchFilters(makeOpp({ employmentTypes: ['FULL_TIME'] }), filters)).toBe(false);
        expect(doesOpportunityMatchFilters(makeOpp({ employmentTypes: null }), filters)).toBe(false);
    });

    it('remote requires workMode REMOTE regardless of stored casing, and fails when undisclosed', () => {
        expect(doesOpportunityMatchFilters(makeOpp({ workMode: 'remote' }), { feedType: 'remote' })).toBe(true);
        expect(doesOpportunityMatchFilters(makeOpp({ workMode: 'REMOTE' }), { feedType: 'remote' })).toBe(true);
        expect(doesOpportunityMatchFilters(makeOpp({ workMode: 'HYBRID' }), { feedType: 'remote' })).toBe(false);
        expect(doesOpportunityMatchFilters(makeOpp({ workMode: null }), { feedType: 'remote' })).toBe(false);
    });

    it('the 2026 feed requires passout year 2026', () => {
        expect(doesOpportunityMatchFilters(makeOpp(), { feedType: '2026' })).toBe(true);
        expect(doesOpportunityMatchFilters(makeOpp({ allowedPassoutYears: [2025] }), { feedType: '2026' })).toBe(false);
    });

    it('normalises feedType casing and ignores unrecognised feed types', () => {
        expect(doesOpportunityMatchFilters(makeOpp({ recruitmentMethod: 'WALK_IN' }), { feedType: 'WalkIns' })).toBe(true);
        expect(doesOpportunityMatchFilters(makeOpp(), { feedType: 'banana' })).toBe(true);
    });
});

describe('doesOpportunityMatchFilters: closingSoon window (pinned clock)', () => {
    const NOW = new Date('2026-06-01T12:00:00.000Z');

    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(NOW);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('matches an expiry exactly 72 hours away and one hour away (Date or ISO string)', () => {
        expect(
            doesOpportunityMatchFilters(makeOpp({ expiresAt: new Date('2026-06-04T12:00:00.000Z') }), { closingSoon: true })
        ).toBe(true);
        expect(
            doesOpportunityMatchFilters(makeOpp({ expiresAt: '2026-06-01T13:00:00.000Z' }), { closingSoon: true })
        ).toBe(true);
    });

    it('rejects an expiry one second beyond 72 hours', () => {
        expect(
            doesOpportunityMatchFilters(makeOpp({ expiresAt: new Date('2026-06-04T12:00:01.000Z') }), { closingSoon: true })
        ).toBe(false);
    });

    it('rejects an expiry at exactly now and in the past', () => {
        expect(doesOpportunityMatchFilters(makeOpp({ expiresAt: new Date('2026-06-01T12:00:00.000Z') }), { closingSoon: true })).toBe(false);
        expect(doesOpportunityMatchFilters(makeOpp({ expiresAt: new Date('2026-06-01T11:00:00.000Z') }), { closingSoon: true })).toBe(false);
    });

    it('rejects missing and unparseable expiry dates', () => {
        expect(doesOpportunityMatchFilters(makeOpp({ expiresAt: null }), { closingSoon: true })).toBe(false);
        expect(doesOpportunityMatchFilters(makeOpp({ expiresAt: 'not-a-date' }), { closingSoon: true })).toBe(false);
    });

    it('ignores expiry entirely when closingSoon is off', () => {
        expect(doesOpportunityMatchFilters(makeOpp({ expiresAt: null }), { closingSoon: false })).toBe(true);
    });
});

describe('doesOpportunityMatchFilters: combined filters', () => {
    const allFilters: SavedSearchFilters = {
        company: 'Acme Corp',
        city: 'Bengaluru',
        tag: 'node',
        batch: 2026,
        minSalary: 500,
        maxSalary: 500,
        type: 'job',
        feedType: 'remote',
    };

    it('matches only when every dimension passes', () => {
        const opp = makeOpp({ workMode: 'REMOTE' });
        expect(doesOpportunityMatchFilters(opp, allFilters)).toBe(true);
        expect(doesOpportunityMatchFilters(opp, { ...allFilters, batch: 2027 })).toBe(false);
        expect(doesOpportunityMatchFilters(opp, { ...allFilters, maxSalary: 399 })).toBe(false);
    });
});

describe('buildSavedSearchWhere', () => {
    it('builds the bare published/not-deleted where for empty filters', () => {
        expect(buildSavedSearchWhere({})).toEqual({
            status: 'PUBLISHED',
            deletedAt: null,
            AND: [],
        });
    });

    it('adds postedAt gte only when a since date is given', () => {
        const since = new Date('2026-05-01T00:00:00.000Z');
        expect(buildSavedSearchWhere({}, since)).toEqual({
            status: 'PUBLISHED',
            deletedAt: null,
            postedAt: { gte: since },
            AND: [],
        });
        expect(buildSavedSearchWhere({})).not.toHaveProperty('postedAt');
    });

    it('maps legacy type job (normalised) to category EMPLOYMENT', () => {
        expect(buildSavedSearchWhere({ type: ' Job ' })).toEqual({
            status: 'PUBLISHED',
            deletedAt: null,
            AND: [{ category: 'EMPLOYMENT' }],
        });
    });

    it('maps legacy type internship to EMPLOYMENT plus INTERNSHIP employment type', () => {
        expect(buildSavedSearchWhere({ type: 'internship' }).AND).toEqual([
            { category: 'EMPLOYMENT' },
            { employmentTypes: { has: 'INTERNSHIP' } },
        ]);
    });

    it('maps legacy type walkin to WALK_IN recruitment method', () => {
        expect(buildSavedSearchWhere({ type: 'walkin' }).AND).toEqual([{ recruitmentMethod: 'WALK_IN' }]);
    });

    // Fix: legacy type 'government' is a Sector, not a category
    // (OpportunityCategory has no GOVERNMENT member; Sector.GOVERNMENT
    // lives on Opportunity.sector). The builder encodes it as a sector
    // condition, mirroring resolveLegacyTypeFilter and the predicate.
    it('maps legacy type government to the GOVERNMENT sector', () => {
        expect(buildSavedSearchWhere({ type: 'government' }).AND).toEqual([{ sector: 'GOVERNMENT' }]);
        expect(buildSavedSearchWhere({ type: ' Government ' }).AND).toEqual([{ sector: 'GOVERNMENT' }]);
        expect(buildSavedSearchWhere({ type: 'GOVERNMENT' }).AND).toEqual([{ sector: 'GOVERNMENT' }]);
    });

    it('maps feedType walkins/internships when no legacy type is set', () => {
        expect(buildSavedSearchWhere({ feedType: 'walkins' }).AND).toEqual([{ recruitmentMethod: 'WALK_IN' }]);
        expect(buildSavedSearchWhere({ feedType: 'internships' }).AND).toEqual([
            { employmentTypes: { has: 'INTERNSHIP' } },
        ]);
    });

    // Fix: feedType walkins/internships were suppressed whenever any type
    // was set (else-if chain). The predicate ANDs both dimensions.
    it('ANDs feedType with type instead of suppressing it', () => {
        expect(buildSavedSearchWhere({ type: 'job', feedType: 'walkins' }).AND).toEqual([
            { category: 'EMPLOYMENT' },
            { recruitmentMethod: 'WALK_IN' },
        ]);
        expect(buildSavedSearchWhere({ type: 'job', feedType: 'internships' }).AND).toEqual([
            { category: 'EMPLOYMENT' },
            { employmentTypes: { has: 'INTERNSHIP' } },
        ]);
        expect(buildSavedSearchWhere({ type: 'walkin', feedType: 'internships' }).AND).toEqual([
            { recruitmentMethod: 'WALK_IN' },
            { employmentTypes: { has: 'INTERNSHIP' } },
        ]);
    });

    // Fix: feedType comparisons were exact-lowercase; the predicate
    // normalises casing/whitespace ('WalkIns' works predicate-side).
    it('normalises feedType casing and whitespace like the predicate', () => {
        expect(buildSavedSearchWhere({ feedType: ' WalkIns ' }).AND).toEqual([{ recruitmentMethod: 'WALK_IN' }]);
        expect(buildSavedSearchWhere({ feedType: 'INTERNSHIPS' }).AND).toEqual([
            { employmentTypes: { has: 'INTERNSHIP' } },
        ]);
        expect(buildSavedSearchWhere({ feedType: ' Remote ' }).AND).toEqual([{ workMode: 'REMOTE' }]);
    });

    it('maps feedType remote and 2026 independently of type', () => {
        expect(buildSavedSearchWhere({ feedType: 'remote' }).AND).toEqual([{ workMode: 'REMOTE' }]);
        expect(buildSavedSearchWhere({ feedType: '2026' }).AND).toEqual([{ allowedPassoutYears: { has: 2026 } }]);
        expect(buildSavedSearchWhere({ type: 'job', feedType: 'remote' }).AND).toEqual([
            { category: 'EMPLOYMENT' },
            { workMode: 'REMOTE' },
        ]);
    });

    it('ignores an unrecognised legacy type, matching the predicate tolerance', () => {
        expect(buildSavedSearchWhere({ type: 'banana' }).AND).toEqual([]);
    });

    // Fix: city/tag/company are no longer emitted as exact-match Prisma
    // conditions. has() is case-sensitive and no stored-value trim is
    // expressible, so those conditions dropped predicate-passing rows.
    // The builder is a superset for these dimensions; callers post-filter
    // with the predicate (savedSearchNeedsPostFilter). Batch stays exact.
    it('omits city/tag/company conditions (post-filter superset) but keeps batch exact', () => {
        expect(
            buildSavedSearchWhere({ city: 'Bengaluru', tag: 'backend', company: 'Acme', batch: 2025 }).AND
        ).toEqual([{ allowedPassoutYears: { has: 2025 } }]);
    });

    // Fix: batch used truthiness, so batch 0 was silently dropped; the
    // predicate applies it (batch !== undefined).
    it('keeps batch 0 as a real filter', () => {
        expect(buildSavedSearchWhere({ batch: 0 }).AND).toEqual([{ allowedPassoutYears: { has: 0 } }]);
    });

    // The post-filter trigger mirrors the predicate length guards exactly:
    // company <= 120, city/tag <= 80. Over-length values are ignored by
    // both halves, so they need no post-filter (and emit no condition).
    it('savedSearchNeedsPostFilter mirrors the predicate length guards', () => {
        expect(savedSearchNeedsPostFilter({})).toBe(false);
        expect(savedSearchNeedsPostFilter({ type: 'job', batch: 2026 })).toBe(false);
        expect(savedSearchNeedsPostFilter({ company: 'Acme' })).toBe(true);
        expect(savedSearchNeedsPostFilter({ company: 'a'.repeat(120) })).toBe(true);
        expect(savedSearchNeedsPostFilter({ company: 'a'.repeat(121) })).toBe(false);
        expect(savedSearchNeedsPostFilter({ city: 'Bengaluru' })).toBe(true);
        expect(savedSearchNeedsPostFilter({ city: 'x'.repeat(80) })).toBe(true);
        expect(savedSearchNeedsPostFilter({ city: 'x'.repeat(81) })).toBe(false);
        expect(savedSearchNeedsPostFilter({ tag: 'node' })).toBe(true);
        expect(savedSearchNeedsPostFilter({ tag: ' typescript ' })).toBe(true);
        expect(savedSearchNeedsPostFilter({ tag: 'x'.repeat(81) })).toBe(false);
        expect(savedSearchNeedsPostFilter({ city: '' })).toBe(false);
    });

    // Fix: minSalary now encodes the predicate ceiling rule exactly —
    // pass iff salaryMax >= min, or salaryMax is null and (salaryMin >= min
    // or salaryMin is null). The old OR over both bounds wrongly passed
    // inverted ranges (salaryMin >= min with salaryMax < min) and wrongly
    // excluded fully-undisclosed salaries, which the predicate never does.
    it('maps minSalary to the predicate ceiling rule (incl. undisclosed pass-through, zero)', () => {
        expect(buildSavedSearchWhere({ minSalary: 500 }).AND).toEqual([
            {
                OR: [
                    { salaryMax: { gte: 500 } },
                    { AND: [{ salaryMax: null }, { salaryMin: { gte: 500 } }] },
                    { AND: [{ salaryMax: null }, { salaryMin: null }] },
                ],
            },
        ]);
        expect(buildSavedSearchWhere({ minSalary: 0 }).AND).toEqual([
            {
                OR: [
                    { salaryMax: { gte: 0 } },
                    { AND: [{ salaryMax: null }, { salaryMin: { gte: 0 } }] },
                    { AND: [{ salaryMax: null }, { salaryMin: null }] },
                ],
            },
        ]);
    });

    // Fix: maxSalary now encodes the predicate floor rule — undisclosed
    // salaryMin never excludes (old bare lte dropped null-salaryMin rows).
    it('maps maxSalary to salaryMin lte OR undisclosed', () => {
        expect(buildSavedSearchWhere({ maxSalary: 900 }).AND).toEqual([
            { OR: [{ salaryMin: { lte: 900 } }, { salaryMin: null }] },
        ]);
    });

    // Fix: closingSoon had no lower bound, so already-expired published
    // rows passed. The predicate requires 0 < hoursLeft <= 72.
    it('bounds closingSoon below by now (no already-expired rows)', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-06-01T12:00:00.000Z'));
        try {
            expect(buildSavedSearchWhere({ closingSoon: true }).AND).toEqual([
                {
                    expiresAt: {
                        gt: new Date('2026-06-01T12:00:00.000Z'),
                        lte: new Date('2026-06-04T12:00:00.000Z'),
                    },
                },
            ]);
        } finally {
            vi.useRealTimers();
        }
    });

    it('builds the full combined where with since and closingSoon pinned by fake timers', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-06-01T12:00:00.000Z'));
        try {
            const since = new Date('2026-05-01T00:00:00.000Z');
            const where = buildSavedSearchWhere(
                {
                    type: 'internship',
                    feedType: 'remote',
                    city: 'Bengaluru',
                    tag: 'backend',
                    company: 'Acme',
                    batch: 2026,
                    minSalary: 500,
                    maxSalary: 900,
                    closingSoon: true,
                },
                since
            );
            expect(where).toEqual({
                status: 'PUBLISHED',
                deletedAt: null,
                postedAt: { gte: since },
                AND: [
                    { category: 'EMPLOYMENT' },
                    { employmentTypes: { has: 'INTERNSHIP' } },
                    { workMode: 'REMOTE' },
                    // Fix: city/tag/company omitted (predicate post-filter contract).
                    { allowedPassoutYears: { has: 2026 } },
                    {
                        OR: [
                            { salaryMax: { gte: 500 } },
                            { AND: [{ salaryMax: null }, { salaryMin: { gte: 500 } }] },
                            { AND: [{ salaryMax: null }, { salaryMin: null }] },
                        ],
                    },
                    { OR: [{ salaryMin: { lte: 900 } }, { salaryMin: null }] },
                    {
                        expiresAt: {
                            gt: new Date('2026-06-01T12:00:00.000Z'),
                            lte: new Date('2026-06-04T12:00:00.000Z'),
                        },
                    },
                ],
            });
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('hasInstitutionOverlap', () => {
    it('matches any opportunity when the search has no linked institutions', () => {
        expect(hasInstitutionOverlap([], [])).toBe(true);
        expect(hasInstitutionOverlap([], ['inst-1'])).toBe(true);
    });

    it('matches on any single shared institution', () => {
        expect(hasInstitutionOverlap(['inst-1'], ['inst-1', 'inst-2'])).toBe(true);
        expect(hasInstitutionOverlap(['inst-1', 'inst-2'], ['inst-2'])).toBe(true);
    });

    it('does not match with no overlap, including an opportunity with none', () => {
        expect(hasInstitutionOverlap(['inst-1'], ['inst-2'])).toBe(false);
        expect(hasInstitutionOverlap(['inst-1'], [])).toBe(false);
    });
});

describe('selectAlertKindForMatch', () => {
    it('selects CAMPUS_DRIVE for campus methods targeting institutions', () => {
        expect(selectAlertKindForMatch({ recruitmentMethod: 'ON_CAMPUS', institutionIds: ['inst-1'] })).toBe('CAMPUS_DRIVE');
        expect(selectAlertKindForMatch({ recruitmentMethod: 'POOL_CAMPUS', institutionIds: ['inst-1'] })).toBe('CAMPUS_DRIVE');
        expect(selectAlertKindForMatch({ recruitmentMethod: 'WALK_IN', institutionIds: ['inst-1'] })).toBe('CAMPUS_DRIVE');
        expect(selectAlertKindForMatch({ recruitmentMethod: 'on_campus', institutionIds: ['inst-1'] })).toBe('CAMPUS_DRIVE');
    });

    it('selects NEW_JOB for campus methods without institution targeting', () => {
        expect(selectAlertKindForMatch({ recruitmentMethod: 'WALK_IN', institutionIds: [] })).toBe('NEW_JOB');
        expect(selectAlertKindForMatch({ recruitmentMethod: 'ON_CAMPUS' })).toBe('NEW_JOB');
    });

    it('selects NEW_JOB for non-campus methods even with institutions, and for missing fields', () => {
        expect(selectAlertKindForMatch({ recruitmentMethod: 'REGULAR', institutionIds: ['inst-1'] })).toBe('NEW_JOB');
        expect(selectAlertKindForMatch({ recruitmentMethod: 'OFF_CAMPUS', institutionIds: ['inst-1'] })).toBe('NEW_JOB');
        expect(selectAlertKindForMatch({ recruitmentMethod: null, institutionIds: ['inst-1'] })).toBe('NEW_JOB');
        expect(selectAlertKindForMatch({})).toBe('NEW_JOB');
    });
});
