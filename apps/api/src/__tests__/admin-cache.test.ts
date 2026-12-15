import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Direct-service slice of infrastructure/cache/adminCache.ts (in-memory
 * admin list cache), previously uncovered by any suite that loads the real
 * module (admin/listing suites mock it).
 *
 * Seam: the exported singleton observed through its public get/set/
 * invalidate/invalidateLists surface, with fake timers pinning the TTL
 * boundary. No mocks are needed — the cache is pure in-memory state.
 */

import { adminCache } from '../infrastructure/cache/adminCache';

const NOW = new Date('2026-04-10T02:30:00.000Z');

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    adminCache.invalidate();
});

afterEach(() => {
    vi.useRealTimers();
});

describe('adminCache get/set', () => {
    it('returns null for a missing key', () => {
        expect(adminCache.get('list_missing')).toBeNull();
    });

    it('round-trips stored data by reference', () => {
        const payload = { rows: [1, 2, 3] };
        adminCache.set('list_a', payload);

        expect(adminCache.get('list_a')).toBe(payload);
    });

    it('returns falsy stored values instead of treating them as misses', () => {
        adminCache.set('list_zero', 0);
        adminCache.set('list_false', false);

        expect(adminCache.get('list_zero')).toBe(0);
        expect(adminCache.get('list_false')).toBe(false);
    });

    it('expires entries strictly after the 5-minute TTL and deletes them', () => {
        adminCache.set('list_a', 'data');

        // Exactly at the TTL the entry is still valid (comparison is > TTL).
        vi.setSystemTime(new Date(NOW.getTime() + 5 * 60 * 1000));
        expect(adminCache.get('list_a')).toBe('data');

        vi.setSystemTime(new Date(NOW.getTime() + 5 * 60 * 1000 + 1));
        expect(adminCache.get('list_a')).toBeNull();

        // Deletion is permanent: rewinding the clock does not resurrect it.
        vi.setSystemTime(NOW);
        expect(adminCache.get('list_a')).toBeNull();
    });

    it('refreshes expiry on overwrite', () => {
        adminCache.set('list_a', 'first');
        vi.setSystemTime(new Date(NOW.getTime() + 4 * 60 * 1000));
        adminCache.set('list_a', 'second');

        vi.setSystemTime(new Date(NOW.getTime() + 8 * 60 * 1000));
        expect(adminCache.get('list_a')).toBe('second');
    });
});

describe('adminCache.invalidate', () => {
    it('clears the whole cache when no pattern is given', () => {
        adminCache.set('list_a', 1);
        adminCache.set('summary_b', 2);

        adminCache.invalidate();

        expect(adminCache.get('list_a')).toBeNull();
        expect(adminCache.get('summary_b')).toBeNull();
    });

    it('deletes only keys containing the pattern substring (substring, not prefix/exact)', () => {
        adminCache.set('list_opp-1', 1);
        adminCache.set('list_opp-10', 2);
        adminCache.set('list_other', 3);

        adminCache.invalidate('opp-1');

        // Substring semantics as implemented: opp-10 is also gone.
        expect(adminCache.get('list_opp-1')).toBeNull();
        expect(adminCache.get('list_opp-10')).toBeNull();
        expect(adminCache.get('list_other')).toBe(3);
    });

    it('is a no-op for a pattern that matches nothing', () => {
        adminCache.set('list_a', 1);

        adminCache.invalidate('zzz-no-match');

        expect(adminCache.get('list_a')).toBe(1);
    });
});

describe('adminCache.invalidateLists', () => {
    it('deletes list_ and summary_ keys but keeps other keys', () => {
        adminCache.set('list_a', 1);
        adminCache.set('summary_b', 2);
        adminCache.set('detail_c', 3);
        adminCache.set('listings_d', 4);

        adminCache.invalidateLists();

        expect(adminCache.get('list_a')).toBeNull();
        expect(adminCache.get('summary_b')).toBeNull();
        expect(adminCache.get('detail_c')).toBe(3);
        // Not a list_/summary_ prefix: survives.
        expect(adminCache.get('listings_d')).toBe(4);
    });
});