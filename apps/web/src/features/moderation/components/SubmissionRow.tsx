'use client';

import { CheckIcon, EyeIcon, XMarkIcon } from '@heroicons/react/24/outline';

import { Badge } from '@/ui/Badge';
import { Button } from '@/ui/Button';
import { Card, CardContent } from '@/ui/Card';
import { Input } from '@/ui/Input';

export interface SubmissionExtra {
    guestName?: string;
    guestContact?: string;
    submittedVia?: string;
    withDetails?: boolean;
    rejectionReason?: string;
}

export interface CommunitySubmission {
    id: string;
    sourceUrl: string;
    applyUrl: string | null;
    title: string;
    company: string | null;
    description: string | null;
    status: string;
    createdAt: string;
    extractedData: SubmissionExtra | null;
    opportunityId: string | null;
    submittedBy: {
        id: string;
        fullName: string | null;
        username: string | null;
        email: string | null;
    } | null;
    opportunity: {
        id: string;
        slug: string;
        title: string;
        company: string;
        status: string;
        deletedAt: string | null;
    } | null;
}

export function submitterLabel(submission: CommunitySubmission): string {
    const guest = submission.extractedData?.guestName;
    if (guest) {
        const contact = submission.extractedData?.guestContact;
        return contact ? `${guest} (guest · ${contact})` : `${guest} (guest)`;
    }
    const user = submission.submittedBy;
    if (!user) return 'Unknown';
    return user.username ? `@${user.username}` : (user.fullName ?? user.email ?? 'Unknown');
}

export function sourceBadgeLabel(submittedVia?: string): 'MCP' | 'Guest' | null {
    if (submittedVia === 'mcp') return 'MCP';
    if (submittedVia === 'community_guest') return 'Guest';
    return null;
}

export function formatWhen(iso: string): string {
    try {
        return new Date(iso).toLocaleString('en-IN', {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
        });
    } catch {
        return '';
    }
}

export interface SubmissionRowHandlers {
    onStartReject: () => void;
    onCancelReject: () => void;
    onRejectReasonChange: (value: string) => void;
    onApprove: () => void;
    onReject: () => void;
    onPreview: () => void;
}

export interface SubmissionRowProps {
    submission: CommunitySubmission;
    busy: boolean;
    rejecting: boolean;
    rejectReason: string;
    handlers: SubmissionRowHandlers;
}

export function SubmissionRow({
    submission,
    busy,
    rejecting,
    rejectReason,
    handlers,
}: SubmissionRowProps) {
    const { onStartReject, onCancelReject, onRejectReasonChange, onApprove, onReject, onPreview } = handlers;
    const isPending = submission.status === 'PENDING_REVIEW';
    const rejectionReason = submission.extractedData?.rejectionReason;
    const sourceBadge = sourceBadgeLabel(submission.extractedData?.submittedVia);

    return (
        <Card>
            <CardContent className="space-y-3 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                            <h3 className="truncate text-sm font-semibold text-foreground">{submission.title}</h3>
                            {submission.company ? (
                                <span className="text-xs text-muted-foreground">· {submission.company}</span>
                            ) : null}
                            {submission.extractedData?.withDetails ? (
                                <Badge variant="muted" size="sm">
                                    Details added
                                </Badge>
                            ) : null}
                            {sourceBadge ? (
                                <Badge variant="muted" size="sm">
                                    {sourceBadge}
                                </Badge>
                            ) : null}
                        </div>
                        <p className="truncate text-xs text-muted-foreground">
                            {submitterLabel(submission)} · {formatWhen(submission.createdAt)}
                        </p>
                        <a
                            href={submission.sourceUrl}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="block truncate text-xs text-primary hover:underline"
                        >
                            {submission.sourceUrl}
                        </a>
                        {submission.description ? (
                            <p className="line-clamp-2 text-xs text-muted-foreground">{submission.description}</p>
                        ) : null}
                        {submission.status === 'REJECTED' && rejectionReason ? (
                            <p className="rounded-lg bg-destructive/10 px-2 py-1 text-xs text-destructive">
                                Reason: {rejectionReason}
                            </p>
                        ) : null}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            onClick={onPreview}
                        >
                            <EyeIcon className="h-3.5 w-3.5 sm:mr-1.5" />
                            Preview
                        </Button>
                        {submission.opportunity && submission.status === 'PUBLISHED' ? (
                            <Button asChild variant="ghost" size="sm">
                                <a href={`/jobs/${submission.opportunity.slug}`}>View</a>
                            </Button>
                        ) : null}
                        {isPending ? (
                            <>
                                <Button
                                    type="button"
                                    variant="default"
                                    size="sm"
                                    disabled={busy}
                                    onClick={onApprove}
                                >
                                    <CheckIcon className="h-3.5 w-3.5 sm:mr-1.5" />
                                    {busy ? 'Working…' : 'Approve'}
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={busy}
                                    onClick={onStartReject}
                                >
                                    <XMarkIcon className="h-3.5 w-3.5 sm:mr-1.5" />
                                    Reject
                                </Button>
                            </>
                        ) : null}
                    </div>
                </div>

                {rejecting ? (
                    <div className="space-y-2 border-t border-border pt-3">
                        <label htmlFor={`reject-${submission.id}`} className="block text-xs font-semibold text-foreground">
                            Reason (shown to the contributor)
                        </label>
                        <Input
                            id={`reject-${submission.id}`}
                            value={rejectReason}
                            onChange={(e) => onRejectReasonChange(e.target.value)}
                            placeholder="e.g. Link is dead or the role is not entry-level"
                            aria-label="Rejection reason"
                            disabled={busy}
                        />
                        <div className="flex flex-wrap gap-2">
                            <Button
                                type="button"
                                variant="destructive"
                                size="sm"
                                disabled={busy}
                                onClick={onReject}
                            >
                                Confirm reject
                            </Button>
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={busy}
                                onClick={onCancelReject}
                            >
                                Cancel
                            </Button>
                        </div>
                    </div>
                ) : null}
            </CardContent>
        </Card>
    );
}
