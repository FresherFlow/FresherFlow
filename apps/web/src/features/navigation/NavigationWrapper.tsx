'use client';

import React from 'react';
import { Navbar, MobileNav } from '@/features/navigation/Navigation';
import { cn } from "@/ui/cn";

import { FeedHeaderProvider } from '@/lib/providers/FeedHeaderProvider';
import { ensureSidebarRepeatGuard } from '@/features/navigation/sidebarState';

// Module scope (not an effect): effects in the shadcn provider mount
// before ours, so only import-time registration gets ahead of its
// keydown listener to swallow auto-repeat. No-op on the server.
ensureSidebarRepeatGuard();

/**
 * Authenticated app shell.
 *
 * No `SidebarProvider` / `AppLayoutProvider` is mounted here: statically
 * importing `@/ui/sidebar` put Sheet/Tooltip/Radix Slot in every public/user
 * page chunk although no static-tree component consumes `useSidebar()`.
 * The providers live in the dynamic nav trees (`AppSidebar`), over the
 * same `sidebarState` store.
 */
function AppShell({ children }: { children: React.ReactNode }) {
    // One fixed 60px top bar on desktop for every route; the mobile header is
    // 3.5rem. No rail gap and no in-flow second header.
    return (
        <>
            <Navbar />
            <main
                id="main-content"
                suppressHydrationWarning
                className={cn(
                    "relative w-full overflow-x-hidden flex-1 flex flex-col",
                    "pt-14 lg:pt-15",
                    // Reserve the fixed mobile bottom bar's height (+ safe
                    // area) so content is never under it; scrolling it away
                    // must not leave a blank strip above its old position.
                    "pb-[calc(4rem_+_env(safe-area-inset-bottom))] lg:pb-0",
                )}
            >
                <FeedHeaderProvider>
                    <div className="flex-1 flex flex-col">{children}</div>
                </FeedHeaderProvider>
            </main>
            <MobileNav />
        </>
    );
}

export function NavigationWrapper({ children }: { children: React.ReactNode }) {
    return <AppShell>{children}</AppShell>;
}
