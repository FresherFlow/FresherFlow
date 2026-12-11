import { useCallback, useEffect, useRef, useState } from 'react';
import { isBlankDraft, stripBlankDraft } from './contributeSheetUtils';
import type { ContributeType } from './ContributeSheet';

// ─── Draft persistence ───────────────────────────────────────────────────────
// Product-specific (key + per-type shape), so it lives beside the sheet rather
// than in lib/storage; the ContributeType import is type-only (erased at runtime).

export const DRAFT_KEY = 'fresherflow:contribute-draft:v1';

export function readDraft(type: ContributeType): Record<string, string> | null {
    if (typeof window === 'undefined') return null;
    try {
        const all = JSON.parse(window.localStorage.getItem(DRAFT_KEY) ?? '{}');
        return (all[type] as Record<string, string> | undefined) ?? null;
    } catch {
        return null;
    }
}

export function writeDraft(type: ContributeType, data: Record<string, string> | null) {
    if (typeof window === 'undefined') return;
    try {
        const all = JSON.parse(window.localStorage.getItem(DRAFT_KEY) ?? '{}');
        if (data && !isBlankDraft(data)) {
            all[type] = stripBlankDraft(data);
        } else {
            delete all[type];
        }
        window.localStorage.setItem(DRAFT_KEY, JSON.stringify(all));
    } catch {
        // storage unavailable - drafts silently degrade to no-op
    }
}

export type HasDraft = { hasDraft: boolean; clearDraft: () => void; restoreDraft: () => Record<string, string> | null };

export function useDraft(type: ContributeType | null): HasDraft {
    const hasDraftRef = useRef(false);
    const [hasDraft, setHasDraft] = useState(false);

    useEffect(() => {
        if (!type) {
            setHasDraft(false);
            return;
        }
        const draft = readDraft(type);
        hasDraftRef.current = Boolean(draft) && !isBlankDraft(draft);
        setHasDraft(hasDraftRef.current);
    }, [type]);

    const clearDraft = useCallback(() => {
        if (type) writeDraft(type, null);
        setHasDraft(false);
    }, [type]);

    const restoreDraft = useCallback(() => (type ? readDraft(type) : null), [type]);

    return { hasDraft: hasDraft && hasDraftRef.current, clearDraft, restoreDraft };
}
