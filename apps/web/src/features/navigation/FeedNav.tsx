'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useContext, useEffect, useRef, useState } from 'react';
import { AuthContext } from '@/lib/auth/AuthContext';
import { cn } from '@/ui/cn';
import { ThemeSwitcher } from '@/ui/ThemeSwitcher';
import { LogoImage } from '@/features/shell/LogoImage';
import { LoginButton } from './LoginButton';
import dynamic from 'next/dynamic';

// The bell only renders for a mount-gated logged-in user; keep its chunk
// (dropdown + unread-counts hook) off anonymous feed pages.
const NotificationsDropdown = dynamic(
    () => import('@/features/notifications/components/NotificationsDropdown').then((m) => m.NotificationsDropdown),
    { ssr: false },
);
import { Hint } from '@/ui/Tooltip';

/**
 * Desktop header for pages that used to own a sidebar (jobs, drives, govt,
 * account, resources…). It is deliberately a different nav from `DesktopNav`,
 * which stays on landing and other non-sidebar pages.
 *
 * Hover card pattern follows Dice: a thin underline on the trigger and a small
 * white card directly beneath it, opened on hover and keyboard focus.
 */
const NAV = [
    {
        label: 'Jobs',
        href: '/jobs',
        items: [
            { label: 'All Jobs', href: '/jobs' },
            { label: 'Saved Jobs', href: '/jobs?tab=saved' },
            { label: 'Tracker', href: '/jobs?tab=applied' },
        ],
    },
    {
        label: 'Internships',
        href: '/jobs/internships',
        items: [
            { label: 'Internships', href: '/jobs/internships' },
            { label: 'Full-Time', href: '/jobs/full-time' },
            { label: 'Part-Time', href: '/jobs/part-time' },
        ],
    },
    {
        label: 'Walk-ins',
        href: '/drives/walk-in',
        items: [
            { label: 'Walk-in Drives', href: '/drives/walk-in' },
            { label: 'Off-Campus', href: '/drives/off-campus' },
            { label: 'All Drives', href: '/drives' },
        ],
    },
    { label: 'Remote', href: '/jobs/remote', items: [{ label: 'Remote Jobs', href: '/jobs/remote' }] },
    {
        label: 'Govt Jobs',
        href: '/govt',
        items: [
            { label: 'All Government Jobs', href: '/govt' },
            { label: 'UPSC', href: '/govt?category=UPSC' },
            { label: 'SSC', href: '/govt?category=SSC' },
            { label: 'Banking', href: '/govt?category=Banking' },
        ],
    },
    {
        label: 'Resources',
        href: '/resources',
        items: [
            { label: 'Resources', href: '/resources' },
            { label: 'Companies', href: '/companies' },
            { label: 'Browse Boards', href: '/jobs/browse' },
        ],
    },
] as const;

