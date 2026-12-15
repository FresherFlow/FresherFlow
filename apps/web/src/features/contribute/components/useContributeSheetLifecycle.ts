import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';

import { readDraft } from './contributeDraft';
import type { ContributeType } from './ContributeSheet';
import type { SubmitOutcome } from './ContributeSheetOutcome';
import { isBlankDraft } from './contributeSheetUtils';
import type { useContributeSheetForm } from './useContributeSheetForm';

// Per-open reset + draft-offer effects extracted verbatim from
// ContributeSheet. The reset touches state owned by three places (form
// hook, submit hook, and the sheet-local rounds/wasOpenRef), so neither
// existing hook is the natural home — this lifecycle hook takes the
// sheet's open props plus Pick-bundles of the form/submit hook returns and
// the rounds setter, and owns wasOpenRef itself (only the reset read it).
// Effect bodies and deps arrays are byte-identical to the inline versions,
// and the hook must be called where the effects were (after the form,
// draft, and submit hooks, before the error-scroll effect) so effect
// order is unchanged: reset runs before draft-offer in the same commit.
// The form bundle is a fresh object each render at the call site; neither
// effect depends on it (deps are the primitives/setters destructured here).

export interface UseContributeSheetLifecycleArgs {
    open: boolean;
    initialType: ContributeType | null;
    prefillSourceUrl: string | null;
    form: Pick<
        ReturnType<typeof useContributeSheetForm>,
        'type' | 'setType' | 'setValues' | 'setFieldErrors' | 'setDraftBanner' | 'setAddedNew' | 'dirtyRef'
    >;
    submit: {
        outcome: SubmitOutcome;
        setOutcome: Dispatch<SetStateAction<SubmitOutcome>>;
        setError: Dispatch<SetStateAction<string | null>>;
    };
    setRounds: Dispatch<SetStateAction<Array<{ name: string; questions: string }>>>;
}

export function useContributeSheetLifecycle({
    open,
    initialType,
    prefillSourceUrl,
    form,
    submit,
    setRounds,
}: UseContributeSheetLifecycleArgs) {
    const { type, setType, setValues, setFieldErrors, setDraftBanner, setAddedNew, dirtyRef } = form;
    const { outcome, setOutcome, setError } = submit;

    const wasOpenRef = useRef(false);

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
}
