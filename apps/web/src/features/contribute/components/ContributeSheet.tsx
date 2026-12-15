'use client';
/* eslint-disable shadcn/no-arbitrary-values, shadcn/no-unknown-classes, shadcn/no-restyle, shadcn/require-static-classes, shadcn/no-raw-colors */

import { useEffect, useRef, useState } from 'react';
import type { MySubmissionItem } from '@fresherflow/types';
import { useAuth } from '@/lib/auth/AuthContext';
import { TYPE_META } from './contributeSheetConstants';
import { useDraft } from './contributeDraft';
import { useContributeSheetForm } from './useContributeSheetForm';
import { useContributeSheetSubmit } from './useContributeSheetSubmit';
import { useContributeSheetLifecycle } from './useContributeSheetLifecycle';
import { ContributeSheetOutcome } from './ContributeSheetOutcome';
import { ContributeSheetDraftBanner } from './ContributeSheetDraftBanner';
import { InterviewFields, JobFields } from './ContributeSheetFields';
import { ContributeSheetGuestDetails, ContributeSheetGuestNotice } from './ContributeSheetGuest';
import { ContributeSheetTypePicker } from './ContributeSheetTypePicker';
import { ContributeSheetSubmitFooter } from './ContributeSheetSubmitFooter';
import { ContributeSheetFormError } from './ContributeSheetFormError';
import { ContributeSheetShell } from './ContributeSheetShell';

export type ContributeType = 'JOB' | 'WALKIN' | 'INTERVIEW_EXPERIENCE';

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
    const errorRef = useRef<HTMLDivElement>(null);

    const prefill = (prefillSourceUrl ?? '').trim();

    useContributeSheetLifecycle({
        open,
        initialType,
        prefillSourceUrl,
        form: { type, setType, setValues, setFieldErrors, setDraftBanner, setAddedNew, dirtyRef },
        submit: { outcome, setOutcome, setError },
        setRounds,
    });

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
        <ContributeSheetShell open={open} onOpenChange={onOpenChange} submitting={submitting} meta={meta}>
            {outcome ? (
                <ContributeSheetOutcome outcome={outcome} onDone={() => onOpenChange(false)} />
            ) : !type ? (
                /* Defensive only: the hub always opens with a type, so this
                   path is not styled as a primary flow. */
                <ContributeSheetTypePicker onTypeChange={setType} />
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

                        <ContributeSheetFormError error={error} errorRef={errorRef} />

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
                    <ContributeSheetSubmitFooter submitting={submitting} type={type} />
                </form>
            )}
        </ContributeSheetShell>
    );
}

export type { MySubmissionItem };
