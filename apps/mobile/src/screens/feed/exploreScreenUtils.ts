import type { ExploreFilters } from '@/hooks/useExplore';

export const getResultsText = ({
    derivedCompanies,
    filters,
    activeFilterCount,
    resultsCount,
    searchQuery,
    viewMode,
}: {
    derivedCompanies: { length: number };
    filters: Pick<ExploreFilters, 'types' | 'tag'>;
    activeFilterCount: number;
    resultsCount: number;
    searchQuery: string;
    viewMode: 'opportunities' | 'companies';
}): string => {
    if (viewMode === 'companies') return `Found ${derivedCompanies.length} companies`;
    if (!searchQuery && activeFilterCount === 0) return `Recent Opportunities`;
    let text = `Found ${resultsCount} results`;
    if (searchQuery.trim()) text += ` for "${searchQuery}"`;
    else if (filters.types && filters.types.length > 0) {
        const labels = filters.types.map(t => t === 'JOB' ? 'jobs' : t === 'INTERNSHIP' ? 'internships' : 'walk-ins').join(', ');
        text = `Found ${resultsCount} ${labels}`;
    } else if (filters.tag) {
        text = `Found ${resultsCount} for ${filters.tag}`;
    }
    return text;
};