import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * AuthService (platform/auth.service.ts) — the module behind every sign-in
 * path: Google ID token, email OTP, and the Firebase handshake.
 *
 * Before this suite the file sat at 7% line coverage (7/100 lines, 0%
 * functions) in the serial full-suite run: the auth route suites mock
 * AuthService away (helpers/authFixtures), so none of its branches ever ran.
 *
 * Seams: the public AuthService statics observed at the mocked Prisma
 * boundary and the mocked google-auth-library OAuth2Client. The in-memory
 * OTP/attempt stores are module-private, so they are exercised only through
 * generateOtp -> verifyOtp sequences (with fake timers for the 10-minute
 * expiry and the 6-hour lockout). Expected values are independent literals
 * (status codes, messages, prisma argument shapes), not recomputations.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        user: {
            findUnique: vi.fn(),
            findFirst: vi.fn(),
            upsert: vi.fn(),
            update: vi.fn(),
            create: vi.fn(),
        },
    };
    const verifyIdTokenMock = vi.fn();
    return { prismaMock, verifyIdTokenMock };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
    prisma: h.prismaMock,
}));

vi.mock('@fresherflow/database', async () => ({
    ...(await import('./helpers/dbEnums')),
    prisma: h.prismaMock,
    redis: {},
}));

vi.mock('google-auth-library', () => ({
    OAuth2Client: class {
        verifyIdToken = h.verifyIdTokenMock;
    },
}));

import { AuthService } from '../infrastructure/services/platform/auth.service';

const { prismaMock, verifyIdTokenMock } = h;

// Referral alphabet excludes I, O, 0 and 1 (REF_CHARS in the service).
const REF_CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;
const REF_CODE_8_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/;

function userRow(overrides: Record<string, unknown> = {}) {
    return {
        id: 'user-1',
        email: 'someone@example.com',
        fullName: 'Some One',
        isAnonymous: false,
        profile: { completionPercentage: 0 },
        organizationMemberships: [],
        ...overrides,
    };
}

/** uniqueReferralCode's existence probe returns null (code is free). */
function referralCodeIsFree() {
    prismaMock.user.findFirst.mockResolvedValue(null);
}

/**
 * Sequence for a brand-new user who arrived with a referral code:
 * uniqueReferralCode probe (free) then bindReferral's referrer lookup.
 */
function referralSequence(referrer: { id: string } | null) {
    prismaMock.user.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(referrer);
}

beforeEach(() => {
    vi.clearAllMocks();
    referralCodeIsFree();
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.user.upsert.mockResolvedValue(userRow({ id: 'user-new' }));
    prismaMock.user.update.mockResolvedValue(userRow());
    prismaMock.user.create.mockResolvedValue(userRow({ id: 'user-new' }));
    verifyIdTokenMock.mockReset();
});

