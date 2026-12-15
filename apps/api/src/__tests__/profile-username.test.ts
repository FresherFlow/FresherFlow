
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Username slice of profileUsername.service.ts
 * (checkUsername / claimUsername).
 *
 * Before this suite the file sat at 0% line coverage (0/22 lines,
 * 0/21 branches in coverage-summary.json), the lowest feasible
 * non-route module in apps/api not already covered (its siblings
 * profileCore.service.ts and profileShares.service.ts have suites;
 * profilePush is a one-call upsert and profilePublic is 38.9%).
 * The highest-risk branches are the claim validators that must reject
 * before any write, the change-cooldown gate (403, and it runs before
 * the availability check), the availability check that ignores the
 * caller's own current row, and the fire-and-forget Firebase/static-feed
 * side effects on success only.
 *
 * Seam: the public exports observed at the mocked Prisma boundary
 * (infrastructure/database/prisma), the mocked FirebaseDbService
 * boundary and the mocked StaticFeedService boundary, exactly as in
 * profile-core.test.ts. The clock is frozen at 2026-06-15T12:00:00Z,
 * so every cooldown date and the remaining-days message below are
 * independent literals: 2026-05-26 is exactly 20 days earlier
 * (30 - 20 = 10 days remaining), 2026-05-17T00:00Z is 29.5 days
 * earlier (0.5 remaining, rounded up to 1), and 2026-05-16 is exactly
 * 30 days earlier (boundary: allowed).
 *
 * Fix: checkUsername now applies the same 3-20 + pattern validity as
 * claimUsername (invalid names return false with no DB query), a
 * missing current-user row is a 404 before any write, and a P2002 on
 * the username update (lost concurrent claim race) maps to the same
 * 409 as a taken name, with no Firebase/static-feed side effects.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        user: {
            findUnique: vi.fn(),
            update: vi.fn(),
        },
    };
    const updateOnboardingRecord = vi.fn();
    const refreshUsernames = vi.fn();
    const deleteFromR2 = vi.fn();
    const loggerWarn = vi.fn();
    return { prismaMock, updateOnboardingRecord, refreshUsernames, deleteFromR2, loggerWarn };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
    prisma: h.prismaMock,
}));

vi.mock('../infrastructure/services/platform/firebaseDb.service', () => ({
    FirebaseDbService: {
        updateOnboardingRecord: h.updateOnboardingRecord,
    },
}));

vi.mock('../infrastructure/services/opportunity/staticFeed.service', () => ({
    StaticFeedService: {
        refreshUsernames: h.refreshUsernames,
    },
}));

// Fix: claimUsername deletes the stale profiles/{oldUsername}.json snapshot
// on rename — mock the storage boundary and the logger it warns through.
vi.mock('../infrastructure/services/platform/storage.service', () => ({
    StorageService: {
        deleteFromR2: h.deleteFromR2,
    },
}));

vi.mock('@fresherflow/utils', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@fresherflow/utils')>();
    return { ...actual, logger: { ...actual.logger, warn: h.loggerWarn } };
});

import { checkUsername, claimUsername } from '../infrastructure/services/platform/profileUsername.service';

const { prismaMock } = h;

const USER_ID = 'user-1';
const NOW_ISO = '2026-06-15T12:00:00.000Z';

let currentUser: {
    username: string | null;
    usernameUpdatedAt: Date | null;
    firebase_uid: string | null;
} | null;
let existingUser: { id: string } | null;

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW_ISO));
    vi.clearAllMocks();

    currentUser = {
        username: 'old_name',
        usernameUpdatedAt: null,
        firebase_uid: 'fb-uid-1',
    };
    existingUser = null;

    prismaMock.user.findUnique.mockImplementation(
        async (args: { select?: Record<string, unknown> }) => {
            if (args.select && 'firebase_uid' in args.select) return currentUser;
            return existingUser;
        },
    );
    prismaMock.user.update.mockImplementation(
        async (args: { data: { username: string; usernameUpdatedAt: Date } }) => ({
            id: USER_ID,
            username: args.data.username,
            usernameUpdatedAt: args.data.usernameUpdatedAt,
        }),
    );
    h.updateOnboardingRecord.mockResolvedValue(undefined);
    h.refreshUsernames.mockResolvedValue(undefined);
    h.deleteFromR2.mockResolvedValue(undefined);
});

afterEach(() => {
    vi.useRealTimers();
});

