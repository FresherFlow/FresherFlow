'use client';
/* eslint-disable shadcn/no-arbitrary-values, shadcn/no-unknown-classes, shadcn/no-restyle, shadcn/require-static-classes, shadcn/no-raw-colors */

import { TYPE_META } from './contributeSheetConstants';
import type { ContributeType } from './ContributeSheet';

export interface ContributeSheetTypePickerProps {
    onTypeChange: (type: ContributeType) => void;
}

export function ContributeSheetTypePicker({ onTypeChange }: ContributeSheetTypePickerProps) {
    return (
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-6 py-5">
            {(Object.keys(TYPE_META) as ContributeType[]).map((t) => (
                <button
                    key={t}
                    type="button"
                    onClick={() => onTypeChange(t)}
                    className="w-full rounded-xl border border-border bg-card p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                    <p className="text-sm font-semibold text-foreground">{TYPE_META[t].title}</p>
                    <p className="text-xs text-muted-foreground">{TYPE_META[t].description}</p>
                </button>
            ))}
        </div>
    );
}