describe('verifyOtp', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('rejects with no OTP requested and never touches prisma', async () => {
        await expect(AuthService.verifyOtp('never-requested@example.com', '123456')).rejects.toThrow(
            'No OTP found or expired'
        );
        expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
        expect(prismaMock.user.upsert).not.toHaveBeenCalled();
    });

    it('rejects a wrong code with 401 and does not touch prisma', async () => {
        const email = 'wrong-code@example.com';
        const code = AuthService.generateOtp(email);
        const wrong = code === '000000' ? '111111' : '000000';

        await expect(AuthService.verifyOtp(email, wrong)).rejects.toMatchObject({
            message: 'Invalid verification code',
            statusCode: 401,
        });
        expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
        expect(prismaMock.user.upsert).not.toHaveBeenCalled();
    });

    it('accepts the generated code for an existing user, lowercases the email, and consumes the OTP', async () => {
        const email = 'Existing.User@Example.COM';
        prismaMock.user.findUnique.mockResolvedValue(userRow({ id: 'user-existing' }));
        prismaMock.user.upsert.mockResolvedValue(userRow({ id: 'user-existing' }));

        const code = AuthService.generateOtp(email);
        const result = await AuthService.verifyOtp(email, code);

        expect(result.isNewUser).toBe(false);
        expect(result.user.id).toBe('user-existing');
        expect(prismaMock.user.findUnique).toHaveBeenCalledWith({
            where: { email: 'existing.user@example.com' },
        });
        expect(prismaMock.user.upsert).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { email: 'existing.user@example.com' },
                update: {},
                create: expect.objectContaining({
                    email: 'existing.user@example.com',
                    fullName: 'Existing.User',
                    profile: { create: { completionPercentage: 0 } },
                }),
            })
        );
        const createArg = prismaMock.user.upsert.mock.calls.at(-1)?.[0].create;
        // Existing user: no referral-code probe was wasted on a code the
        // create arm will never use, and no code is minted for it.
        expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
        expect(createArg.referralCode).toBeUndefined();
        // Not a new user: no referral binding write.
        expect(prismaMock.user.update).not.toHaveBeenCalled();

        // The OTP is single-use: the same code now reads as "no OTP".
        await expect(AuthService.verifyOtp(email, code)).rejects.toThrow('No OTP found or expired');
    });

    it('passes firebase_uid through to both upsert arms when given', async () => {
        const email = 'firebase-otp@example.com';
        prismaMock.user.findUnique.mockResolvedValue(userRow({ id: 'user-existing' }));
        prismaMock.user.upsert.mockResolvedValue(userRow({ id: 'user-existing' }));

        const code = AuthService.generateOtp(email);
        await AuthService.verifyOtp(email, code, undefined, 'fb-uid-42');

        const upsertArg = prismaMock.user.upsert.mock.calls.at(-1)?.[0];
        expect(upsertArg.update).toEqual({ firebase_uid: 'fb-uid-42' });
        expect(upsertArg.create).toEqual(expect.objectContaining({ firebase_uid: 'fb-uid-42' }));
    });

    it('creates a new user on first OTP sign-in and binds a valid referrer (uppercased lookup)', async () => {
        const email = 'brand-new@example.com';
        referralSequence({ id: 'referrer-1' });
        prismaMock.user.upsert.mockResolvedValue(userRow({ id: 'user-new', email }));

        const code = AuthService.generateOtp(email);
        const result = await AuthService.verifyOtp(email, code, 'abc123');

        expect(result.isNewUser).toBe(true);
        // Second findFirst is bindReferral's lookup, with the code uppercased.
        expect(prismaMock.user.findFirst).toHaveBeenNthCalledWith(2, {
            where: { referralCode: 'ABC123' },
            select: { id: true },
        });
        expect(prismaMock.user.update).toHaveBeenCalledWith({
            where: { id: 'user-new' },
            data: { referredByUserId: 'referrer-1', referredAt: expect.any(Date) },
        });
    });

    it('does not bind when the referral code matches nobody', async () => {
        const email = 'unknown-ref@example.com';
        referralSequence(null);

        const code = AuthService.generateOtp(email);
        const result = await AuthService.verifyOtp(email, code, 'NOPE99');

        expect(result.isNewUser).toBe(true);
        expect(prismaMock.user.update).not.toHaveBeenCalled();
    });

    it('does not bind a self-referral (referrer is the user just created)', async () => {
        const email = 'self-ref@example.com';
        referralSequence({ id: 'user-new' });
        prismaMock.user.upsert.mockResolvedValue(userRow({ id: 'user-new', email }));

        const code = AuthService.generateOtp(email);
        await AuthService.verifyOtp(email, code, 'SELF01');

        expect(prismaMock.user.update).not.toHaveBeenCalled();
    });

    it('skips the referrer lookup entirely when no ref code is supplied', async () => {
        const email = 'no-ref@example.com';

        const code = AuthService.generateOtp(email);
        const result = await AuthService.verifyOtp(email, code);

        expect(result.isNewUser).toBe(true);
        // Only uniqueReferralCode's probe ran; bindReferral early-returned.
        expect(prismaMock.user.findFirst).toHaveBeenCalledTimes(1);
        expect(prismaMock.user.update).not.toHaveBeenCalled();
    });

    it('retries referral-code generation on collision and stores the first free code', async () => {
        const email = 'collision@example.com';
        prismaMock.user.findFirst
            .mockResolvedValueOnce({ id: 'taken-1' })
            .mockResolvedValueOnce({ id: 'taken-2' })
            .mockResolvedValue(null);

        const code = AuthService.generateOtp(email);
        await AuthService.verifyOtp(email, code);

        expect(prismaMock.user.findFirst).toHaveBeenCalledTimes(3);
        const probedCodes = prismaMock.user.findFirst.mock.calls.map(
            (c: [{ where: { referralCode: string } }]) => c[0].where.referralCode
        );
        const storedCode = prismaMock.user.upsert.mock.calls.at(-1)?.[0].create.referralCode;
        // The stored code is the one the final (free) probe checked.
        expect(storedCode).toBe(probedCodes[2]);
        expect(storedCode).toMatch(REF_CODE_RE);
    });

    it('escalates to a checked 8-char code after 10 collisions instead of returning an unverified fallback', async () => {
        const email = 'all-collide@example.com';
        for (let i = 0; i < 10; i++) {
            prismaMock.user.findFirst.mockResolvedValueOnce({ id: 'taken' });
        }
        prismaMock.user.findFirst.mockResolvedValueOnce(null);

        const code = AuthService.generateOtp(email);
        await AuthService.verifyOtp(email, code);

        expect(prismaMock.user.findFirst).toHaveBeenCalledTimes(11);
        const probedCodes = prismaMock.user.findFirst.mock.calls.map(
            (c: [{ where: { referralCode: string } }]) => c[0].where.referralCode
        );
        expect(probedCodes.slice(0, 10).every((c: string) => REF_CODE_RE.test(c))).toBe(true);
        const storedCode = prismaMock.user.upsert.mock.calls.at(-1)?.[0].create.referralCode;
        expect(storedCode).toBe(probedCodes[10]);
        expect(storedCode).toMatch(REF_CODE_8_RE);
    });

    it('fails cleanly (and never writes a taken code) when every probed code collides', async () => {
        const email = 'every-collide@example.com';
        prismaMock.user.findFirst.mockResolvedValue({ id: 'taken' });

        const code = AuthService.generateOtp(email);
        await expect(AuthService.verifyOtp(email, code)).rejects.toThrow(
            'Failed to generate a unique referral code'
        );
        expect(prismaMock.user.findFirst).toHaveBeenCalledTimes(30);
        const probedLengths = prismaMock.user.findFirst.mock.calls.map(
            (c: [{ where: { referralCode: string } }]) => c[0].where.referralCode.length
        );
        expect(probedLengths.slice(0, 10)).toEqual(Array(10).fill(6));
        expect(probedLengths.slice(10, 20)).toEqual(Array(10).fill(8));
        expect(probedLengths.slice(20)).toEqual(Array(10).fill(10));
        expect(prismaMock.user.upsert).not.toHaveBeenCalled();
    });

    it('consumes the OTP synchronously before any DB await, so concurrent double-verify cannot both succeed', async () => {
        const email = 'concurrent@example.com';
        const code = AuthService.generateOtp(email);
        const first = AuthService.verifyOtp(email, code);
        const second = AuthService.verifyOtp(email, code);
        const results = await Promise.allSettled([first, second]);
        expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
        const rejected = results[1];
        if (rejected.status === 'rejected') {
            expect(rejected.reason).toMatchObject({ message: 'No OTP found or expired' });
        }
        expect(prismaMock.user.upsert).toHaveBeenCalledTimes(1);
    });

    it('consumes the OTP before the DB write, so a DB failure requires requesting a fresh code (deliberate delete-first claim)', async () => {
        const email = 'db-failure@example.com';
        prismaMock.user.upsert.mockRejectedValueOnce(new Error('db unavailable'));
        const code = AuthService.generateOtp(email);
        await expect(AuthService.verifyOtp(email, code)).rejects.toThrow('db unavailable');
        await expect(AuthService.verifyOtp(email, code)).rejects.toThrow('No OTP found or expired');
        expect(prismaMock.user.upsert).toHaveBeenCalledTimes(1);
    });

    it('rejects an expired code (10m TTL) and deletes it so a retry reads as missing', async () => {
        const email = 'expired@example.com';
        const code = AuthService.generateOtp(email);

        vi.setSystemTime(new Date('2026-01-01T00:10:00.001Z'));
        await expect(AuthService.verifyOtp(email, code)).rejects.toThrow(
            'OTP expired. Please request a new one.'
        );
        await expect(AuthService.verifyOtp(email, code)).rejects.toThrow('No OTP found or expired');
        expect(prismaMock.user.upsert).not.toHaveBeenCalled();
    });

    it('still accepts the code one millisecond before expiry', async () => {
        const email = 'just-in-time@example.com';
        prismaMock.user.findUnique.mockResolvedValue(userRow({ id: 'user-existing' }));
        prismaMock.user.upsert.mockResolvedValue(userRow({ id: 'user-existing' }));

        const code = AuthService.generateOtp(email);
        vi.setSystemTime(new Date('2026-01-01T00:09:59.999Z'));

        await expect(AuthService.verifyOtp(email, code)).resolves.toMatchObject({ isNewUser: false });
    });

    it('locks out after 5 wrong attempts: 5th is 429, correct code and resend are refused while locked', async () => {
        const email = 'lockout@example.com';
        const code = AuthService.generateOtp(email);
        const wrong = code === '000000' ? '111111' : '000000';

        for (let i = 0; i < 4; i++) {
            await expect(AuthService.verifyOtp(email, wrong)).rejects.toMatchObject({
                message: 'Invalid verification code',
                statusCode: 401,
            });
        }
        // 5th wrong attempt trips the lock and reports 429 instead of 401.
        await expect(AuthService.verifyOtp(email, wrong)).rejects.toMatchObject({
            message: 'Too many failed attempts. Try again later.',
            statusCode: 429,
        });
        // Even the correct code is refused while locked.
        await expect(AuthService.verifyOtp(email, code)).rejects.toMatchObject({
            message: 'Too many failed attempts. Try again later.',
            statusCode: 429,
        });
        // Resend is refused too, with the remaining lock time (6h) in the message.
        expect(() => AuthService.generateOtp(email)).toThrowError(
            expect.objectContaining({
                message: 'Too many failed attempts. Try again in 6h.',
                statusCode: 429,
            })
        );
        expect(prismaMock.user.upsert).not.toHaveBeenCalled();
    });

    it('lifts the lockout after 6h and lets the user request and redeem a fresh code', async () => {
        const email = 'lock-expiry@example.com';
        const code = AuthService.generateOtp(email);
        const wrong = code === '000000' ? '111111' : '000000';
        for (let i = 0; i < 5; i++) {
            await AuthService.verifyOtp(email, wrong).catch(() => undefined);
        }

        vi.setSystemTime(new Date('2026-01-01T06:00:00.001Z'));
        const freshCode = AuthService.generateOtp(email);
        expect(freshCode).toMatch(/^\d{6}$/);

        prismaMock.user.findUnique.mockResolvedValue(userRow({ id: 'user-existing' }));
        prismaMock.user.upsert.mockResolvedValue(userRow({ id: 'user-existing' }));
        await expect(AuthService.verifyOtp(email, freshCode)).resolves.toMatchObject({ isNewUser: false });
    });

    it('resending a code resets the failed-attempt counter and invalidates the old code', async () => {
        const email = 'resend@example.com';
        const firstCode = AuthService.generateOtp(email);
        const wrongFor = (good: string) => (good === '000000' ? '111111' : '000000');

        for (let i = 0; i < 4; i++) {
            await expect(AuthService.verifyOtp(email, wrongFor(firstCode))).rejects.toMatchObject({ statusCode: 401 });
        }

        const secondCode = AuthService.generateOtp(email);
        // Old code no longer matches the stored one: a plain 401, not the 429
        // the fifth failure would have produced had the counter survived.
        await expect(
            AuthService.verifyOtp(email, firstCode === secondCode ? wrongFor(secondCode) : firstCode)
        ).rejects.toMatchObject({ message: 'Invalid verification code', statusCode: 401 });
    });

    it('generates only 6-digit codes in [100000, 999999]', () => {
        for (let i = 0; i < 20; i++) {
            const code = AuthService.generateOtp(`range-${i}@example.com`);
            expect(code).toMatch(/^\d{6}$/);
            const n = Number(code);
            expect(n).toBeGreaterThanOrEqual(100000);
            expect(n).toBeLessThanOrEqual(999999);
        }
    });
});

