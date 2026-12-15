'use client';

import { ArrowTopRightOnSquareIcon, DocumentTextIcon } from '@heroicons/react/24/outline';
import type { ResourceItem } from '@fresherflow/types';
import { toSafeOutboundUrl } from '@/lib/utils/safeOutboundUrl';

export interface AdminResourceItemLinksProps {
    items: ResourceItem[];
}

// Resource URLs are admin-entered, so they get the same http(s)-only gate as
// every other outbound link. A rejected link renders as plain, non-clickable
// text rather than an anchor that can carry `javascript:` or `data:`.
export function AdminResourceItemLinks({ items }: AdminResourceItemLinksProps) {
    return (
        <div className="flex flex-wrap gap-1">
            {items.slice(0, 2).map((item) => {
                const safeUrl = toSafeOutboundUrl(item.url);
                return safeUrl ? (
                    <a
                        key={item.id}
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex max-w-40 items-center gap-1 rounded-md border border-border/60 bg-secondary px-1.5 py-0.5 text-xs text-foreground hover:underline"
                    >
                        <DocumentTextIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">{item.title}</span>
                        <ArrowTopRightOnSquareIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                    </a>
                ) : (
                    <span
                        key={item.id}
                        title="Link rejected: not an http(s) URL"
                        className="inline-flex max-w-40 items-center gap-1 rounded-md border border-border/60 bg-muted px-1.5 py-0.5 text-xs text-muted-foreground"
                    >
                        <DocumentTextIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">{item.title}</span>
                    </span>
                );
            })}
            {items.length > 2 ? (
                <span className="inline-flex items-center rounded-md border border-border/60 bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                    +{items.length - 2} more
                </span>
            ) : null}
        </div>
    );
}
