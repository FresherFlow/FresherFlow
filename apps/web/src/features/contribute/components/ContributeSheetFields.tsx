'use client';
/* eslint-disable shadcn/no-arbitrary-values, shadcn/no-unknown-classes, shadcn/no-restyle, shadcn/require-static-classes, shadcn/no-raw-colors */

import { useEffect, useMemo } from 'react';
import { Button } from '@/ui/Button';
import { Input } from '@/ui/Input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/Select';
import { SuggestInput } from '@/ui/SuggestInput';
import { csv, isValidHttpUrl, resolveDerivedTitle, resolveGuessedCompany } from './contributeSheetUtils';
import { FieldError, inputClass, labelClass, sectionHeadingClass, selectTriggerClass } from './contributeSheetConstants';

// ─── Optional grouped fields (shared by JOB + WALKIN, inside <details>) ──────

export function AdditionalDetails({
    values,
    setValue,
    fieldErrors,
    isInternship,
    setCsv,
    addedNew,
}: {
    values: Record<string, string>;
    setValue: (key: string, value: string) => void;
    fieldErrors: Record<string, string>;
    isInternship: boolean;
    setCsv: (key: string, next: string[], an: string[]) => void;
    addedNew: Record<string, string[]>;
}) {
    return (
        <details className="rounded-2xl border border-border">
            <summary className="cursor-pointer list-none px-4 py-3 text-[13px] font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 [&::-webkit-details-marker]:hidden">
                Additional details <span className="font-normal text-muted-foreground">— optional</span>
            </summary>
            <div className="space-y-4 border-t border-border p-4">
                <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                        <label htmlFor="cs-locations" className={labelClass}>
                            Locations
                        </label>
                        <SuggestInput
                            id="cs-locations"
                            kind="cities"
                            value={csv(values.locations ?? '')}
                            addedNew={addedNew.locations ?? []}
                            onChange={(next, an) => setCsv('locations', next, an)}
                            placeholder="Start typing a city…"
                        />
                    </div>
                    <div className="space-y-1.5">
                        <label htmlFor="cs-workMode" className={labelClass}>
                            Work mode
                        </label>
                        <Select
                            value={values.workMode || undefined}
                            onValueChange={(v) => setValue('workMode', v)}
                        >
                            <SelectTrigger id="cs-workMode" className={selectTriggerClass}>
                                <SelectValue placeholder="—" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="ONSITE">Onsite</SelectItem>
                                <SelectItem value="HYBRID">Hybrid</SelectItem>
                                <SelectItem value="REMOTE">Remote</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                </div>

                {/* Pay — one concept, one input set. Internships pay a monthly
                    stipend, jobs pay an annual salary range. The old free-text
                    "Salary range" box duplicated min/max, and the free-text
                    "Employment type" box duplicated the Type selector above,
                    so both are gone (payload sends null; moderator sets it). */}
                {isInternship ? (
                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                            <label htmlFor="cs-stipend" className={labelClass}>
                                Stipend
                            </label>
                            <Input
                                id="cs-stipend"
                                type="text"
                                value={values.stipend ?? ''}
                                onChange={(e) => setValue('stipend', e.target.value)}
                                placeholder="10k/month"
                            />
                        </div>
                    </div>
                ) : (
                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                            <label htmlFor="cs-salaryMin" className={labelClass}>
                                Min salary (₹/year)
                            </label>
                            <Input
                                id="cs-salaryMin"
                                type="number"
                                min={0}
                                value={values.salaryMin ?? ''}
                                onChange={(e) => setValue('salaryMin', e.target.value)}
                                placeholder="e.g. 300000"
                                aria-invalid={Boolean(fieldErrors.salaryMax)}
                                aria-describedby={fieldErrors.salaryMax ? 'cs-salaryMax-error' : undefined}
                            />
                        </div>
                        <div className="space-y-1.5">
                            <label htmlFor="cs-salaryMax" className={labelClass}>
                                Max salary (₹/year)
                            </label>
                            <Input
                                id="cs-salaryMax"
                                type="number"
                                min={0}
                                value={values.salaryMax ?? ''}
                                onChange={(e) => setValue('salaryMax', e.target.value)}
                                placeholder="e.g. 800000"
                                aria-invalid={Boolean(fieldErrors.salaryMax)}
                                aria-describedby={fieldErrors.salaryMax ? 'cs-salaryMax-error' : undefined}
                            />
                            <FieldError id="cs-salaryMax-error" message={fieldErrors.salaryMax} />
                        </div>
                    </div>
                )}

                <div className="space-y-1.5">
                    <label htmlFor="cs-jobFunction" className={labelClass}>
                        Job function
                    </label>
                    <Input
                        id="cs-jobFunction"
                        type="text"
                        value={values.jobFunction ?? ''}
                        onChange={(e) => setValue('jobFunction', e.target.value)}
                        placeholder="Engineering"
                    />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                        <label htmlFor="cs-experienceMin" className={labelClass}>
                            Experience min (yrs)
                        </label>
                        <Input
                            id="cs-experienceMin"
                            type="number"
                            min={0}
                            max={30}
                            step="0.5"
                            value={values.experienceMin ?? ''}
                            onChange={(e) => setValue('experienceMin', e.target.value)}
                            aria-invalid={Boolean(fieldErrors.experienceMin || fieldErrors.experienceMax)}
                            aria-describedby={
                                fieldErrors.experienceMin
                                    ? 'cs-experienceMin-error'
                                    : fieldErrors.experienceMax
                                      ? 'cs-experienceMax-error'
                                      : undefined
                            }
                        />
                        <FieldError id="cs-experienceMin-error" message={fieldErrors.experienceMin} />
                    </div>
                    <div className="space-y-1.5">
                        <label htmlFor="cs-experienceMax" className={labelClass}>
                            Experience max (yrs)
                        </label>
                        <Input
                            id="cs-experienceMax"
                            type="number"
                            min={0}
                            max={30}
                            step="0.5"
                            value={values.experienceMax ?? ''}
                            onChange={(e) => setValue('experienceMax', e.target.value)}
                            aria-invalid={Boolean(fieldErrors.experienceMin || fieldErrors.experienceMax)}
                            aria-describedby={
                                fieldErrors.experienceMax
                                    ? 'cs-experienceMax-error'
                                    : fieldErrors.experienceMin
                                      ? 'cs-experienceMin-error'
                                      : undefined
                            }
                        />
                        <FieldError id="cs-experienceMax-error" message={fieldErrors.experienceMax} />
                    </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                        <label htmlFor="cs-requiredSkills" className={labelClass}>
                            Skills
                        </label>
                        <SuggestInput
                            id="cs-requiredSkills"
                            kind="skills"
                            value={csv(values.requiredSkills ?? '')}
                            addedNew={addedNew.requiredSkills ?? []}
                            onChange={(next, an) => setCsv('requiredSkills', next, an)}
                            placeholder="Start typing a skill…"
                        />
                    </div>
                    <div className="space-y-1.5">
                        <label htmlFor="cs-tags" className={labelClass}>
                            Tags
                        </label>
                        <SuggestInput
                            id="cs-tags"
                            kind="tags"
                            value={csv(values.tags ?? '')}
                            addedNew={addedNew.tags ?? []}
                            onChange={(next, an) => setCsv('tags', next, an)}
                            placeholder="Start typing a tag…"
                        />
                    </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                        <label htmlFor="cs-allowedCourses" className={labelClass}>
                            Eligible courses
                        </label>
                        <SuggestInput
                            id="cs-allowedCourses"
                            kind="courses"
                            value={csv(values.allowedCourses ?? '')}
                            addedNew={addedNew.allowedCourses ?? []}
                            onChange={(next, an) => setCsv('allowedCourses', next, an)}
                            placeholder="Start typing a course…"
                        />
                    </div>
                    <div className="space-y-1.5">
                        <label htmlFor="cs-allowedPassoutYears" className={labelClass}>
                            Pass-out years (comma separated)
                        </label>
                        <Input
                            id="cs-allowedPassoutYears"
                            type="text"
                            value={values.allowedPassoutYears ?? ''}
                            onChange={(e) => setValue('allowedPassoutYears', e.target.value)}
                            placeholder="2024, 2025"
                            aria-invalid={Boolean(fieldErrors.allowedPassoutYears)}
                            aria-describedby={fieldErrors.allowedPassoutYears ? 'cs-allowedPassoutYears-error' : undefined}
                        />
                        <FieldError id="cs-allowedPassoutYears-error" message={fieldErrors.allowedPassoutYears} />
                    </div>
                </div>

                <div className="space-y-1.5">
                    <label htmlFor="cs-selectionProcess" className={labelClass}>
                        Selection process
                    </label>
                    <textarea
                        id="cs-selectionProcess"
                        rows={2}
                        value={values.selectionProcess ?? ''}
                        onChange={(e) => setValue('selectionProcess', e.target.value)}
                        placeholder="Aptitude > Technical > HR"
                        className={inputClass}
                    />
                </div>

                <div className="space-y-1.5">
                    <label htmlFor="cs-notesHighlights" className={labelClass}>
                        Notes / highlights
                    </label>
                    <textarea
                        id="cs-notesHighlights"
                        rows={2}
                        value={values.notesHighlights ?? ''}
                        onChange={(e) => setValue('notesHighlights', e.target.value)}
                        placeholder="Bond, training, shifts…"
                        className={inputClass}
                    />
                </div>

                <div className="space-y-1.5">
                    <label htmlFor="cs-expiresAt" className={labelClass}>
                        Apply by (date)
                    </label>
                    <Input
                        id="cs-expiresAt"
                        type="date"
                        value={values.expiresAt ?? ''}
                        onChange={(e) => setValue('expiresAt', e.target.value)}
                        aria-invalid={Boolean(fieldErrors.expiresAt)}
                        aria-describedby={fieldErrors.expiresAt ? 'cs-expiresAt-error' : undefined}
                    />
                    <FieldError id="cs-expiresAt-error" message={fieldErrors.expiresAt} />
                </div>
            </div>
        </details>
    );
}

