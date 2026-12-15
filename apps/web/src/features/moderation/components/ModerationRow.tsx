'use client';

import { ArrowUturnLeftIcon, EyeSlashIcon, TrashIcon } from '@heroicons/react/24/outline';

import { Button } from '@/ui/Button';
import { Card, CardContent } from '@/ui/Card';
import { Input } from '@/ui/Input';
import { formatWhen } from './SubmissionRow';

export type QueueKind = 'jobs' | 'interview' | 'update' | 'hiring-post';

export interface ModerationItem {
    id: string;
    status: string;
    createdAt: string;
    title?: string | null;
    body?: string | null;
    role?: string | null;
    difficulty?: string | null;
    result?: string | null;
    description?: string | null;
    author: { id: string; fullName: string | null; username: string | null } | null;
    opportunity?: { id: string; slug: string; title: string; company: string } | null;
}

function modAuthorLabel(item: ModerationItem): string {
    const user = item.author;
    if (!user) return 'Unknown';
    return user.username ? `@${user.username}` : (user.fullName ?? 'Unknown');
}

/**
 * Noun for the currently selected queue, used in the inline confirmation copy.
 */
function queueNoun(kind: QueueKind): string {
    if (kind === 'interview') return 'interview experience';
    if (kind === 'hiring-post') return 'hiring post';
    return 'update';
}

export interface ModerationRowHandlers {
    onStartReject: () => void;
    onCancelReject: () => void;
    onRejectReasonChange: (value: string) => void;
    onRemove: () => void;
    onRestore: () => void;
    onDelete: () => void;
}

export interface ModerationRowProps {
    item: ModerationItem;
    kind: QueueKind;
    busy: boolean;
    rejecting: boolean;
    rejectReason: string;
    handlers: ModerationRowHandlers;
}

export function ModerationRow({
    item,
    kind,
    busy,
    rejecting,
    rejectReason,
    handlers,
}: ModerationRowProps) {
    const { onStartReject, onCancelReject, onRejectReasonChange, onRemove, onRestore, onDelete } = handlers;
    const isLive = item.status === 'ACTIVE';
    const isRemoved = item.status === 'ARCHIVED';
    const heading =
        kind === 'interview'
            ? (item.role ?? 'Interview experience')
            : (item.title ?? 'Untitled');
    const preview =
        kind === 'interview'
            ? [item.difficulty, item.result].filter(Boolean).join(' · ') || null
            : ((item.description ?? item.body ?? '').slice(0, 220) || null);

    return (
        <Card>
            <CardContent className="space-y-3 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                        <h3 className="truncate text-sm font-semibold text-foreground">{heading}</h3>
                        <p className="truncate text-xs text-muted-foreground">
                            {modAuthorLabel(item)} · {formatWhen(item.createdAt)}
                            {item.opportunity ? ` · ${item.opportunity.title}` : null}
                        </p>
                        {preview ? (
                            <p className="line-clamp-2 text-xs text-muted-foreground">{preview}</p>
                        ) : null}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                        {item.opportunity ? (
                            <Button asChild variant="ghost" size="sm">
                                <a href={`/jobs/${item.opportunity.slug}`}>View</a>
                            </Button>
                        ) : null}
                        {isLive && kind !== 'update' ? (
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={busy}
                                onClick={onStartReject}
                            >
                                <EyeSlashIcon className="h-3.5 w-3.5 sm:mr-1.5" />
                                Remove
                            </Button>
                        ) : null}
                        {isRemoved ? (
                            <Button
                                type="button"
                                variant="default"
                                size="sm"
                                disabled={busy}
                                onClick={onRestore}
                            >
                                <ArrowUturnLeftIcon className="h-3.5 w-3.5 sm:mr-1.5" />
                                {busy ? 'Working…' : 'Restore'}
                            </Button>
                        ) : null}
                        {kind === 'update' && isLive ? (
                            <Button
                                type="button"
                                variant="destructive"
                                size="sm"
                                disabled={busy}
                                onClick={onStartReject}
                            >
                                <TrashIcon className="h-3.5 w-3.5 sm:mr-1.5" />
                                Delete
                            </Button>
                        ) : null}
                    </div>
                </div>

                {rejecting ? (
                    <div className="space-y-2 border-t border-border pt-3">
                        <label htmlFor={`mod-${item.id}`} className="block text-xs font-semibold text-foreground">
                            {kind === 'update'
                                ? 'This permanently deletes the update. Reason (logged in audit)'
                                : `This hides the ${queueNoun(kind)} from the community. Reason (logged in audit)`}
                        </label>
                        <Input
                            id={`mod-${item.id}`}
                            value={rejectReason}
                            onChange={(e) => onRejectReasonChange(e.target.value)}
                            placeholder="e.g. Spam, abusive, or off-topic"
                            aria-label="Moderation reason"
                            disabled={busy}
                        />
                        <div className="flex flex-wrap gap-2">
                            <Button
                                type="button"
                                variant={kind === 'update' ? 'destructive' : 'default'}
                                size="sm"
                                disabled={busy}
                                onClick={kind === 'update' ? onDelete : onRemove}
                            >
                                {kind === 'update' ? 'Confirm delete' : 'Confirm remove'}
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
