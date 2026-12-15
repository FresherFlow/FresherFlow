'use client';
/* eslint-disable shadcn/no-arbitrary-values, shadcn/no-unknown-classes, shadcn/no-restyle, shadcn/require-static-classes, shadcn/no-raw-colors */

import { Input } from '@/ui/Input';
import { FieldError, inputClass, labelClass, sectionHeadingClass } from './contributeSheetConstants';

export interface WalkInDriveDetailsProps {
    values: Record<string, string>;
    setValue: (key: string, value: string) => void;
    fieldErrors: Record<string, string>;
}

export function WalkInDriveDetails({ values, setValue, fieldErrors }: WalkInDriveDetailsProps) {
    return (
        <section aria-labelledby="cs-drive-heading" className="space-y-3 rounded-2xl border border-border p-4">
            <h3 id="cs-drive-heading" className={sectionHeadingClass}>
                Drive details
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                    <label htmlFor="cs-driveStartDate" className={labelClass}>
                        Start date <span className="text-destructive" aria-hidden="true">*</span>
                        <span className="sr-only">(required)</span>
                    </label>
                    <Input
                        id="cs-driveStartDate"
                        type="date"
                        required
                        value={values.driveStartDate ?? ''}
                        onChange={(e) => setValue('driveStartDate', e.target.value)}
                        aria-invalid={Boolean(fieldErrors.dateRange)}
                        aria-describedby={fieldErrors.dateRange ? 'cs-dateRange-error' : undefined}
                    />
                </div>
                <div className="space-y-1.5">
                    <label htmlFor="cs-driveEndDate" className={labelClass}>
                        End date
                    </label>
                    <Input
                        id="cs-driveEndDate"
                        type="date"
                        value={values.driveEndDate ?? ''}
                        onChange={(e) => setValue('driveEndDate', e.target.value)}
                        min={values.driveStartDate || undefined}
                        aria-invalid={Boolean(fieldErrors.dateRange)}
                        aria-describedby={fieldErrors.dateRange ? 'cs-dateRange-error' : undefined}
                    />
                </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                    <label htmlFor="cs-driveStartTime" className={labelClass}>
                        Start time
                    </label>
                    <Input
                        id="cs-driveStartTime"
                        type="time"
                        value={values.driveStartTime ?? ''}
                        onChange={(e) => setValue('driveStartTime', e.target.value)}
                        aria-invalid={Boolean(fieldErrors.timeRange)}
                        aria-describedby={fieldErrors.timeRange ? 'cs-timeRange-error' : undefined}
                    />
                </div>
                <div className="space-y-1.5">
                    <label htmlFor="cs-driveEndTime" className={labelClass}>
                        End time
                    </label>
                    <Input
                        id="cs-driveEndTime"
                        type="time"
                        value={values.driveEndTime ?? ''}
                        onChange={(e) => setValue('driveEndTime', e.target.value)}
                        aria-invalid={Boolean(fieldErrors.timeRange)}
                        aria-describedby={fieldErrors.timeRange ? 'cs-timeRange-error' : undefined}
                    />
                </div>
            </div>
            <FieldError id="cs-dateRange-error" message={fieldErrors.dateRange} />
            <FieldError id="cs-timeRange-error" message={fieldErrors.timeRange} />
            <div className="space-y-1.5">
                <label htmlFor="cs-venueAddress" className={labelClass}>
                    Venue address <span className="text-destructive" aria-hidden="true">*</span>
                    <span className="sr-only">(required)</span>
                </label>
                <textarea
                    id="cs-venueAddress"
                    rows={2}
                    required
                    value={values.venueAddress ?? ''}
                    onChange={(e) => setValue('venueAddress', e.target.value)}
                    placeholder="Full walk-in venue address…"
                    aria-invalid={Boolean(fieldErrors.venueAddress)}
                    aria-describedby={fieldErrors.venueAddress ? 'cs-venueAddress-error' : undefined}
                    className={inputClass}
                />
                <FieldError id="cs-venueAddress-error" message={fieldErrors.venueAddress} />
            </div>
        </section>
    );
}
