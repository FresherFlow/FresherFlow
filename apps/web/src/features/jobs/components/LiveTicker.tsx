'use client';

import Link from 'next/link';
import { cn } from '@fresherflow/ui/utils/cn';

export interface LiveTickerItem {
    label: string;
    href: string;
    tag: string;
    tagColor: string;
}

export interface LiveTickerProps {
    items: LiveTickerItem[];
}

export function LiveTicker({ items }: LiveTickerProps) {
    if (items.length === 0) return null;

    // Ensure there are at least 4 items so continuous marquee scrolls smoothly without gaps
    const baseItems = items.length === 1
        ? [items[0], items[0], items[0], items[0]]
        : items.length === 2
        ? [items[0], items[1], items[0], items[1]]
        : items;
    const doubled = [...baseItems, ...baseItems];

    return (
        <div className="flex items-center gap-2 px-2.5 py-1 bg-muted/40 border border-border/60 rounded-xl text-xs max-w-md w-full overflow-hidden h-8 select-none">
            <div className="shrink-0 flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-foreground/10 text-foreground font-bold text-xs uppercase tracking-wider border border-foreground/10 whitespace-nowrap">
                <span className="w-1.5 h-1.5 rounded-full bg-destructive animate-pulse" />
                LIVE
            </div>
            <div className="overflow-hidden flex-1 min-w-0 flex items-center">
                <div
                    className="flex items-center whitespace-nowrap will-change-transform"
                    style={{ animation: `ticker ${Math.max(baseItems.length * 7, 24)}s linear infinite` }}
                >
                    {doubled.map((item, i) => (
                        <Link
                            key={i}
                            href={item.href}
                            className="inline-flex items-center gap-2 px-4 py-1 hover:text-primary transition-colors shrink-0 text-xs font-medium text-foreground/80"
                        >
                            {item.tag && item.tag !== 'Apply Now' && (
                                <span className={cn('text-xs font-bold px-1.5 py-0.5 rounded uppercase tracking-wider', item.tagColor)}>
                                    {item.tag}
                                </span>
                            )}
                            <span>{item.label}</span>
                        </Link>
                    ))}
                </div>
            </div>
        </div>
    );
}