describe('checkUsername', () => {
    it('returns false for an empty or shorter-than-3 name without querying the database', async () => {
        await expect(checkUsername('')).resolves.toBe(false);
        await expect(checkUsername('ab')).resolves.toBe(false);

        expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
    });

    it('returns true for a free name at the exact 3-character boundary', async () => {
        await expect(checkUsername('ada')).resolves.toBe(true);

        expect(prismaMock.user.findUnique).toHaveBeenCalledTimes(1);
        expect(prismaMock.user.findUnique).toHaveBeenCalledWith({ where: { username: 'ada' } });
    });

    // Fix: checkUsername must agree with claimUsername on validity — an
    // invalid name is never "available", and must not hit the DB.
    it.each([
        ['21 characters', 'abcdefghijklmnopqrstu'],
        ['a hyphen', 'ada-lovelace'],
        ['uppercase letters', 'Ada_Lovelace'],
        ['a space', 'ada lovelace'],
        ['a dot', 'ada.lovelace'],
    ])('returns false for %s without querying the database', async (_label, username) => {
        await expect(checkUsername(username)).resolves.toBe(false);

        expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
    });

    it('returns true for a free name at the exact 20-character maximum', async () => {
        await expect(checkUsername('abcdefghijklmnopqrst')).resolves.toBe(true);

        expect(prismaMock.user.findUnique).toHaveBeenCalledWith({
            where: { username: 'abcdefghijklmnopqrst' },
        });
    });

    it('returns false when another user already holds the name', async () => {
        existingUser = { id: 'user-2' };

        await expect(checkUsername('ada_lovelace')).resolves.toBe(false);
        expect(prismaMock.user.findUnique).toHaveBeenCalledWith({
            where: { username: 'ada_lovelace' },
        });
    });
});

describe('claimUsername validation', () => {
    it.each([
        ['empty', ''],
        ['two characters', 'ab'],
        ['21 characters', 'abcdefghijklmnopqrstu'],
    ])('rejects a %s username with 400 before any database read', async (_label, username) => {
        await expect(claimUsername(USER_ID, username, 30)).rejects.toMatchObject({
            message: 'Username must be 3-20 characters',
            statusCode: 400,
        });

        expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
        expect(prismaMock.user.update).not.toHaveBeenCalled();
        expect(h.updateOnboardingRecord).not.toHaveBeenCalled();
        expect(h.refreshUsernames).not.toHaveBeenCalled();
    });

    it.each([
        ['uppercase letters', 'Ada_Lovelace'],
        ['a hyphen', 'ada-lovelace'],
        ['a space', 'ada lovelace'],
        ['a dot', 'ada.lovelace'],
    ])('rejects a username containing %s with 400 before any database read', async (_label, username) => {
        await expect(claimUsername(USER_ID, username, 30)).rejects.toMatchObject({
            message: 'Username can only contain lowercase letters, numbers, and underscores',
            statusCode: 400,
        });

        expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
        expect(prismaMock.user.update).not.toHaveBeenCalled();
    });
});

describe('claimUsername cooldown', () => {
    it('rejects a change 20 days into a 30-day cooldown with 403 and the exact days remaining, before the availability check', async () => {
        currentUser = {
            username: 'old_name',
            usernameUpdatedAt: new Date('2026-05-26T12:00:00.000Z'),
            firebase_uid: 'fb-uid-1',
        };
        // Even a taken name must not mask the cooldown: 403 wins over 409.
        existingUser = { id: 'user-2' };

        await expect(claimUsername(USER_ID, 'ada_lovelace', 30)).rejects.toMatchObject({
            message:
                'Username can only be changed once every 30 days. Please wait 10 more days.',
            statusCode: 403,
        });

        // Only the current-user lookup ran; availability was never consulted.
        expect(prismaMock.user.findUnique).toHaveBeenCalledTimes(1);
        expect(prismaMock.user.update).not.toHaveBeenCalled();
        expect(h.updateOnboardingRecord).not.toHaveBeenCalled();
        expect(h.refreshUsernames).not.toHaveBeenCalled();
    });

    it('rounds a fractional remaining cooldown up to one whole day', async () => {
        currentUser = {
            username: 'old_name',
            // 29.5 days before the frozen clock: 0.5 days remain, ceil -> 1.
            usernameUpdatedAt: new Date('2026-05-17T00:00:00.000Z'),
            firebase_uid: 'fb-uid-1',
        };

        await expect(claimUsername(USER_ID, 'ada_lovelace', 30)).rejects.toMatchObject({
            message:
                'Username can only be changed once every 30 days. Please wait 1 more days.',
            statusCode: 403,
        });
        expect(prismaMock.user.update).not.toHaveBeenCalled();
    });

    it('allows a change at exactly cooldownDays elapsed (the boundary is not "within" the cooldown)', async () => {
        currentUser = {
            username: 'old_name',
            usernameUpdatedAt: new Date('2026-05-16T12:00:00.000Z'),
            firebase_uid: 'fb-uid-1',
        };

        await expect(claimUsername(USER_ID, 'ada', 30)).resolves.toBe('ada');
        expect(prismaMock.user.update).toHaveBeenCalledTimes(1);
    });
});

