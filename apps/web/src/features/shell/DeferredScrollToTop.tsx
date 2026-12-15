'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';

// ScrollToTop renders nothing until the visitor scrolls 400px — a user
// cannot reach it before idle. Deferring its chunk + scroll listener off
// the hydration path costs nothing functionally.
const ScrollToTop = dynamic(
    () => import('@/ui/ScrollToTop').then((m) => m.ScrollToTop),
    { ssr: false },
);

export function DeferredScrollToTop() {
    const [ready, setReady] = React.useState(false);

    React.useEffect(() => {
        let handle: number | undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;
        if ('requestIdleCallback' in window) {
            handle = window.requestIdleCallback(() => setReady(true), { timeout: 2500 });
        } else {
            timer = setTimeout(() => setReady(true), 1200);
        }
        return () => {
            if (handle !== undefined) window.cancelIdleCallback?.(handle);
            if (timer !== undefined) clearTimeout(timer);
        };
    }, []);

    return ready ? <ScrollToTop /> : null;
}