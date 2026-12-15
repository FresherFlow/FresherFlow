'use client';

import { useEffect, useState } from 'react';
import type { Opportunity } from '@fresherflow/types';

import { adminApi } from '@/lib/api/admin';
import { Badge } from '@/ui/Badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/ui/Dialog';
import { Skeleton } from '@/ui/Skeleton';
import { sourceBadgeLabel, submitterLabel, type CommunitySubmission } from './SubmissionRow';

export interface SubmissionPreviewModalProps {
    submission: CommunitySubmission | null;
    onClose: () => void;
}

export function SubmissionPreviewModal({
    submission,
    onClose,
}: SubmissionPreviewModalProps) {
    const [opp, setOpp] = useState<Opportunity | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [fetchError, setFetchError] = useState<string | null>(null);

    const opportunityId = submission?.opportunityId ?? null;

    useEffect(() => {
        if (!submission || !opportunityId) {
            setOpp(null);
            setFetchError(null);
            setIsLoading(false);
            return;
        }
        let cancelled = false;
        const fetchDetails = async () => {
            setIsLoading(true);
            setFetchError(null);
            try {
                // Same data access as AdminOpportunityPreviewModal (admin opportunity detail endpoint).
                const response = await adminApi.getOpportunity(opportunityId) as { opportunity: Opportunity };
                if (cancelled) return;
                if (response?.opportunity) {
                    setOpp(response.opportunity);
                } else {
                    throw new Error('Opportunity data not found');
                }
            } catch (err: unknown) {
                if (cancelled) return;
                setOpp(null);
                setFetchError(err instanceof Error ? err.message : 'Failed to load opportunity preview.');
            } finally {
                if (!cancelled) setIsLoading(false);
            }
        };
        void fetchDetails();
        return () => {
            cancelled = true;
        };
    }, [submission, opportunityId]);

    const sourceBadge = submission ? sourceBadgeLabel(submission.extractedData?.submittedVia) : null;
    const salaryText = opp
        ? (opp.stipend ||
            opp.salaryRange ||
            (opp.salaryMin != null || opp.salaryMax != null
                ? [opp.salaryMin ?? '', opp.salaryMax ?? ''].filter((v) => v !== '').join(' – ')
                : null) ||
            'Not specified')
        : null;
    const employmentText = opp
        ? [...(opp.employmentTypes ?? []), ...(opp.workMode ? [opp.workMode] : [])].join(', ') || 'Not specified'
        : null;
    const walkIn = opp?.walkInDetails ?? null;

    return (
        <Dialog open={submission !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
            {/* `max-h-4/5` is the token equivalent of the old `max-h-[85vh]`:
                the dialog stays inside the viewport and scrolls internally. */}
            <DialogContent className="max-h-4/5 max-w-2xl overflow-y-auto">
                {submission ? (
                    <div className="space-y-4">
                        <DialogHeader>
                            <DialogTitle>{submission.title}</DialogTitle>
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                {submission.company ? (
                                    <span className="text-xs font-semibold text-foreground">{submission.company}</span>
                                ) : null}
                                {sourceBadge ? (
                                    <Badge variant="muted" size="sm">
                                        {sourceBadge}
                                    </Badge>
                                ) : null}
                                <span className="text-xs text-muted-foreground">{submitterLabel(submission)}</span>
                            </div>
                        </DialogHeader>

                        {isLoading ? (
                            <div className="space-y-2" aria-hidden="true">
                                <Skeleton className="h-3 w-3/4" />
                                <Skeleton className="h-3 w-1/2" />
                                <Skeleton className="h-3 w-2/3" />
                            </div>
                        ) : opp ? (
                            <div className="space-y-4">
                                {opp.description ? (
                                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">{opp.description}</p>
                                ) : submission.description ? (
                                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">{submission.description}</p>
                                ) : null}
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                    <div className="rounded-xl border border-border bg-card p-3">
                                        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Locations</p>
                                        <p className="mt-1 text-xs font-semibold text-foreground">
                                            {(opp.locations ?? []).length > 0 ? (opp.locations ?? []).join(', ') : 'Not specified'}
                                        </p>
                                    </div>
                                    <div className="rounded-xl border border-border bg-card p-3">
                                        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Salary</p>
                                        <p className="mt-1 text-xs font-semibold text-foreground">{salaryText}</p>
                                    </div>
                                    <div className="rounded-xl border border-border bg-card p-3">
                                        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Employment</p>
                                        <p className="mt-1 text-xs font-semibold text-foreground">{employmentText}</p>
                                    </div>
                                    <div className="rounded-xl border border-border bg-card p-3">
                                        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Eligibility</p>
                                        <p className="mt-1 text-xs font-semibold text-foreground">
                                            {[
                                                (opp.allowedDegrees ?? []).length > 0 ? `Degrees: ${(opp.allowedDegrees ?? []).join(', ')}` : null,
                                                (opp.allowedPassoutYears ?? []).length > 0 ? `Batch: ${[...(opp.allowedPassoutYears ?? [])].sort().join(', ')}` : null,
                                                (opp.requiredSkills ?? []).length > 0 ? `Skills: ${(opp.requiredSkills ?? []).join(', ')}` : null,
                                            ].filter(Boolean).join(' · ') || 'Not specified'}
                                        </p>
                                    </div>
                                </div>
                                {walkIn ? (
                                    <div className="rounded-xl border border-border bg-card p-3">
                                        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Walk-in</p>
                                        <p className="mt-1 text-xs font-semibold text-foreground">
                                            {[
                                                (walkIn.dates ?? []).length > 0 ? (walkIn.dates ?? []).join(', ') : walkIn.dateRange ?? null,
                                                walkIn.timeRange ?? null,
                                            ].filter(Boolean).join(' · ') || 'Dates to be confirmed'}
                                        </p>
                                        {walkIn.venueAddress ? (
                                            <p className="mt-1 text-xs text-muted-foreground">{walkIn.venueAddress}</p>
                                        ) : null}
                                    </div>
                                ) : null}
                                <a
                                    href={opp.sourceLink ?? submission.sourceUrl}
                                    target="_blank"
                                    rel="noreferrer noopener"
                                    className="block truncate text-xs text-primary hover:underline"
                                >
                                    {opp.sourceLink ?? submission.sourceUrl}
                                </a>
                            </div>
                        ) : (
                            <div className="space-y-3">
                                {fetchError ? (
                                    <p className="rounded-lg bg-muted px-2 py-1 text-xs text-muted-foreground">
                                        Full draft unavailable ({fetchError}); showing submitted fields.
                                    </p>
                                ) : (
                                    <p className="rounded-lg bg-muted px-2 py-1 text-xs text-muted-foreground">
                                        Full draft unavailable for this submission; showing submitted fields.
                                    </p>
                                )}
                                {submission.company ? (
                                    <p className="text-xs font-semibold text-foreground">{submission.company}</p>
                                ) : null}
                                {submission.description ? (
                                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">{submission.description}</p>
                                ) : null}
                                <a
                                    href={submission.sourceUrl}
                                    target="_blank"
                                    rel="noreferrer noopener"
                                    className="block truncate text-xs text-primary hover:underline"
                                >
                                    {submission.sourceUrl}
                                </a>
                            </div>
                        )}
                    </div>
                ) : null}
            </DialogContent>
        </Dialog>
    );
}