describe('claimUsername availability and write', () => {
    it('rejects a name held by another user with 409 and writes nothing', async () => {
        existingUser = { id: 'user-2' };

        await expect(claimUsername(USER_ID, 'ada_lovelace', 30)).rejects.toMatchObject({
            message: 'Username is already taken',
            statusCode: 409,
        });

        expect(prismaMock.user.update).not.toHaveBeenCalled();
        expect(h.updateOnboardingRecord).not.toHaveBeenCalled();
        expect(h.refreshUsernames).not.toHaveBeenCalled();
    });

    it('claims a free name on a first claim: stamps usernameUpdatedAt with the current time, syncs Firebase and refreshes the static index', async () => {
        await expect(claimUsername(USER_ID, 'ada_lovelace', 30)).resolves.toBe('ada_lovelace');

        expect(prismaMock.user.findUnique).toHaveBeenNthCalledWith(1, {
            where: { id: USER_ID },
            select: { username: true, usernameUpdatedAt: true, firebase_uid: true },
        });
        expect(prismaMock.user.findUnique).toHaveBeenNthCalledWith(2, {
            where: { username: 'ada_lovelace' },
        });
        expect(prismaMock.user.update).toHaveBeenCalledWith({
            where: { id: USER_ID },
            data: { username: 'ada_lovelace', usernameUpdatedAt: new Date(NOW_ISO) },
        });
        expect(h.updateOnboardingRecord).toHaveBeenCalledTimes(1);
        expect(h.updateOnboardingRecord).toHaveBeenCalledWith('fb-uid-1', {
            username: 'ada_lovelace',
            skipUsernameSetup: true,
        });
        expect(h.refreshUsernames).toHaveBeenCalledTimes(1);
    });

    it('allows re-claiming your own current username (the availability check ignores your own row)', async () => {
        existingUser = { id: USER_ID };

        await expect(claimUsername(USER_ID, 'ada_lovelace', 30)).resolves.toBe('ada_lovelace');
        expect(prismaMock.user.update).toHaveBeenCalledTimes(1);
    });

    it('accepts a username at the exact 20-character maximum', async () => {
        await expect(claimUsername(USER_ID, 'abcdefghijklmnopqrst', 30)).resolves.toBe(
            'abcdefghijklmnopqrst',
        );

        expect(prismaMock.user.update).toHaveBeenCalledWith({
            where: { id: USER_ID },
            data: { username: 'abcdefghijklmnopqrst', usernameUpdatedAt: new Date(NOW_ISO) },
        });
    });

    it('skips the Firebase sync when the user has no firebase_uid but still refreshes the static index', async () => {
        currentUser = { username: null, usernameUpdatedAt: null, firebase_uid: null };

        await expect(claimUsername(USER_ID, 'ada_lovelace', 30)).resolves.toBe('ada_lovelace');

        expect(h.updateOnboardingRecord).not.toHaveBeenCalled();
        expect(h.refreshUsernames).toHaveBeenCalledTimes(1);
    });
});

// Fix: a missing current-user row must be a mapped 404 (mirroring
// profileCore getProfile's 'Profile not found'), never an unmapped P2025
// from the update below it.
describe('claimUsername missing user row', () => {
    it('rejects with 404 and writes/syncs nothing when the current user row is gone', async () => {
        currentUser = null;

        await expect(claimUsername(USER_ID, 'ada_lovelace', 30)).rejects.toMatchObject({
            message: 'Profile not found',
            statusCode: 404,
        });

        expect(prismaMock.user.findUnique).toHaveBeenCalledTimes(1);
        expect(prismaMock.user.update).not.toHaveBeenCalled();
        expect(h.updateOnboardingRecord).not.toHaveBeenCalled();
        expect(h.refreshUsernames).not.toHaveBeenCalled();
    });
});

