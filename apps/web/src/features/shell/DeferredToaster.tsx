'use client';

import dynamic from 'next/dynamic';

// react-hot-toast's Toaster is only needed after load (toasts fire from
// post-hydration interactions and the library queues them until mounted).
// Loading it client-only keeps its chunk and parse work off the initial
// page load on every route.
const SmartToaster = dynamic(
    () => import('./SmartToaster').then((m) => m.SmartToaster),
    { ssr: false },
);

export function DeferredToaster() {
    return <SmartToaster />;
}