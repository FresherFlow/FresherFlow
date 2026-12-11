/* Band colours are plain CSS variables (--ff-band-* in globals.css) with no
   Tailwind colour tokens, so they are referenced as var() utilities here —
   the same pattern the landing bands use. */
/* eslint-disable shadcn/no-arbitrary-values */
import Link from 'next/link';
import { ChevronDownIcon } from '@heroicons/react/24/outline';
import type React from 'react';
import { APP_LINKS } from '@/lib/config/links';
import {
    TelegramBrandIcon,
    WhatsAppBrandIcon,
    LinkedInBrandIcon,
    GitHubBrandIcon,
    XBrandIcon,
    DiscordBrandIcon,
    InstagramBrandIcon,
    FacebookBrandIcon,
} from '@/features/navigation/SocialSidebar';
import { LogoImage } from '@/features/shell/LogoImage';

/**
 * Site footer — the app-wide footer (not a landing-only component).
 *
 * Always-dark band (the `ff-band` instrument palette in globals.css):
 * identical in light and dark mode, so the footer reads as one deliberate
 * closing band under either theme instead of flipping with the page.
 * Text and lines use the band variables directly, the same pattern the
 * landing bands use.
 *
 * Anatomy: brand column (logo, what FresherFlow is, social icon row),
 * then the link groups spread across the remaining width, then a bottom
 * bar with copyright and the legal links. Structure only — every word and
 * link is ours.
 *
 * There is one way to submit an opportunity across the site (the Contribute
 * button in the header), so it is deliberately not repeated here.
 */

const GROUPS: Array<{ title: string; links: Array<{ label: string; href: string }> }> = [
    {
        title: 'Boards',
        links: [
            { label: 'Off-Campus Jobs', href: '/jobs' },
            { label: 'Internships', href: '/jobs/internships' },
            { label: 'Walk-in Drives', href: '/drives/walk-in' },
            { label: 'Government', href: '/govt' },
        ],
    },
    {
        title: 'Explore',
        links: [
            { label: 'Companies', href: '/companies' },
            { label: 'Resources', href: '/resources' },
        ],
    },
    {
        title: 'Company',
        links: [
            { label: 'About', href: '/about' },
            { label: 'FAQ', href: '/faq' },
            { label: 'Blog', href: '/blog' },
            { label: 'Contact', href: '/contact' },
        ],
    },
    {
        title: 'Legal',
        links: [
            { label: 'Privacy Policy', href: '/privacy' },
            { label: 'Terms of Service', href: '/terms' },
        ],
    },
];

const SOCIALS: Array<{ label: string; Icon: (p: { className?: string }) => React.ReactElement; href: string }> = [
    { label: 'GitHub', Icon: GitHubBrandIcon, href: 'https://github.com/FresherFlow/FresherFlow' },
    { label: 'X', Icon: XBrandIcon, href: APP_LINKS.x },
    { label: 'LinkedIn', Icon: LinkedInBrandIcon, href: APP_LINKS.linkedin },
    { label: 'Instagram', Icon: InstagramBrandIcon, href: APP_LINKS.instagram },
    { label: 'Telegram', Icon: TelegramBrandIcon, href: APP_LINKS.telegram },
    { label: 'WhatsApp', Icon: WhatsAppBrandIcon, href: APP_LINKS.whatsapp },
    { label: 'Discord', Icon: DiscordBrandIcon, href: APP_LINKS.discord },
    { label: 'Facebook', Icon: FacebookBrandIcon, href: APP_LINKS.facebook },
];

const linkClass =
    'text-sm text-[var(--ff-band-muted)] transition-colors duration-150 ease-out hover:text-[var(--ff-band-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ff-band-ink)] focus-visible:ring-offset-0 rounded-sm';

