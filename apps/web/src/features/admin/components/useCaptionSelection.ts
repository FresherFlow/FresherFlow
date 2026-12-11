import { useEffect, useState } from 'react';

import { Opportunity } from '@fresherflow/types';
import toast from 'react-hot-toast';

import {
    filterOpportunitiesBySearch,
    getActiveOpportunity,
    getSelectAllOppIds,
    groupOpportunitiesByDateCategory,
    sortDateCategories,
    toggleCollapsedCategory,
    toggleDateGroupSelectedOppIds,
    toggleSelectedOppId,
} from './captionsToolUtils';

export interface UseCaptionSelectionArgs {
    fetchBootstrapFeed: () => Promise<{ opportunities: Opportunity[] } | null>;
}

/**
 * Feed/selection state extracted verbatim from CaptionsTool: the
 * mount-only bootstrap-feed fetch, the search filter, the active
 * opportunity, date grouping, and the select-all/toggle handlers.
 * The fetcher is an explicit input (the component passes
 * adminApi.getBootstrapFeed); the effect keeps its original empty
 * dependency list, so it still runs once on mount. The bulk-preview
 * platform stays in the component: it is preview state, only passed
 * alongside selectedOppIds to formatBulkCaption, not selection state.
 */
export function useCaptionSelection({ fetchBootstrapFeed }: UseCaptionSelectionArgs) {
    const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedOppIds, setSelectedOppIds] = useState<string[]>([]);
    const [activeOppId, setActiveOppId] = useState<string | null>(null);
    const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});

    const toggleCollapseCategory = (category: string) => {
        setCollapsedCategories((prev) => toggleCollapsedCategory(prev, category));
    };

    // Fetch the latest opportunities from CDN / bootstrap feed via local proxy
    useEffect(() => {
        async function loadFeed() {
            try {
                const data = await fetchBootstrapFeed();
                if (!data) throw new Error('Failed to fetch opportunities');
                const list = data.opportunities;
                setOpportunities(list);
                if (list.length > 0) {
                    setActiveOppId(list[0].id);
                }
            } catch (err) {
                console.error('[Captions Feed Load Failed]', err);
                toast.error('Could not load opportunities from feed.');
            } finally {
                setLoading(false);
            }
        }
        loadFeed();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // Filter opportunities
    const filteredOpportunities = filterOpportunitiesBySearch(opportunities, searchQuery);

    const activeOpportunity = getActiveOpportunity(opportunities, activeOppId);

    const handleSelectAll = () => {
        setSelectedOppIds(getSelectAllOppIds(selectedOppIds, filteredOpportunities));
    };

    const toggleSelectOpp = (id: string) => {
        setSelectedOppIds((prev) => toggleSelectedOppId(prev, id));
    };

    // Group opportunities by date category
    const groupedOpportunities = groupOpportunitiesByDateCategory(filteredOpportunities);

    const sortedCategories = sortDateCategories(groupedOpportunities);

    const toggleSelectDateGroup = (category: string) => {
        setSelectedOppIds((prev) =>
            toggleDateGroupSelectedOppIds(category, groupedOpportunities, selectedOppIds, prev),
        );
    };

    return {
        opportunities,
        loading,
        searchQuery,
        setSearchQuery,
        selectedOppIds,
        activeOppId,
        setActiveOppId,
        collapsedCategories,
        toggleCollapseCategory,
        filteredOpportunities,
        activeOpportunity,
        groupedOpportunities,
        sortedCategories,
        handleSelectAll,
        toggleSelectOpp,
        toggleSelectDateGroup,
    };
}
