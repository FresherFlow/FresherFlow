'use client';
/* eslint-disable shadcn/no-arbitrary-values, shadcn/no-unknown-classes, shadcn/no-restyle, shadcn/require-static-classes, shadcn/no-raw-colors */

import { Button } from '@/ui/Button';

export interface ContributeSheetDraftBannerProps {
    draftBanner: 'none' | 'offer' | 'restored';
    hasDraft: boolean;
    onRestore: () => void;
    onDiscard: () => void;
}

export function ContributeSheetDraftBanner({
    draftBanner,
    hasDraft,
    onRestore,
    onDiscard,
}: ContributeSheetDraftBannerProps) {
    return (
        <>
            {draftBanner === 'offer' && hasDraft ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2">
                    <p className="text-[13px] text-muted-foreground">Resume your draft?</p>
                    <div className="flex gap-2">
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={onDiscard}
                        >
                            Discard
                        </Button>
                        <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={onRestore}
                        >
                            Resume
                        </Button>
                    </div>
                </div>
            ) : null}
            {draftBanner === 'restored' ? (
                <p className="text-xs text-muted-foreground" role="status">
                    Draft restored.
                </p>
            ) : null}
        </>
    );
}