// ─── Job / walk-in fields (shared form core, variant order differs) ──────────

export function JobFields({
    type,
    values,
    setValue,
    fieldErrors,
    setCsv,
    addedNew,
}: {
    type: 'JOB' | 'WALKIN';
    values: Record<string, string>;
    setValue: (key: string, value: string) => void;
    fieldErrors: Record<string, string>;
    setCsv: (key: string, next: string[], an: string[]) => void;
    addedNew: Record<string, string[]>;
}) {
    const isWalkIn = type === 'WALKIN';
    // Hostname → company suggestion (placeholder only, while company is
    // empty — never writes into the value, always overridable).
    const guessedCompany = useMemo(
        () => resolveGuessedCompany({ company: values.company, sourceUrl: values.sourceUrl }),
        [values.company, values.sourceUrl]
    );
    const sourceUrl = values.sourceUrl ?? '';
    const linkReady = isValidHttpUrl(sourceUrl);
    // Link-first: a valid official link derives the title (the submit API
    // requires one), so pasting a link is enough to share. Only fills an
    // empty title — never overwrites what the user typed.
    useEffect(() => {
        if (!linkReady) return;
        const derivedTitle = resolveDerivedTitle({ sourceUrl, title: values.title });
        if (derivedTitle !== null) {
            setValue('title', derivedTitle);
        }
    }, [linkReady, sourceUrl, values.title, setValue]);
    return (
        <div className="space-y-5">
            {/* Required first: official link + title */}
            <div className="space-y-4">
                <div className="space-y-1.5">
                    <label htmlFor="cs-sourceUrl" className={labelClass}>
                        Official job link <span className="text-destructive" aria-hidden="true">*</span>
                        <span className="sr-only">(required)</span>
                    </label>
                    <Input
                        id="cs-sourceUrl"
                        type="url"
                        autoFocus
                        inputMode="url"
                        autoComplete="url"
                        required
                        value={values.sourceUrl ?? ''}
                        onChange={(e) => setValue('sourceUrl', e.target.value)}
                        placeholder="https://careers.example.com/jobs/123"
                        aria-invalid={Boolean(fieldErrors.sourceUrl)}
                        aria-describedby={fieldErrors.sourceUrl ? 'cs-sourceUrl-error' : 'cs-sourceUrl-hint'}
                    />
                    <FieldError id="cs-sourceUrl-error" message={fieldErrors.sourceUrl} />
                    <p id="cs-sourceUrl-hint" className="text-xs text-muted-foreground">
                        The original posting — moderators verify from this link. Applying happens here too.
                    </p>
                </div>

                <div className="space-y-1.5">
                    <label htmlFor="cs-title" className={labelClass}>
                        Title <span className="text-destructive" aria-hidden="true">*</span>
                        <span className="sr-only">(required)</span>
                    </label>
                    <Input
                        id="cs-title"
                        type="text"
                        required
                        autoComplete="organization-title"
                        value={values.title ?? ''}
                        onChange={(e) => setValue('title', e.target.value)}
                        placeholder="Software Engineer"
                        aria-invalid={Boolean(fieldErrors.title)}
                        aria-describedby={fieldErrors.title ? 'cs-title-error' : undefined}
                    />
                    <FieldError id="cs-title-error" message={fieldErrors.title} />
                </div>
            </div>

            {/* Progressive disclosure: everything past link + title waits
                until a valid link is present, so the sheet opens as one
                field instead of the whole form. Values entered earlier stay
                in state/draft if the link is cleared. */}
            {!linkReady ? (
                <p className="text-xs text-muted-foreground">
                    Paste a valid official link above and the remaining fields will appear here.
                </p>
            ) : (
            <>
            {/* Walk-in only: dedicated drive details ABOVE general metadata.
                Pickers write driveStartDate/driveEndDate/driveStartTime/
                driveEndTime keys; the submit payload derives the dateRange /
                timeRange free-text strings from them (API contract unchanged),
                falling back to any legacy dateRange/timeRange text so old
                drafts and resubmits still work. */}
            {isWalkIn ? (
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
            ) : null}

            {/* General metadata: company/apply/type row, then full-width description */}
            <div className="space-y-4">
                <div className={`grid gap-4 ${isWalkIn ? '' : 'sm:grid-cols-2'}`}>
                    <div className="space-y-1.5">
                        <label htmlFor="cs-company" className={labelClass}>
                            Company <span className="font-normal text-muted-foreground">(optional)</span>
                        </label>
                        <SuggestInput
                            id="cs-company"
                            kind="companies"
                            mode="single"
                            value={csv(values.company ?? '').slice(0, 1)}
                            addedNew={addedNew.company ?? []}
                            onChange={(next, an) => setCsv('company', next, an)}
                            placeholder={
                                guessedCompany
                                    ? `e.g. ${guessedCompany} (from the link)`
                                    : 'Start typing a company…'
                            }
                        />
                    </div>
                    {isWalkIn ? null : (
                        <div className="space-y-1.5">
                            <label htmlFor="cs-type" className={labelClass}>
                                Type <span className="font-normal text-muted-foreground">(optional)</span>
                            </label>
                            <Select
                                value={values.oppType ?? 'JOB'}
                                onValueChange={(v) => setValue('oppType', v)}
                            >
                                <SelectTrigger id="cs-type" className={selectTriggerClass}>
                                    <SelectValue placeholder="Select type" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="JOB">Job</SelectItem>
                                    <SelectItem value="INTERNSHIP">Internship</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    )}
                </div>

                <div className="space-y-1.5">
                    <label htmlFor="cs-description" className={labelClass}>
                        Description <span className="font-normal text-muted-foreground">(optional)</span>
                    </label>
                    <textarea
                        id="cs-description"
                        rows={5}
                        value={values.description ?? ''}
                        onChange={(e) => setValue('description', e.target.value)}
                        placeholder="Role, eligibility, how to apply…"
                        className={inputClass}
                    />
                    <p className="text-xs text-muted-foreground">
                        Supports line breaks, bullet lines like - Requirement, and bold
                        headings like **Responsibilities**.
                    </p>
                </div>
            </div>

            <AdditionalDetails
                values={values}
                setValue={setValue}
                fieldErrors={fieldErrors}
                isInternship={type === 'JOB' && (values.oppType ?? 'JOB') === 'INTERNSHIP'}
                setCsv={setCsv}
                addedNew={addedNew}
            />
            </>
            )}
        </div>
    );
}

