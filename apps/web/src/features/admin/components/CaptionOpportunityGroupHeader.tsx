'use client';

import { ChevronDownIcon, ChevronRightIcon } from '@heroicons/react/24/outline';

export interface CaptionOpportunityGroupHeaderProps {
    category: string;
    isCollapsed: boolean;
    isGroupSelected: boolean;
    onToggleCollapse: (category: string) => void;
    onToggleGroupSelect: (category: string) => void;
}

// Opportunity group header extracted verbatim from CaptionsTool.
// Collapse and selection state stay in the parent (via
// useCaptionSelection) and arrive as props; the parent keeps the
// collapsedCategories lookup and the isDateGroupSelected derivation.
export function CaptionOpportunityGroupHeader({ category, isCollapsed, isGroupSelected, onToggleCollapse, onToggleGroupSelect }: CaptionOpportunityGroupHeaderProps) {
    return (
        <h4
            onClick={() => onToggleCollapse(category)}
            className="sticky top-0 bg-surface-warm dark:bg-card z-10 py-1.5 text-xs font-bold uppercase tracking-wider text-primary border-b border-border flex items-center justify-between cursor-pointer select-none hover:text-primary/80"
        >
            <span className="flex items-center gap-1">
                {isCollapsed ? (
                    <ChevronRightIcon className="h-3 w-3" />
                ) : (
                    <ChevronDownIcon className="h-3 w-3" />
                )}
                {category}
            </span>
            <button
                onClick={(e) => {
                    e.stopPropagation();
                    onToggleGroupSelect(category);
                }}
                className="text-xs font-bold text-muted-foreground hover:text-primary transition-colors cursor-pointer"
            >
                {isGroupSelected ? 'Deselect Group' : 'Select Group'}
            </button>
        </h4>
    );
}
