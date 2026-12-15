'use client';
/* eslint-disable shadcn/no-arbitrary-values, shadcn/no-unknown-classes, shadcn/no-restyle, shadcn/require-static-classes, shadcn/no-raw-colors */

import { Button } from '@/ui/Button';
import type { ContributeType } from './ContributeSheet';

export interface ContributeSheetSubmitFooterProps {
    submitting: boolean;
    type: ContributeType;
}

export function ContributeSheetSubmitFooter({ submitting, type }: ContributeSheetSubmitFooterProps) {
    return (
        <div className="shrink-0 border-t border-border bg-background px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4">
            <Button type="submit" disabled={submitting} className="w-full">
                {submitting
                    ? 'Sharing…'
                    : type === 'INTERVIEW_EXPERIENCE'
                      ? 'Submit experience'
                      : 'Share for review'}
            </Button>
        </div>
    );
}
