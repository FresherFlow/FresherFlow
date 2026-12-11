'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ContributeSheet, type ContributeType } from './ContributeSheet';
import { ContributionHistory, type ContributionStats } from './ContributionHistory';
import { communityApi } from '@/features/contribute/api/contributions';
import { deriveTitleFromUrl, guessCompanyFromUrl, isValidHttpUrl } from './contributeSheetUtils';
import { Button } from '@/ui/Button';
import { Input } from '@/ui/Input';
import { Badge } from '@/ui/Badge';

// The page is link-first by design: paste the official link, tap Share, done.
// A moderator verifies the link and fills in the details before anything
// goes live (the submit API already treats link shares as sparse drafts),
// so the contributor never has to write a posting from scratch. The full
// manual form lives one tap away in the sheet ("Add all details"), where
// fields appear progressively after the link. History is behind its own
// button too — loading every past submission on every visit was a dump
// users had to scroll past to do the one job they came for.

function typeFromParam(value: string | null): ContributeType | null {
    switch (value) {
        case 'JOB':
        case 'WALKIN':
            return value;
        case 'IEX':
        case 'INTERVIEW_EXPERIENCE':
            return 'INTERVIEW_EXPERIENCE';
        default:
            return null;
    }
}

type QuickOutcome = { kind: 'created'; slug: string } | { kind: 'existing'; slug: string };

