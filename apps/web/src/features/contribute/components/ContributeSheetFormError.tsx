'use client';
/* eslint-disable shadcn/no-arbitrary-values, shadcn/no-unknown-classes, shadcn/no-restyle, shadcn/require-static-classes, shadcn/no-raw-colors */

import type { RefObject } from 'react';

export interface ContributeSheetFormErrorProps {
    error: string | null;
    errorRef: RefObject<HTMLDivElement | null>;
}

export function ContributeSheetFormError({ error, errorRef }: ContributeSheetFormErrorProps) {
    if (!error) return null;
    return (
        <div
            ref={errorRef}
            id="cs-form-error"
            role="alert"
            aria-live="assertive"
            className="rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2.5"
        >
            <p className="text-[13px] font-medium text-destructive">{error}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
                Fix the highlighted field below and try again.
            </p>
        </div>
    );
}
