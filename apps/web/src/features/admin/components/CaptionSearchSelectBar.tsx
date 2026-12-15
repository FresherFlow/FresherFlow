'use client';

import { MagnifyingGlassIcon } from '@heroicons/react/24/outline';

export interface CaptionSearchSelectBarProps {
    searchQuery: string;
    onSearchQueryChange: (value: string) => void;
    isAllFilteredSelected: boolean;
    onSelectAll: () => void;
}

export function CaptionSearchSelectBar({
    searchQuery,
    onSearchQueryChange,
    isAllFilteredSelected,
    onSelectAll,
}: CaptionSearchSelectBarProps) {
    return (
        <div className="flex items-center gap-3 shrink-0">
            <div className="relative flex-1">
                <MagnifyingGlassIcon className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <input
                    type="text"
                    placeholder="Search by company or role..."
                    value={searchQuery}
                    onChange={(e) => onSearchQueryChange(e.target.value)}
                    className="w-full bg-muted/20 border border-border rounded-xl pl-9 pr-4 py-2 text-xs focus:ring-1 focus:ring-primary outline-none"
                />
            </div>
            <button
                onClick={onSelectAll}
                className="px-3 py-2 rounded-xl border border-border bg-muted hover:bg-muted/80 text-xs font-semibold shrink-0"
            >
                {isAllFilteredSelected ? 'Clear All' : 'Select All'}
            </button>
        </div>
    );
}
