import prisma from '../../database/prisma';
import { AppError } from '../../../middleware/errorHandler';
import {
    buildSavedSearchWhere,
    doesOpportunityMatchFilters,
    savedSearchNeedsPostFilter,
} from '../../../application/saved-search/matcher';
import type { MatchableOpportunity } from '../../../application/saved-search/matcher';
import type { Prisma } from '@prisma/client';
import type { SavedSearch, SavedSearchFilters } from '@fresherflow/types';

type MatchableRow = {
    id: string;
    company: string;
    locations: string[];
    tags: string[] | null;
    requiredSkills: string[] | null;
    allowedPassoutYears: number[];
    salaryMin: number | null;
    salaryMax: number | null;
    expiresAt: Date | null;
    category: unknown;
    sector: unknown;
    employmentTypes: unknown;
    recruitmentMethod: unknown;
    workMode: unknown;
};

/** Map a Prisma opportunity row to the matcher's plain input shape. */
function toMatchableOpportunity(row: MatchableRow): MatchableOpportunity {
    return {
        id: row.id,
        company: row.company,
        locations: row.locations,
        tags: row.tags,
        requiredSkills: row.requiredSkills,
        allowedPassoutYears: row.allowedPassoutYears,
        salaryMin: row.salaryMin,
        salaryMax: row.salaryMax,
        expiresAt: row.expiresAt,
        category: row.category as unknown as string,
        sector: row.sector as unknown as string,
        employmentTypes: row.employmentTypes as unknown as string[],
        recruitmentMethod: row.recruitmentMethod as unknown as string,
        workMode: row.workMode as unknown as string,
    };
}

// ============================================================================
// SAVED SEARCHES
// ============================================================================

export async function listSavedSearches(userId: string): Promise<SavedSearch[]> {
    const searches = await prisma.savedSearch.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
    });

    // Compute new match counts since last notification
    const withCounts = await Promise.all(
        searches.map(async (search) => {
            const filters = search.filters as SavedSearchFilters;
            let newMatchCount = 0;
            try {
                newMatchCount = await countMatchesForFilters(filters, search.lastNotifiedAt ?? search.createdAt);
            } catch {
                newMatchCount = 0;
            }
            return {
                id: search.id,
                userId: search.userId,
                name: search.name,
                filters,
                alertEnabled: search.alertEnabled,
                lastMatchedAt: search.lastMatchedAt?.toISOString() ?? null,
                lastNotifiedAt: search.lastNotifiedAt?.toISOString() ?? null,
                createdAt: search.createdAt.toISOString(),
                updatedAt: search.updatedAt.toISOString(),
                newMatchCount,
            } satisfies SavedSearch;
        })
    );

    return withCounts;
}

export async function createSavedSearch(
    userId: string,
    input: { name: string; filters: SavedSearchFilters; alertEnabled?: boolean }
): Promise<SavedSearch> {
    const search = await prisma.savedSearch.create({
        data: {
            userId,
            name: input.name,
            filters: input.filters as unknown as Prisma.InputJsonValue,
            alertEnabled: input.alertEnabled ?? true,
        },
    });

    return {
        id: search.id,
        userId: search.userId,
        name: search.name,
        filters: search.filters as SavedSearchFilters,
        alertEnabled: search.alertEnabled,
        lastMatchedAt: null,
        lastNotifiedAt: null,
        createdAt: search.createdAt.toISOString(),
        updatedAt: search.updatedAt.toISOString(),
        newMatchCount: 0,
    };
}

export async function updateSavedSearch(
    userId: string,
    searchId: string,
    input: { name?: string; alertEnabled?: boolean }
): Promise<SavedSearch> {
    const existing = await prisma.savedSearch.findFirst({ where: { id: searchId, userId } });
    if (!existing) throw new AppError('Saved search not found', 404);

    const search = await prisma.savedSearch.update({
        where: { id: searchId },
        data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.alertEnabled !== undefined ? { alertEnabled: input.alertEnabled } : {}),
        },
    });

    return {
        id: search.id,
        userId: search.userId,
        name: search.name,
        filters: search.filters as SavedSearchFilters,
        alertEnabled: search.alertEnabled,
        lastMatchedAt: search.lastMatchedAt?.toISOString() ?? null,
        lastNotifiedAt: search.lastNotifiedAt?.toISOString() ?? null,
        createdAt: search.createdAt.toISOString(),
        updatedAt: search.updatedAt.toISOString(),
    };
}

