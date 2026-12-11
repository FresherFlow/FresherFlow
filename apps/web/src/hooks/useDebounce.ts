'use client';

import { useState, useEffect, useRef, useCallback } from 'react';

export function useDebounce<T>(value: T, delay: number): T {
    const [debouncedValue, setDebouncedValue] = useState<T>(value);

    useEffect(() => {
        const handler = setTimeout(() => {
            setDebouncedValue(value);
        }, delay);

        return () => {
            clearTimeout(handler);
        };
    }, [value, delay]);

    return debouncedValue;
}

/**
 * Trailing-edge debounced callback: each call clears the pending timer and
 * reschedules `callback` with the latest arguments after `delay`.
 *
 * This is the callback counterpart to the value-style `useDebounce` above.
 * The two are deliberately separate exports rather than overloads of one
 * function: a value hook returns `T` and fires from an effect when the value
 * changes, while this returns a stable function and only fires when invoked —
 * different timing, different identity semantics. Existing value callers are
 * unaffected. A pending timer is not cleared on unmount, matching the
 * callback hook this was extracted from (LoginForm's username check).
 */
export function useDebouncedCallback<T extends (...args: never[]) => unknown>(callback: T, delay: number) {
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    return useCallback((...args: Parameters<T>) => {
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => callback(...args), delay);
    }, [callback, delay]);
}

