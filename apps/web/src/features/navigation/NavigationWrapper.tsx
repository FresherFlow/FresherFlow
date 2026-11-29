'use client';

import React from 'react';
import { Navbar, MobileNav } from '@/features/navigation/Navigation';
import { cn } from "@/ui/cn";

import { FeedHeaderProvider } from '@/lib/providers/FeedHeaderProvider';
import { SidebarProvider } from '@/ui/sidebar';
import { AppLayoutProvider } from '@/features/navigation/AppLayoutProvider';
import { ensureSidebarRepeatGuard, SIDEBAR_W_VAR, useSidebarOpenState } from '@/features/navigation/sidebarState';

// Module scope (not an effect): effects in the shadcn provider mount
// before ours, so only import-time registration gets ahead of its
// keydown listener to swallow auto-repeat. No-op on the server.
ensureSidebarRepeatGuard();

/**
 * Authenticated app shell.
 *
 * Wired like shadcn-admin's `AuthenticatedLayout`: the rail gap reserves
 * space, and on sidebar routes a content column holds the sticky `SiteHeader`
 * above `<main>` — so the header aligns in Sidebar / Inset / Floating with
 * zero offset math. No `--sidebar-w` overrides live here; the rail binding
 * reads the provider-level token exactly as before.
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
    // Controlled collapse state: the single source of truth for the rail width
    // and for the fixed header offset (`left: var(--sidebar-w)`), both fed from
    // SIDEBAR_W_VAR. The rail's own gap element reserves content space, so no
    // second content offset is added here — one token, one offset.
    const [sidebarOpen, handleSidebarOpenChange] = useSidebarOpenState();

    return (
        <AppLayoutProvider>
            <SidebarProvider
                open={sidebarOpen}
                onOpenChange={handleSidebarOpenChange}
                style={{ "--sidebar-width": SIDEBAR_W_VAR } as React.CSSProperties}
            >
                <AppShell>{children}</AppShell>
            </SidebarProvider>
        </AppLayoutProvider>
    );
}
