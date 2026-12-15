'use client';

import { NavigationWrapper } from '@/features/navigation/NavigationWrapper';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

/**
 * Normal site pages that get the site footer. App-level feed surfaces
 * (jobs, companies, govt, discussions, …) are excluded — the footer must
 * NOT appear under infinite feeds / app screens. The home page renders its
 * own closing stack already, so it is excluded here to avoid a duplicate.
 */
const FOOTER_PATHS = ['/', '/about', '/blog', '/careers', '/contact', '/privacy', '/terms', '/faq'];

/**
 * /u/<handle> is a self-contained personal page — the design's own nav and footer
 * live in the profile component. The site shell's header/mobile nav would sit on
 * top of it as a second, unrelated navbar, so profile routes skip the shell.
 * Every other public route keeps the normal navigation wrapper and footer gate.
 *
 * The footer arrives as a server-rendered prop from the layout so this client
 * gate does not pull SiteFooter into the client bundle.
 */
export function PublicShell({ children, footer }: { children: ReactNode; footer: ReactNode }) {
    const pathname = usePathname() || '/';
    const normalized = pathname.replace(/\/+$/, '') || '/';

    if (normalized.startsWith('/u/')) return <>{children}</>;

    return (
        <NavigationWrapper>
            {children}
            {FOOTER_PATHS.includes(normalized) ? footer : null}
        </NavigationWrapper>
    );
}