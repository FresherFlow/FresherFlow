'use client';
/* eslint-disable shadcn/no-arbitrary-values, shadcn/no-unknown-classes, shadcn/no-restyle, shadcn/require-static-classes, shadcn/no-raw-colors */

import { Badge } from '@/ui/Badge';
import { Button } from '@/ui/Button';

export type SubmitOutcome =
    | { kind: 'created'; slug: string }
    | { kind: 'existing'; slug: string }
    | { kind: 'iex' }
    | null;

export interface ContributeSheetOutcomeProps {
    outcome: Exclude<SubmitOutcome, null>;
    onDone: () => void;
}

export function ContributeSheetOutcome({ outcome, onDone }: ContributeSheetOutcomeProps) {
    return (
        <>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
                <div className="space-y-3 rounded-2xl border border-border bg-card p-5 text-left">
                    <Badge variant={outcome.kind === 'existing' ? 'success' : 'warning'}>
                        {outcome.kind === 'existing' ? 'Already listed' : 'Pending review'}
                    </Badge>
                    <h3 className="text-base font-bold text-foreground">
                        {outcome.kind === 'existing'
                            ? 'Looks like we already have this one'
                            : outcome.kind === 'iex'
                              ? 'Experience received'
                              : 'Submission received'}
                    </h3>
                    <p className="text-[13px] text-muted-foreground">
                        {outcome.kind === 'existing'
                            ? 'We folded your link into the existing listing.'
                            : 'It has not been published yet. It appears in listings only after a moderator approves it.'}
                    </p>
                    {outcome.kind === 'existing' ? (
                        <Button asChild variant="outline" className="w-full">
                            <a href={`/jobs/${outcome.slug}`}>View listing</a>
                        </Button>
                    ) : (
                        <p className="text-[13px] text-muted-foreground">
                            Your share appears under “Your contributions” with its review
                            status. The listing link unlocks once a moderator approves it.
                        </p>
                    )}
                </div>
            </div>
            <div className="shrink-0 border-t border-border bg-background px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4">
                <Button variant="secondary" className="w-full" onClick={onDone}>
                    Done
                </Button>
            </div>
        </>
    );
}
