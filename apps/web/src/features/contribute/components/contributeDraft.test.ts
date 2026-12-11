// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DRAFT_KEY, readDraft, useDraft, writeDraft } from './contributeDraft';

afterEach(() => {
    cleanup();
    window.localStorage.clear();
    vi.restoreAllMocks();
});

describe('DRAFT_KEY', () => {
    it('stays stable so drafts saved by earlier versions are still found', () => {
        expect(DRAFT_KEY).toBe('fresherflow:contribute-draft:v1');
    });
});

describe('readDraft / writeDraft', () => {
    it('round-trips a draft for one type without leaking into another', () => {
        writeDraft('JOB', { title: 'Driver', sourceUrl: 'https://acme.com/jobs/1' });

        expect(readDraft('JOB')).toEqual({ title: 'Driver', sourceUrl: 'https://acme.com/jobs/1' });
        expect(readDraft('WALKIN')).toBeNull();
        expect(readDraft('INTERVIEW_EXPERIENCE')).toBeNull();
    });

    it('stores every type under the one key and clearing one keeps the others', () => {
        writeDraft('JOB', { title: 'Driver' });
        writeDraft('WALKIN', { title: 'Walk-in booth' });

        expect(JSON.parse(window.localStorage.getItem(DRAFT_KEY) ?? '{}')).toEqual({
            JOB: { title: 'Driver' },
            WALKIN: { title: 'Walk-in booth' },
        });

        writeDraft('JOB', null);

        expect(readDraft('JOB')).toBeNull();
        expect(readDraft('WALKIN')).toEqual({ title: 'Walk-in booth' });
    });

    it('strips blank fields but keeps the values that were typed, as typed', () => {
        writeDraft('JOB', { title: '  Driver  ', company: '', notes: '   ' });

        expect(readDraft('JOB')).toEqual({ title: '  Driver  ' });
    });

    it('treats an all-blank draft as no draft and removes any saved entry', () => {
        writeDraft('JOB', { title: 'Driver' });
        writeDraft('JOB', { title: '', company: '  ' });

        expect(readDraft('JOB')).toBeNull();
        expect(JSON.parse(window.localStorage.getItem(DRAFT_KEY) ?? '{}')).toEqual({});
    });

    it('returns null when nothing was ever saved', () => {
        expect(readDraft('JOB')).toBeNull();
    });

    it('returns null instead of throwing when the stored value is corrupt', () => {
        window.localStorage.setItem(DRAFT_KEY, '{not json');

        expect(() => readDraft('JOB')).not.toThrow();
        expect(readDraft('JOB')).toBeNull();
    });

    it('does not throw when writing over a corrupt stored value', () => {
        window.localStorage.setItem(DRAFT_KEY, '{not json');

        expect(() => writeDraft('JOB', { title: 'Driver' })).not.toThrow();
    });

    it('silently no-ops when storage itself throws', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('unavailable');
        });
        expect(readDraft('JOB')).toBeNull();
        expect(() => writeDraft('JOB', { title: 'Driver' })).not.toThrow();
    });
});

describe('useDraft', () => {
    it('reports no draft and no-ops clear/restore while closed (null type)', () => {
        writeDraft('JOB', { title: 'Driver' });

        const { result } = renderHook(() => useDraft(null));

        expect(result.current.hasDraft).toBe(false);
        expect(result.current.restoreDraft()).toBeNull();
        act(() => result.current.clearDraft());
        expect(readDraft('JOB')).toEqual({ title: 'Driver' });
    });

    it('reports a saved non-blank draft, restores it, and clears it', () => {
        writeDraft('JOB', { title: 'Driver' });

        const { result } = renderHook(() => useDraft('JOB'));

        expect(result.current.hasDraft).toBe(true);
        expect(result.current.restoreDraft()).toEqual({ title: 'Driver' });

        act(() => result.current.clearDraft());

        expect(result.current.hasDraft).toBe(false);
        expect(readDraft('JOB')).toBeNull();
    });

    it('reports no draft when nothing is saved for the type', () => {
        const { result } = renderHook(() => useDraft('WALKIN'));

        expect(result.current.hasDraft).toBe(false);
        expect(result.current.restoreDraft()).toBeNull();
    });

    it('does not offer a draft whose fields are all blank', () => {
        window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ JOB: { title: '', company: '  ' } }));

        const { result } = renderHook(() => useDraft('JOB'));

        expect(result.current.hasDraft).toBe(false);
    });

    it('re-reads the draft when the type changes', () => {
        writeDraft('WALKIN', { title: 'Walk-in booth' });

        const { result, rerender } = renderHook(({ t }: { t: Parameters<typeof useDraft>[0] }) => useDraft(t), {
            initialProps: { t: 'JOB' as Parameters<typeof useDraft>[0] },
        });
        expect(result.current.hasDraft).toBe(false);

        rerender({ t: 'WALKIN' });
        expect(result.current.hasDraft).toBe(true);
        expect(result.current.restoreDraft()).toEqual({ title: 'Walk-in booth' });
    });
});
