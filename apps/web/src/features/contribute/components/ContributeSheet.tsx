'use client';
/* eslint-disable shadcn/no-arbitrary-values, shadcn/no-unknown-classes, shadcn/no-restyle, shadcn/require-static-classes, shadcn/no-raw-colors */

import { useEffect, useRef, useState } from 'react';
import type { MySubmissionItem } from '@fresherflow/types';
import { useAuth } from '@/lib/auth/AuthContext';
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from '@/ui/Sheet';
import { Button } from '@/ui/Button';
import { isBlankDraft } from './contributeSheetUtils';
import { readDraft, useDraft } from './contributeDraft';
import { useContributeSheetForm } from './useContributeSheetForm';
import { useContributeSheetSubmit } from './useContributeSheetSubmit';
import { ContributeSheetOutcome } from './ContributeSheetOutcome';
import { ContributeSheetDraftBanner } from './ContributeSheetDraftBanner';
import { InterviewFields, JobFields } from './ContributeSheetFields';
import { ContributeSheetGuestDetails, ContributeSheetGuestNotice } from './ContributeSheetGuest';

export type ContributeType = 'JOB' | 'WALKIN' | 'INTERVIEW_EXPERIENCE';

const TYPE_META: Record<ContributeType, { title: string; description: string }> = {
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

// ─── The sheet ───────────────────────────────────────────────────────────────

export interface ContributeSheetProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    initialType?: ContributeType | null;
    onSubmitted?: () => void;
    /** Resubmit flow (`?source=`): seeds `sourceUrl` once on open, then ignored. */
    prefillSourceUrl?: string | null;
}

export function ContributeSheet({ open, onOpenChange, initialType = 'JOB', onSubmitted, prefillSourceUrl = null }: ContributeSheetProps) {
    const { user } = useAuth();
    const {
        type,
        setType,
        values,
        setValues,
        fieldErrors,
        setFieldErrors,
        draftBanner,
        setDraftBanner,
        addedNew,
        setAddedNew,
        dirtyRef,
        setValue,
        setCsv,
    } = useContributeSheetForm(initialType);
    const [rounds, setRounds] = useState<Array<{ name: string; questions: string }>>([
        { name: 'Online Assessment', questions: '' },
    ]);
    const { hasDraft, clearDraft, restoreDraft } = useDraft(open ? type : null);

    const { submitting, error, setError, outcome, setOutcome, handleSubmit } =
        useContributeSheetSubmit({ type, values, rounds, setFieldErrors, clearDraft, onSubmitted });

    // Guards + transient refs (not state: they must not re-render or re-fire effects).
    const wasOpenRef = useRef(false);
    const errorRef = useRef<HTMLDivElement>(null);

    const prefill = (prefillSourceUrl ?? '').trim();

    // Reset per open transition only — never on unrelated prop churn (e.g. the
    // hub clearing `?source=` while the sheet is open), so user input survives.
    useEffect(() => {
        if (open && !wasOpenRef.current) {
            setType(initialType ?? 'JOB');
            setOutcome(null);
            setError(null);
            setFieldErrors({});
            setValues(prefill ? { sourceUrl: prefill } : {});
            setRounds([{ name: 'Online Assessment', questions: '' }]);
            setDraftBanner('none');
            setAddedNew({});
            dirtyRef.current = false;
        }
        wasOpenRef.current = open;
    }, [open, initialType, prefillSourceUrl]);

    // Offer draft restore when a saved draft exists and the user hasn't typed
    // yet. Prefilling `sourceUrl` does not count as typing, so the resubmit
    // flow can still offer the old draft alongside the prefilled link.
    useEffect(() => {
        if (!open || !type || outcome || dirtyRef.current) return;
        const draft = readDraft(type);
        if (draft && !isBlankDraft(draft)) {
            setDraftBanner('offer');
        }
    }, [open, type, outcome]);

    // Bring a validation summary into view — it sits at the top of the scroll
    // body while the submit button lives in the fixed footer.
    useEffect(() => {
        if (error) errorRef.current?.scrollIntoView({ block: 'nearest' });
    }, [error]);

    const restore = () => {
        const draft = restoreDraft();
        if (draft) {
            // A resubmit prefill always wins over a stale drafted link.
            setValues(prefill ? { ...draft, sourceUrl: prefill } : draft);
            setDraftBanner('restored');
        }
    };

    const discard = () => {
        // Explicit destructive action: confirm when the form holds user input
        // so a stray tap never wipes a populated draft. Closing the sheet
        // never clears — only success or this confirmed discard does.
        if (Object.keys(values).some((k) => (values[k] ?? '').trim() !== '')) {
            if (typeof window !== 'undefined' && !window.confirm('Discard this draft? This cannot be undone.')) {
                return;
            }
        }
        clearDraft();
        setValues(prefill ? { sourceUrl: prefill } : {});
        setDraftBanner('none');
    };

    const meta = type ? TYPE_META[type] : null;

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

                {outcome ? (
                    <ContributeSheetOutcome outcome={outcome} onDone={() => onOpenChange(false)} />
                ) : !type ? (
                    /* Defensive only: the hub always opens with a type, so this
                       path is not styled as a primary flow. */
                    <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-6 py-5">
                        {(Object.keys(TYPE_META) as ContributeType[]).map((t) => (
                            <button
                                key={t}
                                type="button"
                                onClick={() => setType(t)}
                                className="w-full rounded-xl border border-border bg-card p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                            >
                                <p className="text-sm font-semibold text-foreground">{TYPE_META[t].title}</p>
                                <p className="text-xs text-muted-foreground">{TYPE_META[t].description}</p>
                            </button>
                        ))}
                    </div>
                ) : (
                    <form
                        onSubmit={handleSubmit}
                        aria-describedby={error ? 'cs-form-error' : undefined}
                        className="flex min-h-0 flex-1 flex-col"
                    >
                        {/* The ONLY scroll container. Header above and footer
                            below stay fixed; nothing else sticks. */}
                        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
                            <ContributeSheetGuestNotice isGuest={!user} />

                            {error ? (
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
                            ) : null}

                            <ContributeSheetDraftBanner
                                draftBanner={draftBanner}
                                hasDraft={hasDraft}
                                onRestore={restore}
                                onDiscard={discard}
                            />

                            {type === 'INTERVIEW_EXPERIENCE' ? (
                                <InterviewFields
                                    values={values}
                                    setValue={setValue}
                                    rounds={rounds}
                                    setRounds={setRounds}
                                    fieldErrors={fieldErrors}
                                />
                            ) : (
                                <JobFields
                                    type={type}
                                    values={values}
                                    setValue={setValue}
                                    fieldErrors={fieldErrors}
                                    setCsv={setCsv}
                                    addedNew={addedNew}
                                />
                            )}

                            <ContributeSheetGuestDetails isGuest={!user} values={values} setValue={setValue} />
                        </div>

                        {/* Fixed footer: submit lives here, never inside the
                            scroll body. Safe-area padding for mobile keyboards
                            and home-indicator overlap. */}
                        <div className="shrink-0 border-t border-border bg-background px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4">
                            <Button type="submit" disabled={submitting} className="w-full">
                                {submitting
                                    ? 'Sharing…'
                                    : type === 'INTERVIEW_EXPERIENCE'
                                      ? 'Submit experience'
                                      : 'Share for review'}
                            </Button>
                        </div>
                    </form>
                )}
            </SheetContent>
        </Sheet>
    );
}

export type { MySubmissionItem };
