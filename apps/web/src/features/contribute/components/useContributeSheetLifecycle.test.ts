// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import type { Dispatch, SetStateAction } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DRAFT_KEY, writeDraft } from './contributeDraft';
import { useContributeSheetLifecycle, type UseContributeSheetLifecycleArgs } from './useContributeSheetLifecycle';
import type { ContributeType } from './ContributeSheet';
import type { SubmitOutcome } from './ContributeSheetOutcome';

/**
 * Characterization tests for the per-open reset + draft-offer effects
 * extracted from ContributeSheet. Seam is the lifecycle hook's options:
 * open-state props in, form/submit/rounds setters out. Expectations mirror
 * the inline implementation exactly, including effect order (reset runs
 * before draft-offer in the same commit, and the reset clearing dirtyRef
 * synchronously is what lets a just-opened sheet offer the draft).
 */

type Rounds = Array<{ name: string; questions: string }>;

function createHarness(overrides: {
    open?: boolean;
    initialType?: ContributeType | null;
    prefillSourceUrl?: string | null;
    type?: ContributeType | null;
    outcome?: SubmitOutcome;
    dirty?: boolean;
} = {}) {
    const dirtyRef = { current: overrides.dirty ?? false };
    const form = {
        type: overrides.type !== undefined ? overrides.type : 'JOB',
        setType: vi.fn<Dispatch<SetStateAction<ContributeType | null>>>(),
        setValues: vi.fn<Dispatch<SetStateAction<Record<string, string>>>>(),
        setFieldErrors: vi.fn<Dispatch<SetStateAction<Record<string, string>>>>(),
        setDraftBanner: vi.fn<Dispatch<SetStateAction<'none' | 'offer' | 'restored'>>>(),
        setAddedNew: vi.fn<Dispatch<SetStateAction<Record<string, string[]>>>>(),
        dirtyRef,
    };
    const submit = {
        outcome: overrides.outcome ?? null,
        setOutcome: vi.fn<Dispatch<SetStateAction<SubmitOutcome>>>(),
        setError: vi.fn<Dispatch<SetStateAction<string | null>>>(),
    };
    const setRounds = vi.fn<Dispatch<SetStateAction<Rounds>>>();
    const props: UseContributeSheetLifecycleArgs = {
        open: overrides.open ?? false,
        initialType: overrides.initialType !== undefined ? overrides.initialType : 'JOB',
        prefillSourceUrl: overrides.prefillSourceUrl ?? null,
        form,
        submit,
        setRounds,
    };
    return { props, form, submit, setRounds, dirtyRef };
}

function renderLifecycle(harness: ReturnType<typeof createHarness>) {
    const rendered = renderHook((p: UseContributeSheetLifecycleArgs) => useContributeSheetLifecycle(p), {
        initialProps: harness.props,
    });
    const rerender = (patch: Partial<UseContributeSheetLifecycleArgs>) => {
        harness.props = { ...harness.props, ...patch };
        rendered.rerender(harness.props);
    };
    return { ...rendered, rerender };
}

function clearAllMocks(harness: ReturnType<typeof createHarness>) {
    harness.form.setType.mockClear();
    harness.form.setValues.mockClear();
    harness.form.setFieldErrors.mockClear();
    harness.form.setDraftBanner.mockClear();
    harness.form.setAddedNew.mockClear();
    harness.submit.setOutcome.mockClear();
    harness.submit.setError.mockClear();
    harness.setRounds.mockClear();
}

afterEach(() => {
    cleanup();
    window.localStorage.clear();
    vi.restoreAllMocks();
});

