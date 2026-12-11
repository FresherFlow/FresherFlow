import React from 'react';
import { FilterSheet as UnifiedFilterSheet } from './sheets/FilterSheet';
import type { FilterSheetRef, GovtExploreFilters } from './sheets/FilterSheet';

export type { FilterSheetRef, GovtExploreFilters };

interface GovtFilterSheetProps {
    filters: GovtExploreFilters;
    onApply: (filters: GovtExploreFilters) => void;
    onClose?: () => void;
}

/**
 * Legacy government-filter entry point. The implementation now lives in
 * the unified sheets/FilterSheet (variant="government"); this wrapper
 * keeps the old import path and props working with no behaviour change.
 */
export const GovtFilterSheet = React.forwardRef<FilterSheetRef, GovtFilterSheetProps>(
    ({ filters, onApply, onClose }, ref) => (
        <UnifiedFilterSheet ref={ref} variant="government" filters={filters} onApply={onApply} onClose={onClose} />
    )
);

GovtFilterSheet.displayName = 'GovtFilterSheet';