export function ContributeHub() {
    const searchParams = useSearchParams();
    const [sheetOpen, setSheetOpen] = useState(false);
    const [sheetType, setSheetType] = useState<ContributeType | null>(null);
    const [refreshKey, setRefreshKey] = useState(0);
    const [historyOpen, setHistoryOpen] = useState(false);
    const [quickUrl, setQuickUrl] = useState('');
    const [quickSubmitting, setQuickSubmitting] = useState(false);
    const [quickError, setQuickError] = useState<string | null>(null);
    const [quickOutcome, setQuickOutcome] = useState<QuickOutcome | null>(null);
    const quickSubmittingRef = useRef(false);
    // Optimistic composer entry: set on submit alongside `refreshKey` so the
    // history shows a Pending card while the refetch lands. The sheet's
    // `onSubmitted` carries no title, so this is a generic label derived from
    // the opened type — never a fabricated job title. Cleared on the next
    // history load via `handleStatsChange` (and dropped in-history when `rows`
    // refreshes, so a fast refetch never duplicates).
    const [justSubmitted, setJustSubmitted] = useState<{ title: string; kind: string } | null>(null);
    // Summary counts come from the history's loaded rows via `onStatsChange`
    // — never hardcoded. Null until the first callback fires (history opens
    // on demand now, so this stays null until then).
    const [stats, setStats] = useState<ContributionStats | null>(null);

    const openSheet = useCallback((type: ContributeType) => {
        setSheetType(type);
        setSheetOpen(true);
    }, []);

    // Deep link: /contribute?type=JOB opens the sheet preselected, without the
    // page navigating anywhere. The resubmit link from history lands here too
    // (/contribute?type=JOB&source=<url>); `source` is preserved below and
    // passed through as the sheet's prefill.
    useEffect(() => {
        const type = typeFromParam(searchParams.get('type'));
        if (type) {
            openSheet(type);
        }
    }, [searchParams, openSheet]);

    // Guarded so a repeated identical callback never re-renders the hub.
    // Also clears the optimistic entry: stats arrive only after `rows`
    // refreshes, which is exactly when the real row (or its absence) is known.
    const handleStatsChange = useCallback((next: ContributionStats) => {
        setStats((prev) =>
            prev !== null &&
            prev.pending === next.pending &&
            prev.live === next.live &&
            prev.needsAttention === next.needsAttention
                ? prev
                : next,
        );
        setJustSubmitted(null);
    }, []);

    const handleSubmitted = useCallback(() => {
        setRefreshKey((k) => k + 1);
        setJustSubmitted({
            title: 'Your recent submission',
            kind: sheetType === 'INTERVIEW_EXPERIENCE' ? 'Interview' : 'Job',
        });
    }, [sheetType]);

    // The one-field share: same sparse payload the sheet sends for a bare
    // link (title derived from the URL because the API requires one; the
    // moderator can correct it in review). No other fields are asked for.
    const handleQuickSubmit = async (event: React.FormEvent) => {
        event.preventDefault();
        const sourceUrl = quickUrl.trim();
        if (quickSubmittingRef.current) return;
        if (!sourceUrl || !isValidHttpUrl(sourceUrl)) {
            setQuickError('Paste a valid link starting with https://');
            setQuickOutcome(null);
            return;
        }
        quickSubmittingRef.current = true;
        setQuickSubmitting(true);
        setQuickError(null);
        setQuickOutcome(null);
        try {
            const res = await communityApi.submitJob({
                sourceUrl,
                applyUrl: undefined,
                title: deriveTitleFromUrl(sourceUrl),
                company: guessCompanyFromUrl(sourceUrl) || undefined,
                description: undefined,
                workMode: null,
                salaryRange: null,
                salaryMin: null,
                salaryMax: null,
                stipend: null,
                experienceMin: null,
                experienceMax: null,
                jobFunction: null,
                selectionProcess: null,
                notesHighlights: null,
                expiresAt: null,
                dateRange: null,
                timeRange: null,
                venueAddress: null,
                submitterName: null,
                contact: null,
            });
            setQuickOutcome(res.existing ? { kind: 'existing', slug: res.slug } : { kind: 'created', slug: res.slug });
            setQuickUrl('');
            handleSubmitted();
        } catch (e) {
            setQuickError(e instanceof Error ? e.message : 'Could not share this link. Try again.');
        } finally {
            quickSubmittingRef.current = false;
            setQuickSubmitting(false);
        }
    };

    const prefillSourceUrl = searchParams.get('source');

    return (
        <div className="space-y-8">
            <section
                aria-label="Share a job by link"
                className="space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-5"
            >
                <div className="space-y-1">
                    <h2 className="text-lg font-semibold text-foreground">Share a job link</h2>
                    <p className="text-sm text-muted-foreground">
                        Paste the official link and tap Share — that&apos;s it. A moderator verifies
                        it and fills in the details before it goes live.
                    </p>
                </div>

                <form
                    noValidate
                    onSubmit={handleQuickSubmit}
                    className="flex flex-col gap-2 sm:flex-row"
                    aria-describedby={quickError ? 'contribute-quick-error' : 'contribute-quick-hint'}
                >
                    <Input
                        type="url"
                        inputMode="url"
                        autoComplete="url"
                        enterKeyHint="go"
                        value={quickUrl}
                        onChange={(e) => {
                            setQuickUrl(e.target.value);
                            if (quickError) setQuickError(null);
                        }}
                        placeholder="https://careers.company.com/jobs/123"
                        aria-label="Official job link"
                        aria-invalid={Boolean(quickError)}
                        aria-describedby={quickError ? 'contribute-quick-error' : 'contribute-quick-hint'}
                        className="flex-1"
                    />
                    <Button type="submit" disabled={quickSubmitting} size="ctaCompact">
                        {quickSubmitting ? 'Sharing…' : 'Share job'}
                    </Button>
                </form>

                {quickError ? (
                    <p id="contribute-quick-error" role="alert" className="text-meta font-medium text-destructive">
                        {quickError}
                    </p>
                ) : (
                    <p id="contribute-quick-hint" className="text-xs text-muted-foreground">
                        Takes a few seconds · No account needed
                    </p>
                )}

                {quickOutcome ? (
                    <div className="space-y-3 rounded-xl border border-border bg-background p-4">
                        <Badge variant={quickOutcome.kind === 'existing' ? 'success' : 'warning'}>
                            {quickOutcome.kind === 'existing' ? 'Already listed' : 'Pending review'}
                        </Badge>
                        <p className="text-meta text-muted-foreground">
                            {quickOutcome.kind === 'existing'
                                ? 'We already have this one — your link was folded into the existing listing.'
                                : 'Received. It is not published yet; a moderator reviews it before it goes live. You can track it in your history.'}
                        </p>
                        <div className="flex flex-wrap gap-2">
                            {quickOutcome.kind === 'existing' ? (
                                <Button asChild variant="outline" size="sm">
                                    <a href={`/jobs/${quickOutcome.slug}`}>View listing</a>
                                </Button>
                            ) : null}
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                    setQuickOutcome(null);
                                    setHistoryOpen(true);
                                }}
                            >
                                View history
                            </Button>
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => setQuickOutcome(null)}
                            >
                                Share another
                            </Button>
                        </div>
                    </div>
                ) : null}

                <div className="flex flex-wrap gap-2 pt-1">
                    <Button type="button" variant="outline" size="sm" onClick={() => openSheet('WALKIN')}>
                        Walk-in drive
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => openSheet('JOB')}>
                        Add all details
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => openSheet('INTERVIEW_EXPERIENCE')}>
                        Interview experience
                    </Button>
                </div>
            </section>

            <section className="space-y-3" aria-label="Your submissions">
                <div className="flex items-center justify-between gap-3">
                    <h2 className="text-xl font-semibold text-foreground">Your submissions</h2>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-expanded={historyOpen}
                        aria-controls="contribute-history"
                        onClick={() => setHistoryOpen((open) => !open)}
                    >
                        {historyOpen ? 'Hide history' : 'View history'}
                    </Button>
                </div>
                {!historyOpen && stats !== null && stats.needsAttention > 0 ? (
                    <p className="text-meta font-medium text-destructive">
                        {stats.needsAttention} submission{stats.needsAttention === 1 ? ' needs' : 's need'} attention — open history to fix.
                    </p>
                ) : null}
                {historyOpen ? (
                    <div id="contribute-history">
                        <ContributionHistory
                            onContribute={() => openSheet('JOB')}
                            refreshKey={refreshKey}
                            onStatsChange={handleStatsChange}
                            justSubmitted={justSubmitted}
                        />
                    </div>
                ) : null}
            </section>

            <ContributeSheet
                open={sheetOpen}
                onOpenChange={setSheetOpen}
                initialType={sheetType}
                prefillSourceUrl={prefillSourceUrl}
                onSubmitted={handleSubmitted}
            />
        </div>
    );
}