// Fix: concurrent claims can both pass the availability read; the loser
// hits the username unique constraint (P2002) on update. That is the
// same outcome as a taken name (409), not a 500, and the loser must not
// run the Firebase sync / static-feed refresh that follow a successful
// claim.
describe('claimUsername lost race (P2002 on update)', () => {
    it('maps a P2002 unique violation to the same 409 as a taken name, with no side effects', async () => {
        const p2002 = Object.assign(new Error('Unique constraint failed on username'), {
            code: 'P2002',
            meta: { target: ['username'] },
        });
        prismaMock.user.update.mockRejectedValueOnce(p2002);

        await expect(claimUsername(USER_ID, 'ada_lovelace', 30)).rejects.toMatchObject({
            message: 'Username is already taken',
            statusCode: 409,
        });

        expect(prismaMock.user.update).toHaveBeenCalledTimes(1);
        expect(h.updateOnboardingRecord).not.toHaveBeenCalled();
        expect(h.refreshUsernames).not.toHaveBeenCalled();
    });

    it('rethrows a non-P2002 update failure unchanged, with no side effects', async () => {
        const failure = Object.assign(new Error('Record to update not found.'), { code: 'P2025' });
        prismaMock.user.update.mockRejectedValueOnce(failure);

        await expect(claimUsername(USER_ID, 'ada_lovelace', 30)).rejects.toBe(failure);

        expect(h.updateOnboardingRecord).not.toHaveBeenCalled();
        expect(h.refreshUsernames).not.toHaveBeenCalled();
    });
});

// Fix: renaming a username orphans the previously pushed
// profiles/{oldUsername}.json snapshot on the public CDN. claimUsername
// already reads the current username, so it deletes that old key (only
// that key) after a successful rename, best-effort: a delete failure is
// swallowed and logged and never fails the claim.
describe('claimUsername stale profile snapshot cleanup', () => {
    it('deletes profiles/{oldUsername}.json after a successful rename', async () => {
        await expect(claimUsername(USER_ID, 'ada_lovelace', 30)).resolves.toBe('ada_lovelace');

        expect(h.deleteFromR2).toHaveBeenCalledTimes(1);
        expect(h.deleteFromR2).toHaveBeenCalledWith('profiles/old_name.json');
        expect(h.loggerWarn).not.toHaveBeenCalled();
    });

    it('does not delete anything on a first claim (no previous username, no snapshot)', async () => {
        currentUser = { username: null, usernameUpdatedAt: null, firebase_uid: null };

        await expect(claimUsername(USER_ID, 'ada_lovelace', 30)).resolves.toBe('ada_lovelace');

        expect(h.deleteFromR2).not.toHaveBeenCalled();
    });

    it('does not delete anything when re-claiming the current username', async () => {
        currentUser = { username: 'ada_lovelace', usernameUpdatedAt: null, firebase_uid: 'fb-uid-1' };
        existingUser = { id: USER_ID };

        await expect(claimUsername(USER_ID, 'ada_lovelace', 30)).resolves.toBe('ada_lovelace');

        expect(h.deleteFromR2).not.toHaveBeenCalled();
    });

    it('swallows a stale-snapshot delete failure, logs it, and still completes the claim', async () => {
        const deleteError = new Error('r2 down');
        h.deleteFromR2.mockRejectedValue(deleteError);

        await expect(claimUsername(USER_ID, 'ada_lovelace', 30)).resolves.toBe('ada_lovelace');

        expect(h.deleteFromR2).toHaveBeenCalledWith('profiles/old_name.json');
        expect(h.loggerWarn).toHaveBeenCalledTimes(1);
        expect(h.loggerWarn).toHaveBeenCalledWith(
            '[ProfileService] claimUsername stale profile snapshot delete failed — non-fatal',
            deleteError
        );
        expect(h.updateOnboardingRecord).toHaveBeenCalledTimes(1);
        expect(h.refreshUsernames).toHaveBeenCalledTimes(1);
    });

    it('does not delete anything when the claim is rejected as taken', async () => {
        existingUser = { id: 'user-2' };

        await expect(claimUsername(USER_ID, 'ada_lovelace', 30)).rejects.toMatchObject({
            message: 'Username is already taken',
            statusCode: 409,
        });

        expect(h.deleteFromR2).not.toHaveBeenCalled();
    });
});

