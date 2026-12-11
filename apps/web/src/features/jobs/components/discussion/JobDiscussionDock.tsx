'use client';

import { useEffect, useState } from 'react';
import { ChatBubbleLeftRightIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/Popover';
import {
    Drawer,
    DrawerClose,
    DrawerContent,
    DrawerDescription,
    DrawerTitle,
    DrawerTrigger,
} from '@/ui/drawer';
import { useAuth } from '@/lib/auth/AuthContext';
import {
    companyCommentsPath,
    companyIndexPath,
    jobCommentsPath,
    jobIndexPath,
    useThreadComments,
    useThreadCount,
} from '@/features/jobs/hooks/useJobComments';
import { JobDiscussionChat } from './JobDiscussionChat';

/**
 * The discussion dock surface, shared by job and company threads.
 *
 * Cost shape: the badge subscribes only to `/…Index/{id}/count` (one number).
 * The thread listener opens with the panel and closes with it, and is bounded
 * to the newest 50 comments. A signed-out visitor opens neither — the
 * `/comments` rules are not guest-readable, so the panel shows the invitation
 * instead.
 *
 * Entry differs by pointer: phones get a bare icon circle (the icon is the
 * affordance; a count badge sits on its corner only when there are comments),
 * desktop keeps the labelled pill. Both sit clear of the mobile tab bar /
 * apply bar (5rem from the bottom).
 *
 * Surfaces differ by pointer, mirroring JobCardResponsive's gate: desktop
 * keeps the anchored popover; phones get a bottom sheet (85svh, drag handle,
 * pinned header/composer) because a popover anchored to a bottom-corner
 * button clips and fights the keyboard on mobile. The pointer type is
 * unknown during SSR, so both variants render first (media wrappers keep
 * the right one visible) and the hidden one drops after mount.
 *
 * The file name is historical; `CompanyDiscussionDock` lives here so both
 * entry points share one surface rather than two drifting copies.
 */

const DESKTOP_QUERY = '(min-width: 64rem) and (pointer: fine)';

const FAB_CLASS =
    'fixed bottom-20 right-4 z-40 flex h-12 items-center gap-2 rounded-full bg-primary pl-4 pr-4 text-primary-foreground shadow-lg transition duration-150 ease-out ff-press motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 lg:bottom-6 lg:right-6';

const FAB_ICON_CLASS =
    'fixed bottom-20 right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition duration-150 ease-out ff-press motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2';

function DiscussionDock({
    commentsPath,
    indexPath,
    title,
    heading,
}: {
    commentsPath: string;
    indexPath: string;
    title: string;
    heading: string;
}) {
    const [open, setOpen] = useState(false);
    const [detectedDesktop, setDetectedDesktop] = useState<boolean | null>(null);
    const { user } = useAuth();
    const signedIn = Boolean(user);

    const count = useThreadCount(indexPath, signedIn);
    const { comments, loading, error, postComment, deleteComment } = useThreadComments(
        commentsPath,
        indexPath,
        signedIn,
        open
    );

    useEffect(() => {
        const query = window.matchMedia(DESKTOP_QUERY);
        const update = () => setDetectedDesktop(query.matches);
        update();
        query.addEventListener('change', update);
        return () => query.removeEventListener('change', update);
    }, []);

    // The job-card Discuss link arrives as `?discuss=1`; open on arrival. Read
    // from `location` rather than `useSearchParams` so this client component
    // needs no Suspense boundary inside the statically rendered page.
    useEffect(() => {
        if (typeof window === 'undefined') return;
        if (new URLSearchParams(window.location.search).get('discuss') === '1') {
            setOpen(true);
        }
    }, []);

    const fabLabel =
        count > 0 ? `Open ${heading.toLowerCase()} (${count} comments)` : `Open ${heading.toLowerCase()}`;

    // Mobile: icon only. The count badge (when > 0) is the only extra, and the
    // accessible name still carries the full label for screen readers.
    const renderMobileFab = () => (
        <button type="button" aria-label={fabLabel} className={FAB_ICON_CLASS}>
            <ChatBubbleLeftRightIcon className="h-6 w-6" aria-hidden="true" />
            {count > 0 && (
                <span className="absolute right-0.5 top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-background bg-foreground px-1 text-micro font-bold tabular-nums text-background">
                    {count > 99 ? '99+' : count}
                </span>
            )}
        </button>
    );

    const renderFab = () => (
        <button type="button" aria-label={fabLabel} className={FAB_CLASS}>
            <ChatBubbleLeftRightIcon className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="text-sm font-semibold">Discuss</span>
            {count > 0 && (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary-foreground/20 px-1 text-micro font-bold tabular-nums">
                    {count > 99 ? '99+' : count}
                </span>
            )}
        </button>
    );

    const panelHeader = (
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border/60 bg-card px-4 py-3">
            <div className="min-w-0">
                <h2 className="text-sm font-bold text-foreground">{heading}</h2>
                <p className="truncate text-xs text-muted-foreground" title={title}>
                    {title}
                </p>
            </div>
            <span className="shrink-0 text-xs font-semibold text-muted-foreground">
                {count} {count === 1 ? 'comment' : 'comments'}
            </span>
        </header>
    );

    return (
        <>
            {detectedDesktop !== true && (
                <div className="[@media(min-width:64rem)_and_(pointer:fine)]:hidden">
                    <Drawer open={open} onOpenChange={setOpen} repositionInputs>
                        <DrawerTrigger asChild>{renderMobileFab()}</DrawerTrigger>
                        <DrawerContent variant="panelTall" className="overscroll-contain">
                            <DrawerTitle className="sr-only">{heading}</DrawerTitle>
                            <DrawerDescription className="sr-only">{title}</DrawerDescription>
                            <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border/60 px-5 pb-3">
                                <div className="min-w-0">
                                    <h2 className="text-sm font-bold text-foreground">{heading}</h2>
                                    <p className="truncate text-xs text-muted-foreground" title={title}>
                                        {title}
                                    </p>
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                    <span className="text-xs font-semibold text-muted-foreground">
                                        {count} {count === 1 ? 'comment' : 'comments'}
                                    </span>
                                    <DrawerClose asChild>
                                        <button
                                            type="button"
                                            aria-label="Close discussion"
                                            className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground transition-colors duration-150 ease-out ff-press motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-muted [@media(hover:hover)_and_(pointer:fine)]:hover:text-foreground"
                                        >
                                            <XMarkIcon className="h-5 w-5" aria-hidden="true" />
                                        </button>
                                    </DrawerClose>
                                </div>
                            </header>
                            <JobDiscussionChat
                                comments={comments}
                                loading={loading}
                                error={error}
                                onPost={postComment}
                                onDelete={deleteComment}
                                className="min-h-0 flex-1"
                            />
                        </DrawerContent>
                    </Drawer>
                </div>
            )}

            {detectedDesktop !== false && (
                <div className="hidden [@media(min-width:64rem)_and_(pointer:fine)]:block">
                    <Popover open={open} onOpenChange={setOpen}>
                        <PopoverTrigger asChild>{renderFab()}</PopoverTrigger>
                        <PopoverContent
                            side="top"
                            align="end"
                            sideOffset={12}
                            layout="dock"
                            className="overflow-hidden"
                        >
                            {panelHeader}
                            <JobDiscussionChat
                                comments={comments}
                                loading={loading}
                                error={error}
                                onPost={postComment}
                                onDelete={deleteComment}
                                style={{ height: 'min(60vh,420px)' }}
                            />
                        </PopoverContent>
                    </Popover>
                </div>
            )}
        </>
    );
}

/** Job threads: `/comments/{jobId}`. */
export function JobDiscussionDock({
    opportunityId,
    jobTitle,
}: {
    opportunityId: string;
    jobTitle: string;
}) {
    return (
        <DiscussionDock
            commentsPath={jobCommentsPath(opportunityId)}
            indexPath={jobIndexPath(opportunityId)}
            title={jobTitle}
            heading="Discussion"
        />
    );
}

/**
 * Company threads: `/companyComments/{companySlug}`.
 *
 * A company thread outlives any single listing, which is the point — the
 * hiring-process talk for a company continues after the job that started it
 * expires and is no longer linked.
 */
export function CompanyDiscussionDock({
    companySlug,
    companyName,
}: {
    companySlug: string;
    companyName: string;
}) {
    return (
        <DiscussionDock
            commentsPath={companyCommentsPath(companySlug)}
            indexPath={companyIndexPath(companySlug)}
            title={companyName}
            heading="Hiring discussion"
        />
    );
}