describe('verifyGoogleIdToken', () => {
    function googlePayload(payload: Record<string, unknown> | null) {
        verifyIdTokenMock.mockResolvedValue({ getPayload: () => payload });
    }

    it('rejects when the token payload is null and never touches prisma', async () => {
        googlePayload(null);

        await expect(AuthService.verifyGoogleIdToken('bad-token')).rejects.toThrow('Invalid Google Token');
        expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
        expect(prismaMock.user.upsert).not.toHaveBeenCalled();
    });

    it('rejects when the payload carries no email', async () => {
        googlePayload({ name: 'No Email' });

        await expect(AuthService.verifyGoogleIdToken('bad-token')).rejects.toThrow('Invalid Google Token');
        expect(prismaMock.user.upsert).not.toHaveBeenCalled();
    });

    it('signs in an existing user: lowercased lookup, payload name kept, no referral binding', async () => {
        googlePayload({ email: 'Mixed.Case@Example.com', name: 'Mixed Case' });
        prismaMock.user.findUnique.mockResolvedValue(userRow({ id: 'user-existing' }));
        prismaMock.user.upsert.mockResolvedValue(userRow({ id: 'user-existing' }));

        const result = await AuthService.verifyGoogleIdToken('google-token', 'REF999');

        expect(verifyIdTokenMock).toHaveBeenCalledWith(
            expect.objectContaining({ idToken: 'google-token' })
        );
        expect(result.isNewUser).toBe(false);
        expect(prismaMock.user.findUnique).toHaveBeenCalledWith({
            where: { email: 'mixed.case@example.com' },
        });
        const upsertArg = prismaMock.user.upsert.mock.calls.at(-1)?.[0];
        expect(upsertArg.update).toEqual({});
        expect(upsertArg.create).toEqual(
            expect.objectContaining({
                email: 'mixed.case@example.com',
                fullName: 'Mixed Case',
                profile: { create: { completionPercentage: 0 } },
            })
        );
        // Existing user: no referral-code probe, and no code minted for the unused create arm.
        expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
        expect(upsertArg.create.referralCode).toBeUndefined();
        // Existing user: bindReferral is not reached for the supplied code.
        expect(prismaMock.user.update).not.toHaveBeenCalled();
    });

    it('creates a new user, falling back to the email local-part when Google sends no name, and binds the referrer', async () => {
        googlePayload({ email: 'Jane.Doe@Example.com' });
        referralSequence({ id: 'referrer-9' });
        prismaMock.user.upsert.mockResolvedValue(userRow({ id: 'user-new' }));

        const result = await AuthService.verifyGoogleIdToken('google-token', 'ref9x');

        expect(result.isNewUser).toBe(true);
        const upsertArg = prismaMock.user.upsert.mock.calls.at(-1)?.[0];
        expect(upsertArg.create).toEqual(
            expect.objectContaining({ email: 'jane.doe@example.com', fullName: 'jane.doe' })
        );
        expect(prismaMock.user.findFirst).toHaveBeenNthCalledWith(2, {
            where: { referralCode: 'REF9X' },
            select: { id: true },
        });
        expect(prismaMock.user.update).toHaveBeenCalledWith({
            where: { id: 'user-new' },
            data: { referredByUserId: 'referrer-9', referredAt: expect.any(Date) },
        });
    });

    it('threads firebase_uid into both upsert arms', async () => {
        googlePayload({ email: 'fb-google@example.com', name: 'Fb Google' });
        prismaMock.user.findUnique.mockResolvedValue(userRow({ id: 'user-existing' }));
        prismaMock.user.upsert.mockResolvedValue(userRow({ id: 'user-existing' }));

        await AuthService.verifyGoogleIdToken('google-token', undefined, 'fb-uid-7');

        const upsertArg = prismaMock.user.upsert.mock.calls.at(-1)?.[0];
        expect(upsertArg.update).toEqual({ firebase_uid: 'fb-uid-7' });
        expect(upsertArg.create).toEqual(expect.objectContaining({ firebase_uid: 'fb-uid-7' }));
    });
});

