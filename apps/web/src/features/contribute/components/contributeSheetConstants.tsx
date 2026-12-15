'use client';
/* eslint-disable shadcn/no-arbitrary-values, shadcn/no-unknown-classes, shadcn/no-restyle, shadcn/require-static-classes, shadcn/no-raw-colors */

import type { ContributeType } from './ContributeSheet';

export const inputClass =
    'min-h-11 w-full rounded-xl border border-border bg-card px-3 py-2 text-base sm:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30';

// ONE field-height rule: every text control is 44px (h-11). Inputs get it
// from the Input primitive (ui/Input.tsx h-11); textareas get it here via
// min-h-11; Radix triggers get it via selectTriggerClass below (their
// shadcn default is h-9 and Select.tsx is outside this file's ownership).
// Never add per-field heights — fix the system, not the instance.
export const selectTriggerClass = 'h-11 rounded-xl px-4 text-sm';

export const labelClass = 'text-[13px] font-medium text-foreground';

export const sectionHeadingClass = 'text-[13px] font-semibold text-foreground';

export const TYPE_META: Record<ContributeType, { title: string; description: string }> = {
    JOB: {
        title: 'Share a job or internship',
        description: 'Paste the official link. A moderator reviews it before it goes live.',
    },
    WALKIN: {
        title: 'Share a walk-in drive',
        description: 'Direct hiring drive with a date and venue. Reviewed before it goes live.',
    },
    INTERVIEW_EXPERIENCE: {
        title: 'Share an interview experience',
        description: 'Help your batch know what to expect: rounds, questions, result.',
    },
};

export function FieldError({ id, message }: { id: string; message?: string }) {
    if (!message) return null;
    return (
        <p id={id} className="text-xs font-medium text-destructive">
            {message}
        </p>
    );
}
