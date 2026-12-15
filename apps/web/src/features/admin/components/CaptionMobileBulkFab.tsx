'use client';

import { SparklesIcon } from '@heroicons/react/24/outline';

export interface CaptionMobileBulkFabProps {
    selectedCount: number;
    onOpen: () => void;
}

export function CaptionMobileBulkFab({ selectedCount, onOpen }: CaptionMobileBulkFabProps) {
    return (
        <div className="fixed bottom-6 right-6 z-40 lg:hidden">
            <button
                onClick={onOpen}
                disabled={selectedCount === 0}
                className="flex items-center gap-2 px-4 py-3 rounded-2xl bg-primary text-primary-foreground shadow-2xl hover:scale-105 active:scale-95 transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold"
                title="Bulk caption"
            >
                <SparklesIcon className="h-4 w-4" />
                {selectedCount > 0 ? `Bulk (${selectedCount})` : 'Bulk'}
            </button>
        </div>
    );
}