describe('per-open reset', () => {
    it('does nothing while closed, even when initialType churns', () => {
        const harness = createHarness({ open: false, dirty: true });
        const { rerender } = renderLifecycle(harness);

        rerender({ initialType: 'WALKIN' });

        expect(harness.form.setType).not.toHaveBeenCalled();
        expect(harness.submit.setOutcome).not.toHaveBeenCalled();
        expect(harness.submit.setError).not.toHaveBeenCalled();
        expect(harness.form.setValues).not.toHaveBeenCalled();
        expect(harness.setRounds).not.toHaveBeenCalled();
        expect(harness.form.setDraftBanner).not.toHaveBeenCalled();
        expect(harness.dirtyRef.current).toBe(true);
    });

    it('resets every owner on the closed -> open transition', () => {
        const harness = createHarness({ open: false, initialType: 'WALKIN', dirty: true });
        const { rerender } = renderLifecycle(harness);

        rerender({ open: true });

        expect(harness.form.setType).toHaveBeenCalledWith('WALKIN');
        expect(harness.submit.setOutcome).toHaveBeenCalledWith(null);
        expect(harness.submit.setError).toHaveBeenCalledWith(null);
        expect(harness.form.setFieldErrors).toHaveBeenCalledWith({});
        expect(harness.form.setValues).toHaveBeenCalledWith({});
        expect(harness.setRounds).toHaveBeenCalledWith([{ name: 'Online Assessment', questions: '' }]);
        expect(harness.form.setDraftBanner).toHaveBeenCalledWith('none');
        expect(harness.form.setAddedNew).toHaveBeenCalledWith({});
        expect(harness.dirtyRef.current).toBe(false);
    });

    it('defaults the type to JOB and seeds the trimmed prefill sourceUrl when open', () => {
        const harness = createHarness({
            open: false,
            initialType: null,
            prefillSourceUrl: '  https://acme.com/jobs/1  ',
        });
        const { rerender } = renderLifecycle(harness);

        rerender({ open: true });

        expect(harness.form.setType).toHaveBeenCalledWith('JOB');
        expect(harness.form.setValues).toHaveBeenCalledWith({ sourceUrl: 'https://acme.com/jobs/1' });
    });

    it('does not reset again while open stays true, even if initialType/prefillSourceUrl churn', () => {
        const harness = createHarness({ open: false });
        const { rerender } = renderLifecycle(harness);
        rerender({ open: true });
        expect(harness.form.setType).toHaveBeenCalledTimes(1);
        clearAllMocks(harness);

        rerender({ open: true, initialType: 'INTERVIEW_EXPERIENCE', prefillSourceUrl: 'https://acme.com/jobs/2' });

        expect(harness.form.setType).not.toHaveBeenCalled();
        expect(harness.submit.setOutcome).not.toHaveBeenCalled();
        expect(harness.form.setValues).not.toHaveBeenCalled();
        expect(harness.setRounds).not.toHaveBeenCalled();
        expect(harness.form.setDraftBanner).not.toHaveBeenCalled();
    });

    it('resets again after a close -> reopen cycle', () => {
        const harness = createHarness({ open: false });
        const { rerender } = renderLifecycle(harness);

        rerender({ open: true });
        rerender({ open: false });
        rerender({ open: true });

        expect(harness.form.setType).toHaveBeenCalledTimes(2);
        expect(harness.setRounds).toHaveBeenCalledTimes(2);
    });

    it('resets on mount when initially open', () => {
        const harness = createHarness({ open: true, initialType: 'INTERVIEW_EXPERIENCE' });
        renderLifecycle(harness);

        expect(harness.form.setType).toHaveBeenCalledWith('INTERVIEW_EXPERIENCE');
        expect(harness.form.setType).toHaveBeenCalledTimes(1);
    });
});

describe('draft offer', () => {
    it('offers the saved draft on open, after the reset in the same commit', () => {
        writeDraft('JOB', { title: 'Driver' });
        const harness = createHarness({ open: false });
        const { rerender } = renderLifecycle(harness);

        rerender({ open: true });

        expect(harness.form.setDraftBanner.mock.calls).toEqual([['none'], ['offer']]);
    });

    it('does not offer while closed, even with a saved draft', () => {
        writeDraft('JOB', { title: 'Driver' });
        const harness = createHarness({ open: false });
        renderLifecycle(harness);

        expect(harness.form.setDraftBanner).not.toHaveBeenCalled();
    });

    it('does not offer when the form is dirty at effect time (established open, type change)', () => {
        writeDraft('JOB', { title: 'Driver' });
        writeDraft('WALKIN', { title: 'Walk-in booth' });
        const harness = createHarness({ open: false });
        const { rerender } = renderLifecycle(harness);
        rerender({ open: true });
        clearAllMocks(harness);

        harness.dirtyRef.current = true;
        rerender({ form: { ...harness.form, type: 'WALKIN' } });

        expect(harness.form.setDraftBanner).not.toHaveBeenCalled();
    });

    it('does not offer once an outcome is set', () => {
        writeDraft('JOB', { title: 'Driver' });
        const harness = createHarness({ open: false });
        const { rerender } = renderLifecycle(harness);
        rerender({ open: true });
        clearAllMocks(harness);

        rerender({ submit: { ...harness.submit, outcome: { kind: 'created', slug: 'acme-driver' } } });

        expect(harness.form.setDraftBanner).not.toHaveBeenCalled();
    });

    it('does not offer when there is no type', () => {
        writeDraft('JOB', { title: 'Driver' });
        const harness = createHarness({ open: false, type: null });
        const { rerender } = renderLifecycle(harness);

        rerender({ open: true });

        // The reset still ran; only the offer is suppressed.
        expect(harness.form.setDraftBanner.mock.calls).toEqual([['none']]);
    });

    it('does not offer for a blank saved draft', () => {
        window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ JOB: { title: '   ' } }));
        const harness = createHarness({ open: false });
        const { rerender } = renderLifecycle(harness);

        rerender({ open: true });

        expect(harness.form.setDraftBanner.mock.calls).toEqual([['none']]);
    });

    it('does not offer when no draft was saved for the type', () => {
        const harness = createHarness({ open: false });
        const { rerender } = renderLifecycle(harness);
        rerender({ open: true });
        clearAllMocks(harness);

        rerender({ form: { ...harness.form, type: 'WALKIN' } });

        expect(harness.form.setDraftBanner).not.toHaveBeenCalled();
    });

    it('re-offers when the type changes to another type with a saved draft', () => {
        writeDraft('JOB', { title: 'Driver' });
        writeDraft('WALKIN', { title: 'Walk-in booth' });
        const harness = createHarness({ open: false });
        const { rerender } = renderLifecycle(harness);
        rerender({ open: true });
        clearAllMocks(harness);

        rerender({ form: { ...harness.form, type: 'WALKIN' } });

        expect(harness.form.setDraftBanner.mock.calls).toEqual([['offer']]);
    });
});
