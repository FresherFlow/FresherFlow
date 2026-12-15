import { useRef, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import { communityApi } from '@/features/contribute/api/contributions';
import type { ContributeType } from './ContributeSheet';
import type { SubmitOutcome } from './ContributeSheetOutcome';
import {
    buildInterviewExperiencePayload,
    buildSubmissionPayload,
    extractOpportunitySlug,
    isValidHttpUrl,
    scrollToFirstError,
    todayLocalISO,
} from './contributeSheetUtils';

// Submit orchestration extracted verbatim from ContributeSheet: the
// validation gates, payload builders, communityApi calls, and the
// submitting/error/outcome state transitions (plus the submittingRef guard).
// The sheet keeps errorRef (it belongs to the rendered tree), the
// error-scroll effect, and JSX wiring; the lifecycle hook calls the returned
// setError/setOutcome from the per-open reset effect exactly as before
// (wasOpenRef moved into that hook).
// The payload the sheet memoized for rendering is computed here at submit
// time from the same values/type, which yields the identical object.

export interface UseContributeSheetSubmitArgs {
    type: ContributeType | null;
    values: Record<string, string>;
    rounds: Array<{ name: string; questions: string }>;
    setFieldErrors: Dispatch<SetStateAction<Record<string, string>>>;
    clearDraft: () => void;
    onSubmitted?: () => void;
}

export function useContributeSheetSubmit({
    type,
    values,
    rounds,
    setFieldErrors,
    clearDraft,
    onSubmitted,
}: UseContributeSheetSubmitArgs) {
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [outcome, setOutcome] = useState<SubmitOutcome>(null);

    const submittingRef = useRef(false);

    const handleSubmit = async (event: FormEvent) => {
        event.preventDefault();
        if (!type || submittingRef.current) return;
        submittingRef.current = true;
        setSubmitting(true);
        setError(null);
        setFieldErrors({});

        const payload = buildSubmissionPayload(values, type);

        try {
            if (type !== 'INTERVIEW_EXPERIENCE') {
                const missing: Record<string, string> = {};
                if (!payload.sourceUrl) missing.sourceUrl = 'Paste the official link for this opening.';
                else if (!isValidHttpUrl(payload.sourceUrl))
                    missing.sourceUrl = 'Enter a valid link starting with http(s)://.';
                if (!payload.title) missing.title = 'Add a title for this opening.';
                if (type === 'WALKIN') {
                    if (!payload.dateRange) missing.dateRange = 'Add the drive dates.';
                    if (!payload.venueAddress) missing.venueAddress = 'Add the venue address.';
                }
                // API string limits (validation.ts: dateRange/timeRange max 120,
                // venueAddress max 2000) — payload keys unchanged.
                if (payload.dateRange && payload.dateRange.length > 120)
                    missing.dateRange = 'Drive dates must be under 120 characters.';
                if (payload.timeRange && payload.timeRange.length > 120)
                    missing.timeRange = 'Drive time must be under 120 characters.';
                if (payload.venueAddress && payload.venueAddress.length > 2000)
                    missing.venueAddress = 'Venue address must be under 2000 characters.';
                const expiresRaw = (values.expiresAt ?? '').trim();
                if (expiresRaw && expiresRaw < todayLocalISO())
                    missing.expiresAt = 'Apply-by date cannot be in the past.';
                const expMinRaw = (values.experienceMin ?? '').trim();
                const expMaxRaw = (values.experienceMax ?? '').trim();
                const expMin = expMinRaw === '' ? null : Number(expMinRaw);
                const expMax = expMaxRaw === '' ? null : Number(expMaxRaw);
                if (expMinRaw !== '' && !Number.isFinite(expMin))
                    missing.experienceMin = 'Enter experience in years.';
                else if (expMaxRaw !== '' && !Number.isFinite(expMax))
                    missing.experienceMax = 'Enter experience in years.';
                else if (expMin !== null && expMax !== null && expMin > expMax)
                    missing.experienceMax = 'Experience min cannot be greater than max.';
                if (payload.salaryMin !== null && payload.salaryMax !== null && payload.salaryMin > payload.salaryMax) {
                    missing.salaryMax = 'Salary min cannot be greater than max.';
                }
                const passoutTokens = (values.allowedPassoutYears ?? '')
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean);
                if (
                    passoutTokens.some(
                        (t) => !/^\d{4}$/.test(t) || Number(t) < 1990 || Number(t) > 2100
                    )
                )
                    missing.allowedPassoutYears = 'Use years like 2024, 2025 (1990–2100).';
                if (Object.keys(missing).length > 0) {
                    setFieldErrors(missing);
                    const keys = Object.keys(missing);
                    setError(
                        !payload.sourceUrl || !payload.title
                            ? 'A job link and a title are required.'
                            : type === 'WALKIN' && (!payload.dateRange || !payload.venueAddress)
                              ? 'Drive dates and venue address are required.'
                              : keys.length === 1
                                ? missing[keys[0]]
                                : 'Fix the highlighted fields and try again.'
                    );
                    scrollToFirstError(missing);
                    return;
                }
            } else {
                const { slug, error: slugError } = extractOpportunitySlug(values.opportunitySlug ?? '');
                if (slugError) {
                    setFieldErrors({ opportunitySlug: slugError });
                    setError(slugError);
                    scrollToFirstError({ opportunitySlug: slugError });
                    return;
                }
                if (!slug || !(values.iexRole ?? '').trim()) {
                    const iexMissing = {
                        ...(!slug ? { opportunitySlug: 'Paste the /jobs/ link this experience belongs to.' } : {}),
                        ...(!(values.iexRole ?? '').trim() ? { iexRole: 'Add the role you interviewed for.' } : {}),
                    };
                    setFieldErrors(iexMissing);
                    setError('The job link and role are required.');
                    scrollToFirstError(iexMissing);
                    return;
                }
                if (slug.length > 200) {
                    setFieldErrors({ opportunitySlug: 'Job link is too long.' });
                    setError('Job link is too long.');
                    scrollToFirstError({ opportunitySlug: 'Job link is too long.' });
                    return;
                }
                const batchRaw = (values.iexBatch ?? '').trim();
                if (batchRaw && (!/^\d{4}$/.test(batchRaw) || Number(batchRaw) < 1990 || Number(batchRaw) > 2100)) {
                    setFieldErrors({ iexBatch: 'Use a batch year like 2026 (1990–2100).' });
                    setError('Use a batch year like 2026 (1990–2100).');
                    scrollToFirstError({ iexBatch: 'Use a batch year like 2026 (1990–2100).' });
                    return;
                }
                if (rounds.length === 0 || !rounds[0].name.trim()) {
                    setFieldErrors({ rounds: 'Add at least one round with a name.' });
                    setError('At least one round is required.');
                    scrollToFirstError({ rounds: 'Add at least one round with a name.' });
                    return;
                }
            }

            if (type === 'INTERVIEW_EXPERIENCE') {
                await communityApi.createInterviewExperience(
                    buildInterviewExperiencePayload(values, rounds),
                );
                setOutcome({ kind: 'iex' });
            } else {
                const res = await communityApi.submitJob(payload);
                setOutcome(
                    res.existing
                        ? { kind: 'existing', slug: res.slug }
                        : { kind: 'created', slug: res.slug }
                );
            }
            if (type) clearDraft();
            // Refresh history: the hub bumps `refreshKey` from this callback.
            onSubmitted?.();
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not submit this. Try again.');
        } finally {
            submittingRef.current = false;
            setSubmitting(false);
        }
    };

    return {
        submitting,
        error,
        setError,
        outcome,
        setOutcome,
        handleSubmit,
    };
}
