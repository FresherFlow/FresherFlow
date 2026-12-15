'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ChevronDownIcon } from '@heroicons/react/24/outline';
import { cn } from '@/ui/cn';

/**
 * Compact Browse card. The four boards (jobs, internships, walk-ins, govt) are
 * already in the top nav and on the landing page, so this card holds only real
 * discovery destinations that are not repeated there. Legacy taxonomy paths
 * (/skills, /roles, /locations, /batch) are 301 redirects to /jobs/browse and
 * are deliberately not linked here.
 */
const EXPLORE = [
    { label: 'All Boards', href: '/jobs/browse' },
    { label: 'Companies', href: '/companies' },
];

export function NavMegaMenu({
    isLanding = false,
    marqueeHidden = false,
}: {
    isLanding?: boolean;
    marqueeHidden?: boolean;
}) {
    const [open, setOpen] = useState(false);

    return (
        <div
            className="relative shrink-0"
            onMouseEnter={() => setOpen(true)}
            onMouseLeave={() => setOpen(false)}
        >
            <button
                type="button"
                aria-expanded={open}
                aria-haspopup="true"
                aria-label={isLanding ? 'Browse all opportunities' : 'Browse opportunities'}
                onClick={() => setOpen((v) => !v)}
                onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
                className={cn(
                    'inline-flex items-center gap-1 px-2.5 md:px-3 py-1.5 text-xs md:text-sm font-medium whitespace-nowrap rounded transition-colors duration-150',
                    'after:absolute after:bottom-0 after:left-2.5 after:right-2.5 after:h-0.5 after:rounded-full after:bg-primary after:transition-transform after:duration-150 after:origin-left',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 relative',
                    open
                        ? 'text-foreground after:scale-x-100'
                        : 'text-muted-foreground hover:text-foreground after:scale-x-0 hover:after:scale-x-100',
                )}
            >
                Browse
                <ChevronDownIcon className={cn('size-3.5 transition-transform duration-200', open && 'rotate-180')} />
            </button>

            {open && (
                <div
                    data-marquee-hidden={marqueeHidden}
                    className="absolute left-0 top-full z-50 w-max min-w-52 max-w-72 rounded-lg border border-border bg-card p-2 shadow-lg"
                >
                    {EXPLORE.map((item) => (
                        <Link prefetch={false}
                            key={item.href}
                            href={item.href}
                            onClick={() => setOpen(false)}
                            className="block rounded-md px-3 py-2 text-sm text-foreground transition-colors hover:bg-muted"
                        >
                            {item.label}
                        </Link>
                    ))}

                </div>
            )}
        </div>
    );
}