export function FeedNav() {
    const pathname = usePathname() || '';
    const context = useContext(AuthContext);
    const [mounted, setMounted] = useState(false);
    const [openNav, setOpenNav] = useState<number | null>(null);
    const [accountOpen, setAccountOpen] = useState(false);
    const headerRef = useRef<HTMLElement>(null);
    useEffect(() => setMounted(true), []);
    useEffect(() => {
        const closeOnOutside = (event: MouseEvent) => {
            if (headerRef.current && !headerRef.current.contains(event.target as Node)) {
                setAccountOpen(false);
                setOpenNav(null);
            }
        };
        document.addEventListener('mousedown', closeOnOutside);
        return () => document.removeEventListener('mousedown', closeOnOutside);
    }, []);
    const resolvedUser = mounted ? context?.user : null;

    return (
        <header ref={headerRef} className="hidden lg:flex fixed top-0 left-0 right-0 z-50 h-15 items-center bg-background">
            <nav className="mx-auto flex h-15 w-full max-w-7xl items-center justify-between gap-4 px-6">
                <div className="flex items-center gap-4 min-w-0 shrink-0">
                    <Link prefetch={false} href="/" className="flex items-center gap-2.5 shrink-0 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                        <LogoImage width={28} height={28} className="w-7 h-7 object-contain" priority />
                        <span className="text-lg font-semibold tracking-wide text-foreground leading-none">FresherFlow</span>
                    </Link>

                    <div className="flex items-center border-l border-border pl-4 text-xs text-muted-foreground min-w-0">
                        <div id="top-header-portal-target" className="empty:hidden flex items-center gap-3 min-w-0" />
                    </div>
                </div>

                <div className="flex items-center gap-1 min-w-0">
                    {NAV.map((item, index) => {
                        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                        const open = openNav === index;
                        return (
                            <div
                                key={item.href}
                                className="relative"
                                onMouseEnter={() => setOpenNav(index)}
                                onMouseLeave={() => setOpenNav(null)}
                            >
                                <Link prefetch={false}
                                    href={item.href}
                                    aria-current={active ? 'page' : undefined}
                                    onFocus={() => setOpenNav(index)}
                                    onClick={() => setOpenNav(null)}
                                    className={cn(
                                        'relative inline-flex items-center px-2.5 py-1.5 text-sm font-medium whitespace-nowrap transition-colors duration-150',
                                        'after:absolute after:bottom-0 after:left-2.5 after:right-2.5 after:h-0.5 after:rounded-full after:bg-primary after:transition-transform after:duration-150 after:origin-left',
                                        active || open
                                            ? 'text-foreground after:scale-x-100'
                                            : 'text-muted-foreground hover:text-foreground after:scale-x-0',
                                    )}
                                >
                                    {item.label}
                                </Link>
                                {open && (
                                    <div className="absolute left-0 top-full z-50 w-max min-w-44 max-w-80 rounded-lg border border-border bg-card p-2 shadow-lg">
                                        {item.items.map((sub) => (
                                            <Link prefetch={false}
                                                key={sub.href}
                                                href={sub.href}
                                                onClick={() => setOpenNav(null)}
                                                className="block rounded-md px-3 py-2 text-sm text-foreground transition-colors hover:bg-muted"
                                            >
                                                {sub.label}
                                            </Link>
                                        ))}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    <Hint label="Contribute an opportunity" side="bottom">
                        <Link prefetch={false}
                            href="/contribute"
                            aria-label="Contribute an opportunity"
                            className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-muted"
                        >
                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 16V4m0 0-4 4m4-4 4 4M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
                            </svg>
                        </Link>
                    </Hint>
                    <ThemeSwitcher />
                    {resolvedUser && <NotificationsDropdown />}
                    {resolvedUser ? (
                        <div className="relative">
                            <button
                                type="button"
                                aria-label="Your account"
                                aria-expanded={accountOpen}
                                onClick={() => setAccountOpen((v) => !v)}
                                className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-muted text-xs font-bold text-foreground"
                            >
                                {(resolvedUser as { name?: string; email?: string })?.name?.[0]
                                    ?? (resolvedUser as { email?: string })?.email?.[0]
                                    ?? 'A'}
                            </button>
                            {accountOpen && (
                                <div className="absolute right-0 top-full z-50 mt-2 w-64 rounded-lg border border-border bg-card p-2 shadow-lg">
                                    <div className="border-b border-border px-3 py-2">
                                        <p className="truncate text-sm font-semibold text-foreground">
                                            {(resolvedUser as { name?: string })?.name || 'Your account'}
                                        </p>
                                        <p className="truncate text-xs text-muted-foreground">
                                            {(resolvedUser as { email?: string })?.email || ''}
                                        </p>
                                    </div>
                                    <Link prefetch={false} href="/account" onClick={() => setAccountOpen(false)} className="block rounded-md px-3 py-2 text-sm font-medium text-foreground hover:bg-muted">Account</Link>
                                    <Link prefetch={false} href="/profile" onClick={() => setAccountOpen(false)} className="block rounded-md px-3 py-2 text-sm text-foreground hover:bg-muted">Profile</Link>
                                    <Link prefetch={false} href="/account?tab=settings" onClick={() => setAccountOpen(false)} className="block rounded-md px-3 py-2 text-sm text-foreground hover:bg-muted">Settings</Link>
                                                                        <Link prefetch={false} href="/faq" onClick={() => setAccountOpen(false)} className="block rounded-md px-3 py-2 text-sm text-foreground hover:bg-muted">Help &amp; support</Link>
                                    <button
                                        type="button"
                                        onClick={() => { setAccountOpen(false); void context?.logout(); }}
                                        className="mt-1 block w-full rounded-md border-t border-border px-3 py-2 text-left text-sm text-foreground hover:bg-muted"
                                    >
                                        Sign out
                                    </button>
                                </div>
                            )}
                        </div>
                    ) : (
                        <LoginButton />
                    )}
                </div>
            </nav>
        </header>
    );
}