// ─── Interview experience fields ─────────────────────────────────────────────

export function InterviewFields({
    values,
    setValue,
    rounds,
    setRounds,
    fieldErrors,
}: {
    values: Record<string, string>;
    setValue: (key: string, value: string) => void;
    rounds: Array<{ name: string; questions: string }>;
    setRounds: React.Dispatch<React.SetStateAction<Array<{ name: string; questions: string }>>>;
    fieldErrors: Record<string, string>;
}) {
    const addRound = () => setRounds((prev) => [...prev, { name: '', questions: '' }]);
    const updateRound = (idx: number, field: 'name' | 'questions', value: string) =>
        setRounds((prev) => prev.map((r, i) => (i === idx ? { ...r, [field]: value } : r)));
    const removeRound = (idx: number) => setRounds((prev) => prev.filter((_, i) => i !== idx));

    return (
        <div className="space-y-5">
            {/* 1) Job listing reference + role */}
            <div className="space-y-4">
                <div className="space-y-1.5">
                    <label htmlFor="cs-iex-opp" className={labelClass}>
                        Job link on FresherFlow <span className="text-destructive" aria-hidden="true">*</span>
                        <span className="sr-only">(required)</span>
                    </label>
                    <Input
                        id="cs-iex-opp"
                        type="text"
                        autoFocus
                        inputMode="url"
                        autoComplete="url"
                        required
                        value={values.opportunitySlug ?? ''}
                        onChange={(e) => setValue('opportunitySlug', e.target.value)}
                        placeholder="Paste the /jobs/… link or slug"
                        aria-invalid={Boolean(fieldErrors.opportunitySlug)}
                        aria-describedby={fieldErrors.opportunitySlug ? 'cs-iex-opp-error' : 'cs-iex-opp-hint'}
                    />
                    <FieldError id="cs-iex-opp-error" message={fieldErrors.opportunitySlug} />
                    <p id="cs-iex-opp-hint" className="text-xs text-muted-foreground">
                        Experiences attach to a job listing, so others find them in context.
                    </p>
                </div>

                <div className="space-y-1.5">
                    <label htmlFor="cs-iex-role" className={labelClass}>
                        Role <span className="text-destructive" aria-hidden="true">*</span>
                        <span className="sr-only">(required)</span>
                    </label>
                    <Input
                        id="cs-iex-role"
                        type="text"
                        required
                        autoComplete="organization-title"
                        value={values.iexRole ?? ''}
                        onChange={(e) => setValue('iexRole', e.target.value)}
                        placeholder="e.g. Software Engineer"
                        aria-invalid={Boolean(fieldErrors.iexRole)}
                        aria-describedby={fieldErrors.iexRole ? 'cs-iex-role-error' : undefined}
                    />
                    <FieldError id="cs-iex-role-error" message={fieldErrors.iexRole} />
                </div>
            </div>

            {/* 2) Batch / difficulty / result */}
            <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                    <label htmlFor="cs-iex-batch" className={labelClass}>
                        Batch
                    </label>
                    <Input
                        id="cs-iex-batch"
                        type="number"
                        value={values.iexBatch ?? ''}
                        onChange={(e) => setValue('iexBatch', e.target.value)}
                        placeholder="e.g. 2026"
                        aria-invalid={Boolean(fieldErrors.iexBatch)}
                        aria-describedby={fieldErrors.iexBatch ? 'cs-iex-batch-error' : undefined}
                    />
                    <FieldError id="cs-iex-batch-error" message={fieldErrors.iexBatch} />
                </div>
                <div className="space-y-1.5">
                    <label htmlFor="cs-iex-difficulty" className={labelClass}>
                        Difficulty
                    </label>
                    <Select
                        value={values.iexDifficulty || undefined}
                        onValueChange={(v) => setValue('iexDifficulty', v)}
                    >
                        <SelectTrigger id="cs-iex-difficulty" className={selectTriggerClass}>
                            <SelectValue placeholder="Select" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="EASY">Easy</SelectItem>
                            <SelectItem value="MEDIUM">Medium</SelectItem>
                            <SelectItem value="HARD">Hard</SelectItem>
                            <SelectItem value="VERY_HARD">Very Hard</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
                <div className="space-y-1.5">
                    <label htmlFor="cs-iex-result" className={labelClass}>
                        Result
                    </label>
                    <Select
                        value={values.iexResult || undefined}
                        onValueChange={(v) => setValue('iexResult', v)}
                    >
                        <SelectTrigger id="cs-iex-result" className={selectTriggerClass}>
                            <SelectValue placeholder="Select" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="SELECTED">Selected</SelectItem>
                            <SelectItem value="REJECTED">Rejected</SelectItem>
                            <SelectItem value="WAITING">Waiting</SelectItem>
                            <SelectItem value="WITHDRAWN">Withdrawn</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
            </div>

            {/* 3) Rounds — compact numbered sections */}
            <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                    <span id="cs-iex-rounds-label" className={sectionHeadingClass}>
                        Rounds <span className="text-destructive" aria-hidden="true">*</span>
                    </span>
                    <Button type="button" variant="ghost" size="sm" onClick={addRound}>
                        + Add round
                    </Button>
                </div>
                <div role="group" aria-labelledby="cs-iex-rounds-label" className="space-y-2">
                    {rounds.map((round, idx) => {
                        const nameId = `cs-iex-round-${idx}-name`;
                        const questionsId = `cs-iex-round-${idx}-questions`;
                        return (
                            <div key={idx} className="space-y-2 rounded-xl border border-border p-3">
                                <div className="flex items-center justify-between gap-2">
                                    <label htmlFor={nameId} className="text-[13px] font-semibold text-foreground">
                                        Round {idx + 1}
                                    </label>
                                    {rounds.length > 1 ? (
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="xs"
                                            onClick={() => removeRound(idx)}
                                            aria-label={`Remove round ${idx + 1}`}
                                        >
                                            Remove
                                        </Button>
                                    ) : null}
                                </div>
                                <Input
                                    id={nameId}
                                    type="text"
                                    value={round.name}
                                    onChange={(e) => updateRound(idx, 'name', e.target.value)}
                                    placeholder="Round name — e.g. Online Assessment"
                                />
                                <label htmlFor={questionsId} className="sr-only">
                                    Questions asked in round {idx + 1}
                                </label>
                                <textarea
                                    id={questionsId}
                                    value={round.questions}
                                    onChange={(e) => updateRound(idx, 'questions', e.target.value)}
                                    rows={2}
                                    placeholder="Questions asked (one per line)"
                                    className={inputClass}
                                />
                            </div>
                        );
                    })}
                </div>
                <FieldError id="cs-iex-rounds-error" message={fieldErrors.rounds} />
            </div>

            {/* 4) Overall notes */}
            <div className="space-y-1.5">
                <label htmlFor="cs-iex-notes" className={labelClass}>
                    Overall notes
                </label>
                <textarea
                    id="cs-iex-notes"
                    value={values.iexNotes ?? ''}
                    onChange={(e) => setValue('iexNotes', e.target.value)}
                    rows={3}
                    placeholder="Any tips or overall experience…"
                    className={inputClass}
                />
            </div>
        </div>
    );
}
