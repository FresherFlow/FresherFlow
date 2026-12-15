'use client';

import Link from 'next/link';
import { ArrowRightIcon, ChatBubbleLeftRightIcon } from '@heroicons/react/24/outline';
import type { OpportunityCardDTO } from '@fresherflow/types';
import { CommentCountsProvider, useCommentCount } from '@/features/jobs/hooks/useCommentCounts';
import { COMMUNITY_UI_ENABLED } from '@/features/community/communityUi';
import { toSafeOutboundUrl } from '@/lib/utils/safeOutboundUrl';
import CompanyLogo from '@/features/companies/components/CompanyLogo';
import { Button } from '@/ui/Button';

/**
 * Latest jobs with community actions: every row carries its type, when it was
 * posted, how many people are discussing it, and a real Apply button. Apply
 * opens the verified outbound link, or the detail page when the job has no
 * external link.
 */

export interface LatestJobItem {
    job: OpportunityCardDTO;
    typeLabel: string;
}

function postedLabel(iso: string): string {
    const posted = new Date(iso);
    if (Number.isNaN(posted.getTime())) return '';
    const days = Math.floor((Date.now() - posted.getTime()) / 86400000);
    if (days <= 0) return 'Today';
    if (days === 1) return 'Yesterday';
    if (days < 30) return `${days}d ago`;
    const months = Math.round(days / 30);
    return months <= 1 ? '1mo ago' : `${months}mo ago`;
}

function DiscussingCount({ id }: { id: string }) {
    const count = useCommentCount(id);
    return (
        <span aria-live="polite" className="inline-flex items-center gap-1">
            <ChatBubbleLeftRightIcon aria-hidden className="h-3.5 w-3.5" />
            {count ?? 0} discussing
        </span>
    );
}

function LatestJobRow({ item }: { item: LatestJobItem }) {
    const { job, typeLabel } = item;
    const detailHref = `/jobs/${job.slug}`;
    const discussHref = `${detailHref}#discussion`;
    const outbound = toSafeOutboundUrl(job.applyLink ?? job.companyWebsite);
    const city = job.locations[0];
    const posted = postedLabel(String(job.postedAt));

    return (
        <article className="border-b border-border px-5 py-4 transition-colors last:border-b-0 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-muted/40">
            <div className="flex items-center gap-4">
                <CompanyLogo
                    companyName={job.company}
                    companyWebsite={job.companyWebsite}
                    companyLogoUrl={job.companyLogoUrl}
                    applyLink={job.applyLink}
                    className="h-11 w-11 shrink-0 object-contain"
                />
                <div className="min-w-0 flex-1">
                    <Link
                        prefetch={false}
                        href={detailHref}
                        className="line-clamp-2 text-sm font-semibold leading-snug text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        {job.title}
                    </Link>
                    <p className="mt-0.5 truncate text-sm text-muted-foreground">
                        {job.company}
                        {city ? ` · ${city}` : ''}
                        {posted ? ` · ${posted}` : ''}
                    </p>
                    {COMMUNITY_UI_ENABLED && (
                        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                            <DiscussingCount id={job.slug || job.id} />
                            <Link
                                prefetch={false}
                                href={discussHref}
                                className="font-semibold text-foreground underline decoration-border underline-offset-2 transition-colors hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                Discuss
                            </Link>
                        </p>
                    )}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2 sm:flex-row sm:items-center">
                    <span className="hidden rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-foreground sm:inline-block">
                        {typeLabel}
                    </span>
                    <Button asChild size="sm">
                        {outbound ? (
                            <a href={outbound} target="_blank" rel="noopener noreferrer" aria-label={`Apply for ${job.title}`}>
                                Apply
                            </a>
                        ) : (
                            <Link prefetch={false} href={detailHref} aria-label={`Apply for ${job.title}`}>
                                Apply
                            </Link>
                        )}
                    </Button>
                </div>
            </div>
        </article>
    );
}

export function LatestJobsList({ items }: { items: LatestJobItem[] }) {
    if (items.length === 0) {
        return (
            <div className="bg-card px-5 py-10 text-center">
                <p className="text-sm text-muted-foreground">
                    New openings are being gathered right now — check the feed.
                </p>
                <Link
                    prefetch={false}
                    href="/contribute"
                    className="mt-4 inline-flex items-center gap-2 rounded-md border border-border px-4 py-2.5 text-sm font-semibold text-foreground transition-colors duration-150 ease-out ff-press motion-reduce:transform-none hover:border-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    Share a job you spotted
                </Link>
            </div>
        );
    }

    // The counts provider + hook ship ~dead code while the community UI is
    // gated off; only mount it when the UI it feeds is actually rendered.
    const rows = (
        <>
            <div>
                {items.map((item) => (
                    <LatestJobRow key={item.job.id} item={item} />
                ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-4">
                <p className="text-meta text-muted-foreground">
                    Every posting links to the employer&apos;s own page.
                </p>
                <Link
                    prefetch={false}
                    href="/jobs"
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    All jobs
                    <ArrowRightIcon className="h-4 w-4" aria-hidden="true" />
                </Link>
            </div>
        </>
    );

    return COMMUNITY_UI_ENABLED ? <CommentCountsProvider>{rows}</CommentCountsProvider> : rows;
}