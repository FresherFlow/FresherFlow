'use client';
/* eslint-disable shadcn/no-arbitrary-values, shadcn/no-unknown-classes, shadcn/no-restyle, shadcn/require-static-classes, shadcn/no-raw-colors */

import type { ReactNode } from 'react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/Sheet';

export interface ContributeSheetShellProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    submitting: boolean;
    meta: { title: string; description: string } | null;
    children: ReactNode;
}

export function ContributeSheetShell({ open, onOpenChange, submitting, meta, children }: ContributeSheetShellProps) {
    return (
        <Sheet
            open={open}
            onOpenChange={(next) => {
                if (!next && submitting) return; // don't close mid-submit
                // Closing never clears the draft — only a success does.
                onOpenChange(next);
            }}
        >
            {/* Right drawer on desktop (~640px); full-screen sheet on mobile.
                `cn` (tailwind-merge) lets these override the base
                `w-3/4 … sm:max-w-sm` + `gap-4` from SheetContent. */}
            <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-[640px]">
                <SheetHeader className="shrink-0 border-b border-border px-6 pb-4 pr-12 pt-5 text-left">
                    <SheetTitle>{meta ? meta.title : 'Contribute'}</SheetTitle>
                    <SheetDescription>{meta ? meta.description : null}</SheetDescription>
                </SheetHeader>

                {children}
            </SheetContent>
        </Sheet>
    );
}
