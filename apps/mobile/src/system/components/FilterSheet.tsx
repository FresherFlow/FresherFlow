import React from 'react';
import { ExploreFilters } from '@/hooks/useExplore';
import { FilterSheet as UnifiedFilterSheet } from './sheets/FilterSheet';
import type { FilterSheetRef } from './sheets/FilterSheet';

export type { FilterSheetRef };

interface FilterSheetProps {
    filters: ExploreFilters;
    onApply: (filters: ExploreFilters) => void;
    onClose?: () => void;
}

/**
 * Legacy private-filter entry point. The implementation now lives in the
 * unified sheets/FilterSheet (variant="private"); this wrapper keeps the
 * old import path and props working with no behaviour change.
 */
export const FilterSheet = React.forwardRef<FilterSheetRef, FilterSheetProps>(
    ({ filters, onApply, onClose }, ref) => (
        <UnifiedFilterSheet ref={ref} variant="private" filters={filters} onApply={onApply} onClose={onClose} />
    )
);

FilterSheet.displayName = 'FilterSheet';