export function SiteFooter() {
    const year = new Date().getFullYear();

    return (
        <footer className="ff-band border-t border-[var(--ff-band-line)]">
            <div className="mx-auto w-full max-w-7xl px-5 pb-8 pt-12 sm:px-6 sm:pt-14">
                <div className="grid gap-10 lg:grid-cols-6 lg:gap-8">
                    {/* Brand column */}
                    <div className="lg:col-span-2">
                        <div className="flex items-center gap-3">
                            <span className="inline-flex rounded-lg ring-1 ring-[var(--ff-band-line)]">
                                <LogoImage width={36} height={36} className="h-9 w-9" />
                            </span>
                            <span className="font-display text-2xl font-bold leading-none tracking-tight text-[var(--ff-band-ink)]">
                                FresherFlow
                            </span>
                        </div>

                        <p className="mt-4 max-w-sm text-sm leading-relaxed text-[var(--ff-band-muted)]">
                            Fresher jobs, internships and walk-in drives for India — every listing
                            links to the employer&apos;s own application page.
                        </p>
                        <p className="mt-2 max-w-sm text-sm leading-relaxed text-[var(--ff-band-muted)]">
                            Free for candidates, always. We are not the employer for listed roles.
                        </p>

                        <nav aria-label="Social links" className="mt-6 flex flex-wrap gap-2">
                            {SOCIALS.map(({ label, Icon, href }) => (
                                <a
                                    key={label}
                                    href={href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={`FresherFlow on ${label}`}
                                    className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--ff-band-line)] bg-[var(--ff-band-surface)] text-[var(--ff-band-muted)] transition-colors duration-150 ease-out ff-press motion-reduce:transform-none hover:border-white/40 hover:text-[var(--ff-band-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ff-band-ink)]"
                                >
                                    <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                                </a>
                            ))}
                        </nav>
                    </div>

                    {/* Link groups */}
                    <nav
                        aria-label="Footer"
                        className="hidden grid-cols-4 gap-x-6 gap-y-10 lg:col-span-4 lg:grid"
                    >
                        {GROUPS.map((group) => (
                            <div key={group.title}>
                                <p className="text-sm font-semibold text-[var(--ff-band-ink)]">
                                    {group.title}
                                </p>
                                <ul className="mt-3.5 space-y-2.5">
                                    {group.links.map((link) => (
                                        <li key={link.href + link.label}>
                                            <Link href={link.href} className={linkClass}>
                                                {link.label}
                                            </Link>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ))}
                    </nav>
                </div>

                {/* Mobile: link groups collapse into accordions (first open
                    by default) instead of four permanent stacked blocks. */}
                <nav aria-label="Footer" className="mt-10 lg:hidden">
                    {GROUPS.map((group, index) => (
                        <details
                            key={group.title}
                            open={index === 0}
                            className="group border-t border-[var(--ff-band-line)] last:border-b"
                        >
                            <summary className="flex cursor-pointer list-none items-center justify-between py-4 text-base font-semibold text-[var(--ff-band-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ff-band-ink)] [&::-webkit-details-marker]:hidden">
                                {group.title}
                                <ChevronDownIcon className="h-5 w-5 shrink-0 text-[var(--ff-band-muted)] transition-transform duration-200 ease-out group-open:rotate-180 motion-reduce:transform-none" aria-hidden="true" />
                            </summary>
                            <ul className="space-y-2.5 pb-5">
                                {group.links.map((link) => (
                                    <li key={link.href + link.label}>
                                        <Link href={link.href} className={linkClass}>
                                            {link.label}
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        </details>
                    ))}
                </nav>

                {/* Bottom bar */}
                <div className="mt-12 flex flex-col gap-3 border-t border-[var(--ff-band-line)] pt-6 text-meta text-[var(--ff-band-muted)] sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                    <span>© {year} FresherFlow · Made in India for freshers</span>
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                        <Link href="/privacy" className={linkClass}>
                            Privacy Policy
                        </Link>
                        <Link href="/terms" className={linkClass}>
                            Terms of Service
                        </Link>
                        <Link href="/contact" className={linkClass}>
                            Contact
                        </Link>
                    </div>
                </div>
            </div>
        </footer>
    );
}