'use client';
/* eslint-disable shadcn/no-arbitrary-values, shadcn/no-unknown-classes, shadcn/no-restyle, shadcn/require-static-classes, shadcn/no-raw-colors */

import { Input } from '@/ui/Input';
import { labelClass, sectionHeadingClass } from './contributeSheetConstants';

export interface ContributeSheetGuestNoticeProps {
    isGuest: boolean;
}

export function ContributeSheetGuestNotice({ isGuest }: ContributeSheetGuestNoticeProps) {
    if (!isGuest) return null;
    return (
        <p className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-[13px] text-muted-foreground">
            No account needed — guest posts are welcome. Sign in to track your
            submissions in history.
        </p>
    );
}

export interface ContributeSheetGuestDetailsProps {
    isGuest: boolean;
    values: Record<string, string>;
    setValue: (key: string, value: string) => void;
}

export function ContributeSheetGuestDetails({ isGuest, values, setValue }: ContributeSheetGuestDetailsProps) {
    if (!isGuest) return null;
    return (
        <section aria-label="Your details (optional)" className="space-y-3 rounded-2xl border border-border p-4">
            <p className={sectionHeadingClass}>Your details (optional)</p>
            <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                    <label htmlFor="cs-submitterName" className={labelClass}>
                        Your name
                    </label>
                    <Input
                        id="cs-submitterName"
                        type="text"
                        value={values.submitterName ?? ''}
                        onChange={(e) => setValue('submitterName', e.target.value)}
                        placeholder="Jane"
                    />
                </div>
                <div className="space-y-1.5">
                    <label htmlFor="cs-contact" className={labelClass}>
                        Contact
                    </label>
                    <Input
                        id="cs-contact"
                        type="text"
                        value={values.contact ?? ''}
                        onChange={(e) => setValue('contact', e.target.value)}
                        placeholder="email or handle"
                    />
                </div>
            </div>
        </section>
    );
}
