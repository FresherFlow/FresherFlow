/**
 * Phase 6 - the one place a public search/filter request is turned into
 * database predicates.
 *
 * Before this module the taxonomy was filtered through three unrelated
 * `normalizeTypeParam` implementations (public `_helpers`, `feed.ts`, admin
 * `_helpers`), and the public search route spread a Prisma where-input into a
 * `SearchOptions` object it did not belong in, silently dropping the filter.
 * Every dimension now lives here so search, feed, and the Phase 7 saved-search
 * matcher cannot drift apart.
 *
 * The split taxonomy means a single legacy `?type=` value can expand into
 * several columns (INTERNSHIP is a category AND an employment type), which is
 * why the legacy resolver returns a partial dimensions object rather than a
 * single enum value.
 *
 * Contract: `parseOpportunityFilters` NEVER throws on bad input. An
 * unparseable value is dropped, so one hostile query string cannot 500 search.
 */

/**
 * Opportunity search/filter facade.
 *
 * Each concern lives in its own sibling module; this facade re-exports
 * the previously public names so existing imports from './filters'
 * keep working unchanged:
 *
 * - ./filtersShared (sort keys, limits, enum allowlists, raw-input
 *   normalizers and the OpportunityFilters shape; only the previously
 *   public names are re-exported from it)
 * - ./filtersLegacy (legacy mixed `?type=` resolution)
 * - ./filtersParse (parseOpportunityFilters)
 * - ./filtersSql (buildOpportunityFilterSql, buildOpportunityOrderSql)
 *
 * Nothing in those modules may import from filters.ts: this facade
 * re-exports them, so an import back would be a cycle.
 */

export {
    SEARCH_SORT_KEYS,
    MAX_SEARCH_LIMIT,
    MAX_SEARCH_PAGE,
    MAX_SEARCH_OFFSET,
    MAX_SALARY,
    MAX_TAG_LENGTH,
    MAX_LIST_VALUES,
    MAX_QUERY_LENGTH,
} from './filtersShared';
export type { OpportunityFilters, SearchSortKey } from './filtersShared';
export { resolveLegacyTypeFilter } from './filtersLegacy';
export { parseOpportunityFilters } from './filtersParse';
export { buildOpportunityOrderSql, buildOpportunityFilterSql } from './filtersSql';
