// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContributeType } from './ContributeSheet';
import { useContributeSheetSubmit } from './useContributeSheetSubmit';

/**
 * Characterization tests for the submit orchestration extracted verbatim
 * from ContributeSheet.handleSubmit: validation gates, payload builders,
 * communityApi calls, submitting/error/outcome transitions, and the
 * clearDraft + onSubmitted success callbacks.
 */

const apiMocks = vi.hoisted(() => ({
    submitJob: vi.fn(),
    createInterviewExperience: vi.fn(),
}));
vi.mock('@/features/contribute/api/contributions', () => ({
    communityApi: apiMocks,
}));

type Rounds = Array<{ name: string; questions: string }>;

function fakeEvent() {
    return { preventDefault: vi.fn() } as unknown as React.FormEvent;
}

function setup(props: {
    type: ContributeType | null;
    values: Record<string, string>;
    rounds?: Rounds;
}) {
    const clearDraft = vi.fn();
    const onSubmitted = vi.fn();
    const view = renderHook(
        ({ type, values, rounds }: { type: ContributeType | null; values: Record<string, string>; rounds: Rounds }) => {
            const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
            const submit = useContributeSheetSubmit({
                type,
                values,
                rounds,
                setFieldErrors,
                clearDraft,
                onSubmitted,
            });
            return { ...submit, fieldErrors };
        },
        {
            initialProps: {
                type: props.type,
                values: props.values,
                rounds: props.rounds ?? [{ name: 'Online Assessment', questions: '' }],
            },
        },
    );
    return { ...view, clearDraft, onSubmitted };
}

