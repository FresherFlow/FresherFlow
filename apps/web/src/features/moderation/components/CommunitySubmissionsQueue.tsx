'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiClient } from '@/lib/api/client';
import { Badge } from '@/ui/Badge';
import { Button } from '@/ui/Button';
import { Card, CardContent } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { ErrorMessage } from '@/ui/ErrorMessage';
import { Input } from '@/ui/Input';
import { Skeleton } from '@/ui/Skeleton';
import { SubmissionRow, type CommunitySubmission } from './SubmissionRow';
import { SubmissionPreviewModal } from './SubmissionPreviewModal';
import { ModerationRow, type ModerationItem, type QueueKind } from './ModerationRow';

type ReviewStatus = 'PENDING_REVIEW' | 'PUBLISHED' | 'REJECTED' | 'MERGED';

const FILTERS: { value: ReviewStatus; label: string }[] = [
    { value: 'PENDING_REVIEW', label: 'Pending' },
    { value: 'PUBLISHED', label: 'Approved' },
    { value: 'REJECTED', label: 'Rejected' },
    { value: 'MERGED', label: 'Merged' },
];

type ModStatus = 'ACTIVE' | 'ARCHIVED' | 'DELETED';

const QUEUE_TABS: { value: QueueKind; label: string }[] = [
    { value: 'jobs', label: 'Jobs' },
    { value: 'interview', label: 'Interviews' },
    { value: 'update', label: 'Updates' },
    { value: 'hiring-post', label: 'Hiring posts' },
];

const MOD_STATUSES: { value: ModStatus; label: string }[] = [
    { value: 'ACTIVE', label: 'Live' },
    { value: 'ARCHIVED', label: 'Removed' },
    { value: 'DELETED', label: 'Deleted' },
];

/** Short purpose line for the page. */
const PAGE_DESCRIPTION = 'Shares from the contribute flow. Nothing goes live until it is approved here.';