describe('handshake', () => {
    const INCLUDE = { profile: true, organizationMemberships: { include: { organization: true } } };

    it('returns the firebase_uid match as-is for a registered user and probes nothing else', async () => {
        prismaMock.user.findUnique.mockResolvedValueOnce(userRow({ id: 'user-1', isAnonymous: false }));

        const result = await AuthService.handshake('fb-1', 'New@Example.com', 'New Name', 'REF123');

        expect(result).toMatchObject({ isNewUser: false });
        expect(result.user.id).toBe('user-1');
        expect(prismaMock.user.findUnique).toHaveBeenCalledWith({
            where: { firebase_uid: 'fb-1' },
            include: INCLUDE,
        });
        expect(prismaMock.user.findUnique).toHaveBeenCalledTimes(1);
        expect(prismaMock.user.update).not.toHaveBeenCalled();
        expect(prismaMock.user.create).not.toHaveBeenCalled();
    });

    it('returns an anonymous firebase user unchanged when the handshake carries no email', async () => {
        prismaMock.user.findUnique.mockResolvedValueOnce(userRow({ id: 'anon-1', isAnonymous: true }));

        const result = await AuthService.handshake('fb-anon');

        expect(result.isNewUser).toBe(false);
        expect(prismaMock.user.update).not.toHaveBeenCalled();
        expect(prismaMock.user.create).not.toHaveBeenCalled();
    });

    it('promotes an anonymous firebase user when an email arrives, using the supplied name', async () => {
        prismaMock.user.findUnique.mockResolvedValueOnce(
            userRow({ id: 'anon-1', isAnonymous: true, fullName: 'Old Guest', email: null })
        );
        prismaMock.user.update.mockResolvedValue(userRow({ id: 'anon-1', isAnonymous: false }));

        const result = await AuthService.handshake('fb-anon-2', 'Promoted@Example.com', 'Promoted Name');

        expect(result.isNewUser).toBe(false);
        expect(prismaMock.user.update).toHaveBeenCalledWith({
            where: { id: 'anon-1' },
            data: { email: 'promoted@example.com', fullName: 'Promoted Name', isAnonymous: false },
            include: INCLUDE,
        });
        expect(prismaMock.user.create).not.toHaveBeenCalled();
        expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
        expect(prismaMock.user.update).toHaveBeenCalledTimes(1);
    });

    it('binds the referrer when an anonymous promotion carries a ref code', async () => {
        prismaMock.user.findUnique.mockResolvedValueOnce(
            userRow({ id: 'anon-1', isAnonymous: true, fullName: 'Old Guest', email: null })
        );
        prismaMock.user.findFirst.mockResolvedValueOnce({ id: 'referrer-7' });
        prismaMock.user.update
            .mockResolvedValueOnce(userRow({ id: 'anon-1', isAnonymous: false }))
            .mockResolvedValueOnce(userRow({ id: 'anon-1', isAnonymous: false }));

        const result = await AuthService.handshake('fb-anon-ref', 'Promoted@Example.com', 'Promoted Name', 'friend7');

        expect(result.isNewUser).toBe(false);
        expect(prismaMock.user.update).toHaveBeenCalledTimes(2);
        expect(prismaMock.user.update).toHaveBeenNthCalledWith(1, {
            where: { id: 'anon-1' },
            data: { email: 'promoted@example.com', fullName: 'Promoted Name', isAnonymous: false },
            include: INCLUDE,
        });
        expect(prismaMock.user.findFirst).toHaveBeenCalledWith({
            where: { referralCode: 'FRIEND7' },
            select: { id: true },
        });
        expect(prismaMock.user.update).toHaveBeenNthCalledWith(2, {
            where: { id: 'anon-1' },
            data: { referredByUserId: 'referrer-7', referredAt: expect.any(Date) },
        });
        expect(prismaMock.user.create).not.toHaveBeenCalled();
    });

    it('promotion falls back to the existing fullName, then the email local-part', async () => {
        prismaMock.user.findUnique.mockResolvedValueOnce(
            userRow({ id: 'anon-2', isAnonymous: true, fullName: 'Kept Name', email: null })
        );
        prismaMock.user.update.mockResolvedValue(userRow({ id: 'anon-2', isAnonymous: false }));

        await AuthService.handshake('fb-anon-3', 'second@example.com');
        expect(prismaMock.user.update.mock.calls.at(-1)?.[0].data.fullName).toBe('Kept Name');

        vi.clearAllMocks();
        referralCodeIsFree();
        prismaMock.user.findUnique.mockResolvedValueOnce(
            userRow({ id: 'anon-3', isAnonymous: true, fullName: null, email: null })
        );
        prismaMock.user.update.mockResolvedValue(userRow({ id: 'anon-3', isAnonymous: false }));

        await AuthService.handshake('fb-anon-4', 'local.part@example.com');
        expect(prismaMock.user.update.mock.calls.at(-1)?.[0].data.fullName).toBe('local.part');
    });

    it('links a firebase uid to an existing email account instead of creating a duplicate', async () => {
        prismaMock.user.findUnique
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce(userRow({ id: 'email-user', email: 'link@example.com' }));
        prismaMock.user.update.mockResolvedValue(userRow({ id: 'email-user' }));

        const result = await AuthService.handshake('fb-link', 'LINK@Example.com', 'Link Name', 'REF777');

        expect(result.isNewUser).toBe(false);
        expect(prismaMock.user.findUnique).toHaveBeenNthCalledWith(2, {
            where: { email: 'link@example.com' },
            include: INCLUDE,
        });
        expect(prismaMock.user.update).toHaveBeenCalledWith({
            where: { id: 'email-user' },
            data: { firebase_uid: 'fb-link' },
            include: INCLUDE,
        });
        expect(prismaMock.user.create).not.toHaveBeenCalled();
    });

    it('creates a guest (anonymous, no email, Guest name) when nothing matches and no email is supplied', async () => {
        prismaMock.user.findUnique.mockResolvedValue(null);
        prismaMock.user.create.mockResolvedValue(userRow({ id: 'guest-1', isAnonymous: true }));

        const result = await AuthService.handshake('fb-guest');

        expect(result.isNewUser).toBe(true);
        // No email: the by-email probe is skipped (exactly one findUnique).
        expect(prismaMock.user.findUnique).toHaveBeenCalledTimes(1);
        const createArg = prismaMock.user.create.mock.calls.at(-1)?.[0];
        expect(createArg.data).toEqual(
            expect.objectContaining({
                firebase_uid: 'fb-guest',
                email: undefined,
                fullName: 'Guest',
                isAnonymous: true,
                profile: { create: { completionPercentage: 0 } },
            })
        );
        expect(createArg.data.referralCode).toMatch(REF_CODE_RE);
    });

    it('creates a registered user with the email local-part as name when no name is supplied', async () => {
        prismaMock.user.findUnique.mockResolvedValue(null);
        prismaMock.user.create.mockResolvedValue(userRow({ id: 'user-2' }));

        const result = await AuthService.handshake('fb-reg', 'Fresh@Example.com');

        expect(result.isNewUser).toBe(true);
        const createArg = prismaMock.user.create.mock.calls.at(-1)?.[0];
        expect(createArg.data).toEqual(
            expect.objectContaining({
                email: 'fresh@example.com',
                fullName: 'fresh',
                isAnonymous: false,
            })
        );
    });

    it('binds the referrer for a user created through the handshake', async () => {
        prismaMock.user.findUnique.mockResolvedValue(null);
        referralSequence({ id: 'referrer-5' });
        prismaMock.user.create.mockResolvedValue(userRow({ id: 'user-3' }));
        prismaMock.user.update.mockResolvedValue(userRow({ id: 'user-3' }));

        const result = await AuthService.handshake('fb-ref', 'referred@example.com', 'Referred', 'friend1');

        expect(result.isNewUser).toBe(true);
        expect(prismaMock.user.update).toHaveBeenCalledWith({
            where: { id: 'user-3' },
            data: { referredByUserId: 'referrer-5', referredAt: expect.any(Date) },
        });
    });
});