export async function deleteSavedSearch(userId: string, searchId: string): Promise<void> {
    const existing = await prisma.savedSearch.findFirst({ where: { id: searchId, userId } });
    if (!existing) throw new AppError('Saved search not found', 404);
    await prisma.savedSearch.delete({ where: { id: searchId } });
}

/**
 * Phase 7 — saved-search execution.
 *
 * Runs one owned saved search against live listings using the shared
 * matcher. Institution scoping: a search with linked institutions only
 * returns opportunities targeting at least one of the same institutions.
 *
 * The builder where is exact except for company/city/tag, which have no
 * faithful Prisma encoding (see buildSavedSearchWhere). When
 * savedSearchNeedsPostFilter(filters) is true, candidates are fetched
 * unpaginated, post-filtered with the canonical predicate, and paginated
 * in memory so matches and total stay exact.
 */
export async function executeSavedSearch(
    userId: string,
    searchId: string,
    params: { page: number; limit: number }
): Promise<{
    searchId: string;
    matches: Array<Record<string, unknown>>;
    total: number;
    page: number;
    limit: number;
    hasMore: boolean;
}> {
    const search = await prisma.savedSearch.findFirst({
        where: { id: searchId, userId },
        include: { institutions: { select: { institutionId: true } } },
    });
    if (!search) throw new AppError('Saved search not found', 404);

    const filters = search.filters as SavedSearchFilters;
    const where = buildSavedSearchWhere(filters);
    const searchInstitutionIds = search.institutions.map((r) => r.institutionId);

    const page = Math.max(1, Math.min(params.page, 100));
    const limit = Math.max(1, Math.min(params.limit, 50));

    const fullWhere =
        searchInstitutionIds.length > 0
            ? { ...where, institutions: { some: { institutionId: { in: searchInstitutionIds } } } }
            : where;

    const displaySelect = {
        id: true,
        slug: true,
        title: true,
        company: true,
        locations: true,
        salaryRange: true,
        allowedPassoutYears: true,
        postedAt: true,
        expiresAt: true,
    } as const;

    if (savedSearchNeedsPostFilter(filters)) {
        const rows = await prisma.opportunity.findMany({
            where: fullWhere,
            orderBy: { postedAt: 'desc' },
            select: {
                ...displaySelect,
                tags: true,
                requiredSkills: true,
                salaryMin: true,
                salaryMax: true,
                category: true,
                sector: true,
                employmentTypes: true,
                recruitmentMethod: true,
                workMode: true,
            },
        });
        const matched = rows.filter((row) => doesOpportunityMatchFilters(toMatchableOpportunity(row), filters));
        const total = matched.length;
        const pageRows = matched.slice((page - 1) * limit, page * limit);
        return {
            searchId,
            matches: pageRows.map((row) => ({
                id: row.id,
                slug: row.slug,
                title: row.title,
                company: row.company,
                locations: row.locations,
                salaryRange: row.salaryRange,
                allowedPassoutYears: row.allowedPassoutYears,
                postedAt: row.postedAt,
                expiresAt: row.expiresAt,
            })) as unknown as Array<Record<string, unknown>>,
            total,
            page,
            limit,
            hasMore: page * limit < total,
        };
    }

    const [total, rows] = await Promise.all([
        prisma.opportunity.count({ where: fullWhere }),
        prisma.opportunity.findMany({
            where: fullWhere,
            orderBy: { postedAt: 'desc' },
            skip: (page - 1) * limit,
            take: limit,
            select: displaySelect,
        }),
    ]);

    return {
        searchId,
        matches: rows as unknown as Array<Record<string, unknown>>,
        total,
        page,
        limit,
        hasMore: page * limit < total,
    };
}

/**
 * Count published opportunities matching the saved filters posted after
 * `since`. Delegates to buildSavedSearchWhere so counting and execution
 * share one where shape; when the builder is only a superset
 * (company/city/tag), candidates are post-filtered with the predicate
 * for an exact count.
 */
async function countMatchesForFilters(filters: SavedSearchFilters, since: Date): Promise<number> {
    const where = buildSavedSearchWhere(filters, since);
    if (!savedSearchNeedsPostFilter(filters)) {
        return prisma.opportunity.count({ where });
    }
    const rows = await prisma.opportunity.findMany({
        where,
        select: {
            id: true,
            company: true,
            locations: true,
            tags: true,
            requiredSkills: true,
            allowedPassoutYears: true,
            salaryMin: true,
            salaryMax: true,
            expiresAt: true,
            category: true,
            sector: true,
            employmentTypes: true,
            recruitmentMethod: true,
            workMode: true,
        },
    });
    return rows.filter((row) => doesOpportunityMatchFilters(toMatchableOpportunity(row), filters)).length;
}