export default function AdminCommunitySubmissionsPage({ initialQueue = 'jobs' }: { initialQueue?: QueueKind } = {}) {
    const [status, setStatus] = useState<ReviewStatus>('PENDING_REVIEW');
    const [submissions, setSubmissions] = useState<CommunitySubmission[]>([]);
    const [pendingCount, setPendingCount] = useState(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [busyId, setBusyId] = useState<string | null>(null);
    /* Reason + confirm/cancel stay inline under the row they apply to, exactly
       as before: the destructive step is unchanged in substance, only in
       primitives. `AlertDialog` was evaluated and rejected — see the note on
       the inline panel below. */
    const [rejectingId, setRejectingId] = useState<string | null>(null);
    const [rejectReason, setRejectReason] = useState('');
    const [queueKind, setQueueKind] = useState<QueueKind>(initialQueue);
    const [modStatus, setModStatus] = useState<ModStatus>('ACTIVE');
    const [modItems, setModItems] = useState<ModerationItem[]>([]);
    const [modTotal, setModTotal] = useState(0);
    const [modLoading, setModLoading] = useState(false);
    const [search, setSearch] = useState('');
    const [previewSubmission, setPreviewSubmission] = useState<CommunitySubmission | null>(null);

    const visibleSubmissions = useMemo(() => {
        const query = search.trim().toLowerCase();
        if (!query) return submissions;
        return submissions.filter((submission) =>
            submission.title.toLowerCase().includes(query) ||
            (submission.company ?? '').toLowerCase().includes(query) ||
            submission.sourceUrl.toLowerCase().includes(query)
        );
    }, [submissions, search]);

    const load = useCallback(async (nextStatus: ReviewStatus) => {
        setLoading(true);
        setError(null);
        try {
            const result = await apiClient<{ submissions: CommunitySubmission[]; pendingCount: number }>(
                `/api/admin/opportunities/community-submissions?status=${encodeURIComponent(nextStatus)}`
            );
            setSubmissions(result.submissions ?? []);
            setPendingCount(result.pendingCount ?? 0);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Failed to load community submissions.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void load(status);
    }, [load, status]);

    const loadMod = useCallback(async (kind: QueueKind, nextStatus: ModStatus) => {
        if (kind === 'jobs') return;
        setModLoading(true);
        setError(null);
        try {
            const result = await apiClient<{ items: ModerationItem[]; total: number }>(
                `/api/admin/community/moderation-queue?kind=${encodeURIComponent(kind)}&status=${encodeURIComponent(nextStatus)}`
            );
            setModItems(result.items ?? []);
            setModTotal(result.total ?? 0);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Failed to load moderation queue.');
        } finally {
            setModLoading(false);
        }
    }, []);

    useEffect(() => {
        if (queueKind !== 'jobs') void loadMod(queueKind, modStatus);
    }, [loadMod, queueKind, modStatus]);

    const decideMod = useCallback(
        async (item: ModerationItem, action: 'remove' | 'restore' | 'delete', reason?: string) => {
            setBusyId(item.id);
            setError(null);
            try {
                const base =
                    queueKind === 'interview'
                        ? `/api/admin/community/interviews/${encodeURIComponent(item.id)}`
                        : queueKind === 'hiring-post'
                          ? `/api/admin/community/posts/${encodeURIComponent(item.id)}`
                          : `/api/admin/community/updates/${encodeURIComponent(item.id)}`;
                // Canonical paths mirror packages/api-client/src/admin/community.ts:
                // spamInterview/spamPost use POST :id/spam, restorePost uses POST :id/restore.
                const url = action === 'delete' ? base : action === 'remove' ? `${base}/spam` : `${base}/restore`;
                await apiClient(url, {
                    method: action === 'delete' ? 'DELETE' : 'POST',
                    body: JSON.stringify(reason ? { reason } : {}),
                });
                setRejectingId(null);
                setRejectReason('');
                await loadMod(queueKind, modStatus);
            } catch (e) {
                setError(e instanceof Error ? e.message : `Failed to ${action} this item.`);
            } finally {
                setBusyId(null);
            }
        },
        [loadMod, queueKind, modStatus]
    );

    const decide = useCallback(
        async (submission: CommunitySubmission, action: 'approve' | 'reject', reason?: string) => {
            setBusyId(submission.id);
            setError(null);
            try {
                await apiClient(
                    `/api/admin/opportunities/community-submissions/${encodeURIComponent(submission.id)}/${action}`,
                    {
                        method: 'POST',
                        body: JSON.stringify(reason ? { reason } : {}),
                    }
                );
                setRejectingId(null);
                setRejectReason('');
                await load(status);
            } catch (e) {
                setError(e instanceof Error ? e.message : `Failed to ${action} this submission.`);
            } finally {
                setBusyId(null);
            }
        },
        [load, status]
    );

    /** Retry whichever loader the visible queue uses. */
    const retry = useCallback(() => {
        if (queueKind === 'jobs') {
            void load(status);
        } else {
            void loadMod(queueKind, modStatus);
        }
    }, [load, loadMod, queueKind, status, modStatus]);

    /** A background refetch with rows already on screen, so the operator knows
     *  the list is live without the rows disappearing under them. */
    const refreshing =
        queueKind === 'jobs' ? loading && submissions.length > 0 : modLoading && modItems.length > 0;

    return (
        // `flex-1 min-h-0 overflow-y-auto` is load-bearing: the admin shell
        // clips its content column, so a page without its own scroll container
        // cannot be scrolled and the bottom of the queue is unreachable.
        // `min-h-0` is what lets this flex child shrink far enough for
        // `overflow-y-auto` to engage at all — with only `flex-1` the child
        // never shrinks, its own scroller stays inert, and the shell's
        // `overflow-hidden` silently cuts the last rows.
        //
        // No page-level top padding: AdminLayoutClient already reserves the
        // mobile top offset with `pt-14 md:pt-18 lg:pt-0` on the content column.
        // `pb-20` clears the fixed AdminBottomNav, which does render on this
        // path and is `md:hidden`, so `md:p-8` — which includes the bottom edge —
        // takes over from there. No `mx-auto max-w-*` either: the shell already
        // constrains the column to `max-w-7xl`.
        //
        // The `h1` is `sr-only` below `lg`: `MobileTopNav` prints the route name
        // on a phone and `TopHeaderBar` prints it at `lg+`, so this heading made
        // the page name appear twice on mobile. It stays in the document so the
        // page still has a heading for screen readers. The description is body
        // copy, so it is `text-base` — the same step already taken on
        // /admin/users and /admin/audit.
        <div className="flex-1 min-h-0 overflow-y-auto space-y-6 p-4 text-foreground md:p-8">
            <div className="flex shrink-0 flex-wrap items-end justify-between gap-2">
                <div>
                    <h1 className="sr-only lg:not-sr-only text-2xl font-semibold tracking-tight text-foreground">
                        Community submissions
                    </h1>
                    <p className="mt-1 text-base text-muted-foreground">{PAGE_DESCRIPTION}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {pendingCount > 0 ? (
                        <Badge variant="warning" size="sm" aria-live="polite">
                            {pendingCount} pending
                        </Badge>
                    ) : null}
                    {refreshing ? (
                        <Badge variant="muted" size="sm" aria-live="polite">
                            Updating…
                        </Badge>
                    ) : null}
                </div>
            </div>

            {/* `role="group"` + `aria-pressed`, not `role="tab"`: these chips
                switch the filter and have no tabpanel to control, so claiming
                the tab role was announcing a relationship that did not exist. */}
            <div className="flex flex-wrap gap-2" role="group" aria-label="Review queues">
                {QUEUE_TABS.map((tab) => (
                    <Button
                        key={tab.value}
                        type="button"
                        size="sm"
                        variant={queueKind === tab.value ? 'default' : 'outline'}
                        aria-pressed={queueKind === tab.value}
                        onClick={() => setQueueKind(tab.value)}
                    >
                        {tab.label}
                    </Button>
                ))}
            </div>

            {queueKind === 'jobs' ? (
                <div className="flex flex-wrap gap-2" role="group" aria-label="Filter submissions by review status">
                    {FILTERS.map((filter) => (
                        <Button
                            key={filter.value}
                            type="button"
                            size="sm"
                            variant={status === filter.value ? 'default' : 'outline'}
                            aria-pressed={status === filter.value}
                            onClick={() => setStatus(filter.value)}
                        >
                            {filter.label}
                        </Button>
                    ))}
                </div>
            ) : (
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter items by status">
                    {MOD_STATUSES.map((filter) => (
                        <Button
                            key={filter.value}
                            type="button"
                            size="sm"
                            variant={modStatus === filter.value ? 'default' : 'outline'}
                            aria-pressed={modStatus === filter.value}
                            onClick={() => setModStatus(filter.value)}
                        >
                            {filter.label}
                        </Button>
                    ))}
                    {modTotal > 0 ? (
                        <Badge variant="secondary" size="sm">
                            {modTotal} in this view
                        </Badge>
                    ) : null}
                </div>
            )}

            {error ? (
                <ErrorMessage
                    className="shrink-0"
                    message={error}
                    onRetry={retry}
                    variant="subtle"
                />
            ) : null}

            {queueKind === 'jobs' ? (
                loading ? (
                    <div className="space-y-2" aria-hidden="true">
                        <Skeleton className="h-3 w-full" />
                        <Skeleton className="h-3 w-4/5" />
                        <Skeleton className="h-3 w-3/5" />
                    </div>
                ) : (
                    <div className="space-y-4">
                        <Input
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search title, company or URL…"
                            variant="search"
                            aria-label="Search submissions"
                            className="h-9 w-full sm:w-72"
                        />
                        {visibleSubmissions.length === 0 ? (
                            search.trim() !== '' ? (
                                <EmptyState
                                    title="No matching submissions"
                                    description="Nothing here matches your search."
                                    icon="search"
                                    size="md"
                                    variant="ghost"
                                    action={
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            onClick={() => setSearch('')}
                                        >
                                            Clear search
                                        </Button>
                                    }
                                />
                            ) : (
                                <EmptyState
                                    title="Nothing here"
                                    description={
                                        status === 'PENDING_REVIEW'
                                            ? 'The review queue is clear.'
                                            : 'No submissions in this view yet.'
                                    }
                                    icon="inbox"
                                    size="md"
                                    variant="ghost"
                                />
                            )
                        ) : (
                            <ul className="space-y-3">
                                {visibleSubmissions.map((submission) => (
                                    <li key={submission.id}>
                                        <SubmissionRow
                                            submission={submission}
                                            busy={busyId === submission.id}
                                            rejecting={rejectingId === submission.id}
                                            rejectReason={rejectReason}
                                            handlers={{
                                                onStartReject: () => {
                                                    setRejectingId(submission.id);
                                                    setRejectReason('');
                                                },
                                                onCancelReject: () => setRejectingId(null),
                                                onRejectReasonChange: setRejectReason,
                                                onApprove: () => void decide(submission, 'approve'),
                                                onReject: () => void decide(submission, 'reject', rejectReason.trim() || undefined),
                                                onPreview: () => setPreviewSubmission(submission),
                                            }}
                                        />
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                )
            ) : modLoading ? (
                <div className="space-y-2" aria-hidden="true">
                    <Skeleton className="h-3 w-full" />
                    <Skeleton className="h-3 w-4/5" />
                    <Skeleton className="h-3 w-3/5" />
                </div>
            ) : modItems.length === 0 ? (
                <EmptyState
                    title="Nothing here"
                    description={modStatus === 'ACTIVE' ? 'The review queue is clear.' : 'No items in this view yet.'}
                    icon="inbox"
                    size="md"
                    variant="ghost"
                />
            ) : (
                <ul className="space-y-3">
                    {modItems.map((item) => (
                        <li key={item.id}>
                            <ModerationRow
                                item={item}
                                kind={queueKind}
                                busy={busyId === item.id}
                                rejecting={rejectingId === item.id}
                                rejectReason={rejectReason}
                                handlers={{
                                    onStartReject: () => {
                                        setRejectingId(item.id);
                                        setRejectReason('');
                                    },
                                    onCancelReject: () => setRejectingId(null),
                                    onRejectReasonChange: setRejectReason,
                                    onRemove: () => void decideMod(item, 'remove', rejectReason.trim() || undefined),
                                    onRestore: () => void decideMod(item, 'restore'),
                                    onDelete: () => void decideMod(item, 'delete'),
                                }}
                            />
                        </li>
                    ))}
                </ul>
            )}

            <SubmissionPreviewModal
                submission={previewSubmission}
                onClose={() => setPreviewSubmission(null)}
            />
        </div>
    );
}
