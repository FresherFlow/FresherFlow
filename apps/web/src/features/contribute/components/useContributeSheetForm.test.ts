// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readDraft } from './contributeDraft';
import { useContributeSheetForm } from './useContributeSheetForm';
import type { ContributeType } from './ContributeSheet';

afterEach(() => {
    cleanup();
    window.localStorage.clear();
    vi.restoreAllMocks();
});

describe('useContributeSheetForm', () => {
    it('starts from the given type with empty form state', () => {
        const { result } = renderHook(() => useContributeSheetForm('JOB'));

        expect(result.current.type).toBe('JOB');
        expect(result.current.values).toEqual({});
        expect(result.current.fieldErrors).toEqual({});
        expect(result.current.addedNew).toEqual({});
        expect(result.current.draftBanner).toBe('none');
        expect(result.current.dirtyRef.current).toBe(false);
    });

    it('preserves a null initial type until the sheet reset effect picks one on open', () => {
        const { result } = renderHook(() => useContributeSheetForm(null));

        expect(result.current.type).toBeNull();
    });

    it('does not follow a later initialType prop change on its own (as implemented: useState seed only)', () => {
        const { result, rerender } = renderHook(
            ({ initialType }: { initialType: ContributeType | null }) =>
                useContributeSheetForm(initialType),
            { initialProps: { initialType: 'JOB' as ContributeType | null } },
        );

        rerender({ initialType: 'WALKIN' });

        expect(result.current.type).toBe('JOB');
    });

    it('setType switches the type without clearing typed values (as implemented)', () => {
        const { result } = renderHook(() => useContributeSheetForm('JOB'));

        act(() => result.current.setValue('title', 'Driver'));
        act(() => result.current.setType('WALKIN'));

        expect(result.current.type).toBe('WALKIN');
        expect(result.current.values).toEqual({ title: 'Driver' });

        act(() => result.current.setType(null));
        expect(result.current.type).toBeNull();
        expect(result.current.values).toEqual({ title: 'Driver' });
    });

    it('setValue stores and overwrites field values', () => {
        const { result } = renderHook(() => useContributeSheetForm('JOB'));

        act(() => result.current.setValue('title', 'Driver'));
        act(() => result.current.setValue('company', 'Acme'));
        expect(result.current.values).toEqual({ title: 'Driver', company: 'Acme' });

        act(() => result.current.setValue('title', 'Senior Driver'));
        expect(result.current.values).toEqual({ title: 'Senior Driver', company: 'Acme' });
    });

    it('setValue marks the form dirty', () => {
        const { result } = renderHook(() => useContributeSheetForm('JOB'));

        expect(result.current.dirtyRef.current).toBe(false);
        act(() => result.current.setValue('title', 'Driver'));
        expect(result.current.dirtyRef.current).toBe(true);
    });

    it('setValue clears only the edited field error', () => {
        const { result } = renderHook(() => useContributeSheetForm('JOB'));

        act(() =>
            result.current.setFieldErrors({
                title: 'Add a title for this opening.',
                sourceUrl: 'Paste the official link for this opening.',
            }),
        );
        act(() => result.current.setValue('title', 'Driver'));

        expect(result.current.fieldErrors).toEqual({
            sourceUrl: 'Paste the official link for this opening.',
        });

        act(() => result.current.setValue('company', 'Acme'));
        expect(result.current.fieldErrors).toEqual({
            sourceUrl: 'Paste the official link for this opening.',
        });
    });

    it('setValue persists the whole values object as the draft for the current type', () => {
        const { result } = renderHook(() => useContributeSheetForm('JOB'));

        act(() => result.current.setValue('title', 'Driver'));
        expect(readDraft('JOB')).toEqual({ title: 'Driver' });

        act(() => result.current.setValue('company', 'Acme'));
        expect(readDraft('JOB')).toEqual({ title: 'Driver', company: 'Acme' });
        expect(readDraft('WALKIN')).toBeNull();
    });

    it('setValue deleting the last typed text removes the saved draft (blank drafts are not stored)', () => {
        const { result } = renderHook(() => useContributeSheetForm('JOB'));

        act(() => result.current.setValue('title', 'Driver'));
        act(() => result.current.setValue('title', ''));

        expect(result.current.values).toEqual({ title: '' });
        expect(readDraft('JOB')).toBeNull();
    });

    it('setValue under the current type after a type switch writes that type draft', () => {
        const { result } = renderHook(() => useContributeSheetForm('JOB'));

        act(() => result.current.setType('WALKIN'));
        act(() => result.current.setValue('title', 'Walk-in booth'));

        expect(readDraft('WALKIN')).toEqual({ title: 'Walk-in booth' });
        expect(readDraft('JOB')).toBeNull();
    });

    it('setValue with no type still updates values and dirty, but writes no draft', () => {
        const { result } = renderHook(() => useContributeSheetForm(null));

        act(() => result.current.setValue('title', 'Driver'));

        expect(result.current.values).toEqual({ title: 'Driver' });
        expect(result.current.dirtyRef.current).toBe(true);
        expect(readDraft('JOB')).toBeNull();
        expect(readDraft('WALKIN')).toBeNull();
        expect(readDraft('INTERVIEW_EXPERIENCE')).toBeNull();
    });

    it('setCsv joins picks into the comma-string value and records the new-term flags', () => {
        const { result } = renderHook(() => useContributeSheetForm('JOB'));

        act(() =>
            result.current.setFieldErrors({ locations: 'Fix locations.' }),
        );
        act(() =>
            result.current.setCsv('locations', ['Bangalore', 'Remote Town'], ['Remote Town']),
        );

        expect(result.current.values).toEqual({ locations: 'Bangalore, Remote Town' });
        expect(result.current.addedNew).toEqual({ locations: ['Remote Town'] });
        expect(result.current.fieldErrors).toEqual({});
        expect(result.current.dirtyRef.current).toBe(true);
        expect(readDraft('JOB')).toEqual({ locations: 'Bangalore, Remote Town' });
    });

    it('setCsv with no picks stores an empty comma string and empty new-term flags', () => {
        const { result } = renderHook(() => useContributeSheetForm('JOB'));

        act(() => result.current.setCsv('locations', ['Bangalore'], []));
        act(() => result.current.setCsv('locations', [], []));

        expect(result.current.values).toEqual({ locations: '' });
        expect(result.current.addedNew).toEqual({ locations: [] });
    });

    it('exposes the raw setters the sheet reset / restore / discard paths use', () => {
        const { result } = renderHook(() => useContributeSheetForm('JOB'));

        act(() => result.current.setValue('title', 'Driver'));
        // Mirrors the per-open reset effect body in ContributeSheet.
        act(() => {
            result.current.setType('WALKIN');
            result.current.setFieldErrors({});
            result.current.setValues({ sourceUrl: 'https://acme.com/jobs/1' });
            result.current.setAddedNew({});
            result.current.setDraftBanner('none');
            result.current.dirtyRef.current = false;
        });

        expect(result.current.type).toBe('WALKIN');
        expect(result.current.values).toEqual({ sourceUrl: 'https://acme.com/jobs/1' });
        expect(result.current.fieldErrors).toEqual({});
        expect(result.current.addedNew).toEqual({});
        expect(result.current.draftBanner).toBe('none');
        expect(result.current.dirtyRef.current).toBe(false);

        act(() => result.current.setDraftBanner('offer'));
        expect(result.current.draftBanner).toBe('offer');
        act(() => result.current.setDraftBanner('restored'));
        expect(result.current.draftBanner).toBe('restored');
    });
});
