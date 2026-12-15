'use client';

import { Suspense } from 'react';
import { usePathname } from 'next/navigation';
import dynamic from 'next/dynamic';

// Only one desktop nav renders per route (FeedNav on sidebar pages,
// DesktopNav elsewhere). Dynamic imports keep the unused variant's chunk
// off the page instead of parsing both navs on every route.
const DesktopNav = dynamic(() => import('./DesktopNav').then((m) => m.DesktopNav));
const FeedNav = dynamic(() => import('./FeedNav').then((m) => m.FeedNav));
import { MobileTopNav } from './MobileTopNav';
import { MobileBottomTabs } from './MobileBottomTabs';
import { SIDEBAR_ROUTES, isSidebarPage } from './routeConfig';

// Re-exported so existing consumers (NavigationWrapper) keep working; the route
// list itself lives in ./routeConfig to avoid an import cycle with the headers.
export { SIDEBAR_ROUTES, isSidebarPage };

export const FEED_ROUTES = [
    '/jobs',
    '/jobs/internships',
    '/drives/walk-in',
    '/govt',
    '/jobs/remote',
    '/jobs/browse',
    '/off-campus',
    '/companies',
    '/skills',
    '/roles',
    '/locations',
    '/batch',
    '/resources',
];

export function isFeedPage(pathname: string): boolean {
    if (!pathname) return false;
    const normalized = pathname.toLowerCase();
    if (normalized === '/') return true;
    return FEED_ROUTES.some((route) => normalized.startsWith(route));
}

export function Navbar() {
    const pathname = usePathname();
    const normalizedPathname = pathname?.toLowerCase() || '';
    // Two distinct desktop navs: converted sidebar pages get FeedNav, every
    // other page keeps DesktopNav. Mobile nav is untouched.
    return isSidebarPage(normalizedPathname) ? <FeedNav /> : <DesktopNav />;
}

export function MobileNav() {
    const pathname = usePathname();
    const normalizedPathname = pathname?.toLowerCase() || '';
    
    if (isSidebarPage(normalizedPathname)) {
        return (
            <>
                {/* No Suspense around the header: it must be in the initial
                    HTML. Its only search-param-dependent text (?tab= label)
                    carries its own boundary inside MobileTopNav. */}
                <MobileTopNav />
                <Suspense fallback={null}>
                    <MobileBottomTabs />
                </Suspense>
            </>
        );
    }

    return (
        <>
            <MobileTopNav />
            <Suspense fallback={null}>
                <MobileBottomTabs />
            </Suspense>
        </>
    );
}







