'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { cn } from "@/ui/cn";
import {
    DEFAULT_NAV_ITEMS,
    DRIVES_NAV_ITEMS,
    JOBS_NAV_ITEMS,
    isSpaceItemActive,
    type NavItem,
} from './navConfig';
import { isDetailRoute } from './mobileDetailRoutes';

// Fixed destination set, identical signed-in and signed-out. Icons are
// reused from the nav registry, never invented here: DEFAULT_NAV_ITEMS
// carries dashboard/jobs/govt, but has no '/', '/jobs/internships' or
// '/drives/walk-in' entry, so the lookup pool extends to the Jobs and
// Drives arrays from the same registry and matches by id first.
const TAB_DEFS = [
    { id: 'dashboard', href: '/', label: 'Home' },
    { id: 'jobs', href: '/jobs', label: 'Jobs' },
    { id: 'internships', href: '/jobs/internships', label: 'Internships' },
    { id: 'walkins', href: '/drives/walk-in', label: 'Walk-ins' },
    { id: 'govt', href: '/govt', label: 'Govt' },
] as const;

const NAV_ICON_POOL: NavItem[] = [
    ...DEFAULT_NAV_ITEMS,
    ...JOBS_NAV_ITEMS,
    ...DRIVES_NAV_ITEMS,
];

const MOBILE_TABS = TAB_DEFS.flatMap((tab) => {
    const icon =
        NAV_ICON_POOL.find((item) => item.id === tab.id)?.icon ??
        NAV_ICON_POOL.find((item) => item.href === tab.href)?.icon;
    return icon ? [{ ...tab, icon }] : [];
});

export function MobileBottomTabs() {
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const [isVisible, setIsVisible] = useState(true);
    const lastYRef = useRef(0);

    // X-style: hide scrolling down past 120px, return scrolling up or near
    // the top (<80px). The ref anchors the last decision point so sub-8px
    // jitter neither flickers the bar nor resets the delta.
    useEffect(() => {
        lastYRef.current = window.scrollY;

        const handleScroll = () => {
            const currentY = window.scrollY;

            if (currentY < 80) {
                setIsVisible(true);
                lastYRef.current = currentY;
            } else if (currentY > 120 && currentY > lastYRef.current + 8) {
                setIsVisible(false);
                lastYRef.current = currentY;
            } else if (currentY < lastYRef.current - 8) {
                setIsVisible(true);
                lastYRef.current = currentY;
            }
        };

        window.addEventListener('scroll', handleScroll, { passive: true });
        return () => window.removeEventListener('scroll', handleScroll);
    }, []);

    const currentPathname = pathname || '/';
    const isAuthRoute =
        currentPathname === '/login' ||
        currentPathname === '/register' ||
        currentPathname === '/choose-username';
    // No mount/auth gate: pathname is server-known, so the first client
    // render matches the server. Detail pages hide the bar (no tab is
    // active there and it collides with sticky action bars); admin owns
    // its own bottom nav.
    if (
        isAuthRoute ||
        currentPathname.startsWith('/admin') ||
        isDetailRoute(currentPathname)
    ) {
        return null;
    }

    // Registry matcher first (it keeps /jobs unfiltered-only, so Internships
    // wins on its path); fall back to the longest href prefix so listing
    // children like /jobs/browse still light their section tab.
    const activeHref =
        MOBILE_TABS.find((tab) =>
            isSpaceItemActive(tab, currentPathname, searchParams),
        )?.href ??
        [...MOBILE_TABS]
            .sort((a, b) => b.href.length - a.href.length)
            .find(
                (tab) =>
                    currentPathname === tab.href ||
                    (tab.href !== '/' &&
                        currentPathname.startsWith(tab.href + '/')),
            )?.href;

    return (
        <nav
            aria-label="Primary mobile navigation"
            style={{
                height: 'calc(4rem + env(safe-area-inset-bottom))',
                paddingBottom: 'env(safe-area-inset-bottom)',
            }}
            className={cn(
                'fixed inset-x-0 bottom-0 z-50 lg:hidden',
                'bg-background border-t border-border',
                'transition-transform duration-200 ease-out motion-reduce:transition-none',
                'select-none',
                isVisible ? 'translate-y-0' : 'translate-y-full pointer-events-none',
            )}
        >
            <div className="flex h-full items-center px-0">
                {MOBILE_TABS.map((tab) => {
                    const isActive = tab.href === activeHref;
                    const Icon = tab.icon;

                    return (
                        <Link
                            prefetch={false}
                            key={tab.href}
                            href={tab.href}
                            onClick={(event) => {
                                if (isActive) event.preventDefault();
                            }}
                            aria-current={isActive ? 'page' : undefined}
                            aria-label={tab.label}
                            className={cn(
                                'flex h-full flex-1 flex-col items-center justify-center gap-1 ff-press transition-colors duration-150 ease-out',
                                isActive
                                    ? 'text-primary font-semibold'
                                    : 'text-muted-foreground',
                            )}
                        >
                            <Icon
                                className="h-6 w-6"
                                strokeWidth={isActive ? 2 : 1.5}
                            />
                            <span className="text-xs">{tab.label}</span>
                        </Link>
                    );
                })}
            </div>
        </nav>
    );
}