beforeEach(() => {
    apiMocks.submitJob.mockReset();
    apiMocks.createInterviewExperience.mockReset();
    apiMocks.submitJob.mockResolvedValue({ existing: false, slug: 'acme-swe-2026' });
    apiMocks.createInterviewExperience.mockResolvedValue({});
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe('useContributeSheetSubmit', () => {
    it('starts idle: not submitting, no error, no outcome', () => {
        const { result } = setup({ type: 'JOB', values: {} });

        expect(result.current.submitting).toBe(false);
        expect(result.current.error).toBeNull();
        expect(result.current.outcome).toBeNull();
        expect(result.current.fieldErrors).toEqual({});
    });

    it('happy-path JOB submit: posts the submission payload, created outcome, clears draft, fires onSubmitted', async () => {
        const { result, clearDraft, onSubmitted } = setup({
            type: 'JOB',
            values: {
                sourceUrl: 'https://careers.acme.com/jobs/software-development-engineer',
                title: 'Software Development Engineer',
                company: 'Acme',
            },
        });
        const event = fakeEvent();

        await act(async () => {
            await result.current.handleSubmit(event);
        });

        expect(event.preventDefault).toHaveBeenCalledTimes(1);
        expect(apiMocks.submitJob).toHaveBeenCalledTimes(1);
        expect(apiMocks.submitJob).toHaveBeenCalledWith(
            expect.objectContaining({
                sourceUrl: 'https://careers.acme.com/jobs/software-development-engineer',
                title: 'Software Development Engineer',
                company: 'Acme',
                category: 'EMPLOYMENT',
                recruitmentMethod: 'REGULAR',
            }),
        );
        expect(apiMocks.createInterviewExperience).not.toHaveBeenCalled();
        expect(result.current.outcome).toEqual({ kind: 'created', slug: 'acme-swe-2026' });
        expect(result.current.error).toBeNull();
        expect(result.current.fieldErrors).toEqual({});
        expect(result.current.submitting).toBe(false);
        expect(clearDraft).toHaveBeenCalledTimes(1);
        expect(onSubmitted).toHaveBeenCalledTimes(1);
    });

    it('JOB submit resolving existing yields the existing outcome (as implemented)', async () => {
        apiMocks.submitJob.mockResolvedValue({ existing: true, slug: 'acme-swe-2026' });
        const { result, clearDraft, onSubmitted } = setup({
            type: 'JOB',
            values: { sourceUrl: 'https://careers.acme.com/jobs/x', title: 'Engineer' },
        });

        await act(async () => {
            await result.current.handleSubmit(fakeEvent());
        });

        expect(result.current.outcome).toEqual({ kind: 'existing', slug: 'acme-swe-2026' });
        expect(result.current.submitting).toBe(false);
        expect(clearDraft).toHaveBeenCalledTimes(1);
        expect(onSubmitted).toHaveBeenCalledTimes(1);
    });

    it('validation failure (empty JOB): no API call, field errors and summary error set as implemented', async () => {
        const { result, clearDraft, onSubmitted } = setup({ type: 'JOB', values: {} });

        await act(async () => {
            await result.current.handleSubmit(fakeEvent());
        });

        expect(apiMocks.submitJob).not.toHaveBeenCalled();
        expect(apiMocks.createInterviewExperience).not.toHaveBeenCalled();
        expect(result.current.fieldErrors).toEqual({
            sourceUrl: 'Paste the official link for this opening.',
            title: 'Add a title for this opening.',
        });
        expect(result.current.error).toBe('A job link and a title are required.');
        expect(result.current.outcome).toBeNull();
        expect(result.current.submitting).toBe(false);
        expect(clearDraft).not.toHaveBeenCalled();
        expect(onSubmitted).not.toHaveBeenCalled();
    });

    it('validation failure (invalid link only): single-field summary is that field message', async () => {
        const { result } = setup({
            type: 'JOB',
            values: { sourceUrl: 'not-a-url', title: 'Engineer' },
        });

        await act(async () => {
            await result.current.handleSubmit(fakeEvent());
        });

        expect(apiMocks.submitJob).not.toHaveBeenCalled();
        expect(result.current.fieldErrors).toEqual({
            sourceUrl: 'Enter a valid link starting with http(s)://.',
        });
        expect(result.current.error).toBe('Enter a valid link starting with http(s)://.');
    });

    it('interview-experience submit: posts the interview payload, iex outcome, clears draft, fires onSubmitted', async () => {
        const { result, clearDraft, onSubmitted } = setup({
            type: 'INTERVIEW_EXPERIENCE',
            values: {
                opportunitySlug: '/jobs/acme-swe-2026',
                iexRole: 'Software Engineer',
                iexBatch: '2026',
                iexDifficulty: 'HARD',
                iexResult: 'SELECTED',
            },
            rounds: [
                { name: 'Online Assessment', questions: 'Two sum\nSQL joins' },
                { name: 'HR', questions: '' },
            ],
        });

        await act(async () => {
            await result.current.handleSubmit(fakeEvent());
        });

        expect(apiMocks.createInterviewExperience).toHaveBeenCalledTimes(1);
        expect(apiMocks.createInterviewExperience).toHaveBeenCalledWith({
            opportunityId: 'acme-swe-2026',
            role: 'Software Engineer',
            batch: 2026,
            difficulty: 'HARD',
            result: 'SELECTED',
            overallNotes: undefined,
            rounds: [
                { name: 'Online Assessment', questions: ['Two sum', 'SQL joins'] },
                { name: 'HR', questions: [] },
            ],
        });
        expect(apiMocks.submitJob).not.toHaveBeenCalled();
        expect(result.current.outcome).toEqual({ kind: 'iex' });
        expect(result.current.error).toBeNull();
        expect(result.current.fieldErrors).toEqual({});
        expect(result.current.submitting).toBe(false);
        expect(clearDraft).toHaveBeenCalledTimes(1);
        expect(onSubmitted).toHaveBeenCalledTimes(1);
    });

    it('interview validation failure (no slug, no role): no API call, field errors and summary as implemented', async () => {
        const { result, clearDraft, onSubmitted } = setup({
            type: 'INTERVIEW_EXPERIENCE',
            values: {},
        });

        await act(async () => {
            await result.current.handleSubmit(fakeEvent());
        });

        expect(apiMocks.createInterviewExperience).not.toHaveBeenCalled();
        expect(apiMocks.submitJob).not.toHaveBeenCalled();
        expect(result.current.fieldErrors).toEqual({
            opportunitySlug: 'Paste the /jobs/ link this experience belongs to.',
            iexRole: 'Add the role you interviewed for.',
        });
        expect(result.current.error).toBe('The job link and role are required.');
        expect(result.current.outcome).toBeNull();
        expect(result.current.submitting).toBe(false);
        expect(clearDraft).not.toHaveBeenCalled();
        expect(onSubmitted).not.toHaveBeenCalled();
    });

    it('interview validation failure (no named first round): rounds error as implemented', async () => {
        const { result } = setup({
            type: 'INTERVIEW_EXPERIENCE',
            values: { opportunitySlug: '/jobs/acme-swe-2026', iexRole: 'Software Engineer' },
            rounds: [{ name: '   ', questions: '' }],
        });

        await act(async () => {
            await result.current.handleSubmit(fakeEvent());
        });

        expect(apiMocks.createInterviewExperience).not.toHaveBeenCalled();
        expect(result.current.fieldErrors).toEqual({ rounds: 'Add at least one round with a name.' });
        expect(result.current.error).toBe('At least one round is required.');
    });

    it('API failure (Error): error state is the message, no outcome, draft kept, onSubmitted not fired', async () => {
        apiMocks.submitJob.mockRejectedValue(new Error('That link is already under review.'));
        const { result, clearDraft, onSubmitted } = setup({
            type: 'JOB',
            values: { sourceUrl: 'https://careers.acme.com/jobs/x', title: 'Engineer' },
        });

        await act(async () => {
            await result.current.handleSubmit(fakeEvent());
        });

        expect(apiMocks.submitJob).toHaveBeenCalledTimes(1);
        expect(result.current.error).toBe('That link is already under review.');
        expect(result.current.outcome).toBeNull();
        expect(result.current.submitting).toBe(false);
        expect(clearDraft).not.toHaveBeenCalled();
        expect(onSubmitted).not.toHaveBeenCalled();
    });

    it('API failure (non-Error): generic fallback message as implemented', async () => {
        apiMocks.submitJob.mockRejectedValue('boom');
        const { result } = setup({
            type: 'JOB',
            values: { sourceUrl: 'https://careers.acme.com/jobs/x', title: 'Engineer' },
        });

        await act(async () => {
            await result.current.handleSubmit(fakeEvent());
        });

        expect(result.current.error).toBe('Could not submit this. Try again.');
        expect(result.current.outcome).toBeNull();
        expect(result.current.submitting).toBe(false);
    });

    it('null type: preventDefault runs, then no validation, no API call, no state change', async () => {
        const { result, clearDraft, onSubmitted } = setup({ type: null, values: {} });
        const event = fakeEvent();

        await act(async () => {
            await result.current.handleSubmit(event);
        });

        expect(event.preventDefault).toHaveBeenCalledTimes(1);
        expect(apiMocks.submitJob).not.toHaveBeenCalled();
        expect(apiMocks.createInterviewExperience).not.toHaveBeenCalled();
        expect(result.current.fieldErrors).toEqual({});
        expect(result.current.error).toBeNull();
        expect(result.current.outcome).toBeNull();
        expect(result.current.submitting).toBe(false);
        expect(clearDraft).not.toHaveBeenCalled();
        expect(onSubmitted).not.toHaveBeenCalled();
    });

    it('second submit while the first is in flight is a no-op (submitting guard as implemented)', async () => {
        let resolveSubmit: (v: { existing: boolean; slug: string }) => void = () => {};
        apiMocks.submitJob.mockImplementation(
            () =>
                new Promise<{ existing: boolean; slug: string }>((resolve) => {
                    resolveSubmit = resolve;
                }),
        );
        const { result } = setup({
            type: 'JOB',
            values: { sourceUrl: 'https://careers.acme.com/jobs/x', title: 'Engineer' },
        });

        let first: Promise<void> | undefined;
        act(() => {
            first = result.current.handleSubmit(fakeEvent());
        });
        expect(result.current.submitting).toBe(true);

        await act(async () => {
            await result.current.handleSubmit(fakeEvent());
        });
        expect(apiMocks.submitJob).toHaveBeenCalledTimes(1);

        await act(async () => {
            resolveSubmit({ existing: false, slug: 'acme-swe-2026' });
            await first;
        });
        expect(apiMocks.submitJob).toHaveBeenCalledTimes(1);
        expect(result.current.outcome).toEqual({ kind: 'created', slug: 'acme-swe-2026' });
        expect(result.current.submitting).toBe(false);
    });

    it('exposes setError/setOutcome so the per-open reset effect can clear them (sheet contract)', () => {
        const { result } = setup({ type: 'JOB', values: {} });

        act(() => {
            result.current.setOutcome({ kind: 'iex' });
            result.current.setError('stale');
        });
        expect(result.current.outcome).toEqual({ kind: 'iex' });
        expect(result.current.error).toBe('stale');

        act(() => {
            result.current.setOutcome(null);
            result.current.setError(null);
        });
        expect(result.current.outcome).toBeNull();
        expect(result.current.error).toBeNull();
    });
});
