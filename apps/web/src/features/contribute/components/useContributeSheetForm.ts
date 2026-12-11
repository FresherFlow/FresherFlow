import { useCallback, useRef, useState } from 'react';
import { writeDraft } from './contributeDraft';
import type { ContributeType } from './ContributeSheet';

// Form-state cluster extracted verbatim from ContributeSheet: the type
// picker state, field values, field errors, the SuggestInput "new term"
// flags, the draft banner, and the dirty guard the draft-offer effect
// reads. `useDraft` stays in the component (least change): the sheet
// still owns hasDraft/clearDraft/restoreDraft, the per-open reset effect
// (it also resets outcome/error/rounds and wasOpenRef), and the draft-offer
// effect (it also reads outcome); submit orchestration lives in
// useContributeSheetSubmit. Refs/state returned
// keep their original names so those call sites are unchanged.

export function useContributeSheetForm(initialType: ContributeType | null) {
    const [type, setType] = useState<ContributeType | null>(initialType);
    const [values, setValues] = useState<Record<string, string>>({});
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
    const [draftBanner, setDraftBanner] = useState<'none' | 'offer' | 'restored'>('none');
    // Display-only: which SuggestInput terms are outside the CDN vocabulary
    // ("new — a moderator will map it" dotted chips). Never submitted,
    // never drafted — recomputed from user picks each open.
    const [addedNew, setAddedNew] = useState<Record<string, string[]>>({});

    // Not state: it must not re-render or re-fire effects.
    const dirtyRef = useRef(false);

    const setValue = useCallback((key: string, value: string) => {
        dirtyRef.current = true;
        setFieldErrors((prev) => {
            if (!prev[key]) return prev;
            const next = { ...prev };
            delete next[key];
            return next;
        });
        setValues((prev) => {
            const next = { ...prev, [key]: value };
            if (type) writeDraft(type, next);
            return next;
        });
    }, [type]);

    // SuggestInput boundary: values stay comma strings (drafts + payload);
    // the CDN-vocabulary "new" flags ride alongside as display-only state.
    const setCsv = useCallback((key: string, next: string[], an: string[]) => {
        setValue(key, next.join(', '));
        setAddedNew((prev) => ({ ...prev, [key]: an }));
    }, [setValue]);

    return {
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
    };
}
