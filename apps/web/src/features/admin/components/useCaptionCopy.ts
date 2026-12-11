import { useState } from 'react';

import toast from 'react-hot-toast';

/**
 * Clipboard-copy state/logic extracted verbatim from CaptionsTool.
 * Owns the per-key copied flags and the copy wrapper: a successful
 * write marks the key true, toasts, and resets that key to false
 * after 2000ms; a rejected write only toasts the failure. The
 * generic useCopyToClipboard hook does not fit here — it tracks a
 * single boolean (no per-key state) and emits no toasts.
 */
export function useCaptionCopy() {
    const [copiedStates, setCopiedStates] = useState<Record<string, boolean>>({});

    // Clipboard copy wrapper
    const copyToClipboard = async (text: string, key: string) => {
        try {
            await navigator.clipboard.writeText(text);
            setCopiedStates((prev) => ({ ...prev, [key]: true }));
            toast.success('Caption copied!');
            setTimeout(() => setCopiedStates((prev) => ({ ...prev, [key]: false })), 2000);
        } catch {
            toast.error('Failed to copy text.');
        }
    };

    return {
        copiedStates,
        copyToClipboard,
    };
}
