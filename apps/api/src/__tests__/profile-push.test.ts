import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Push-token slice of profilePush.service.ts (registerPushToken).
 *
 * Before this suite the file sat at 0% line coverage (0/1 lines,
 * 0/1 statements, 0/4 branches, 0/1 functions in the serial
 * coverage run), the lowest feasible non-route module in apps/api:
 * every sibling profile slice (core, shares, username, public) already
 * has a suite. The one highest-risk branch is the platform marker:
 * consumers (push.service.ts, push-notification.service.ts) route on
 * `p256dh === 'EXPO'` to pick the Expo send path in the worker, so an
 * expo token stored without the EXPO marker — or a native token stored
 * with it — silently sends through the wrong pipeline. The expected
 * 'EXPO' / 'NATIVE' literals below come from that consumer contract,
 * not from re-deriving the implementation.
 *
 * Seam: the public export observed at the mocked Prisma boundary
 * (infrastructure/database/prisma), exactly as in
 * profile-username.test.ts. registerPushToken returns void and never
 * swallows an upsert failure, so error propagation is asserted too.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        pushSubscription: {
            upsert: vi.fn(),
        },
    };
    return { prismaMock };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
    prisma: h.prismaMock,
}));

import { registerPushToken } from '../infrastructure/services/platform/profilePush.service';

const { prismaMock } = h;

const USER_ID = 'user-1';
const EXPO_TOKEN = 'ExponentPushToken[AbCdEfGhIjKlMnOpQrStUv]';
const FCM_TOKEN = 'fcm-device-token:APA91bExampleTokenValue1234567890';
const USER_AGENT = 'FresherFlowMobile/1.2.3 (Android 14)';

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.pushSubscription.upsert.mockResolvedValue({ id: 'sub-1', userId: USER_ID });
});

describe('registerPushToken', () => {
    it('stores an expo token with the EXPO marker consumers route on, in both create and update', async () => {
        await expect(registerPushToken(USER_ID, EXPO_TOKEN, 'expo', USER_AGENT)).resolves.toBeUndefined();

        expect(prismaMock.pushSubscription.upsert).toHaveBeenCalledTimes(1);
        expect(prismaMock.pushSubscription.upsert).toHaveBeenCalledWith({
            where: { userId: USER_ID },
            create: {
                userId: USER_ID,
                endpoint: EXPO_TOKEN,
                p256dh: 'EXPO',
                auth: 'NONE',
                userAgent: USER_AGENT,
            },
            update: {
                endpoint: EXPO_TOKEN,
                p256dh: 'EXPO',
                userAgent: USER_AGENT,
            },
        });
    });

    it.each(['fcm', 'apns', 'native'])(
        'stores a %s platform token with the NATIVE marker in both create and update',
        async (platform) => {
            await expect(registerPushToken(USER_ID, FCM_TOKEN, platform, USER_AGENT)).resolves.toBeUndefined();

            expect(prismaMock.pushSubscription.upsert).toHaveBeenCalledTimes(1);
            expect(prismaMock.pushSubscription.upsert).toHaveBeenCalledWith({
                where: { userId: USER_ID },
                create: {
                    userId: USER_ID,
                    endpoint: FCM_TOKEN,
                    p256dh: 'NATIVE',
                    auth: 'NONE',
                    userAgent: USER_AGENT,
                },
                update: {
                    endpoint: FCM_TOKEN,
                    p256dh: 'NATIVE',
                    userAgent: USER_AGENT,
                },
            });
        },
    );

    it('treats a missing platform (the route makes it optional) as a native token', async () => {
        await registerPushToken(USER_ID, FCM_TOKEN, undefined as unknown as string, USER_AGENT);

        const arg = prismaMock.pushSubscription.upsert.mock.calls[0]?.[0];
        expect(arg.create.p256dh).toBe('NATIVE');
        expect(arg.update.p256dh).toBe('NATIVE');
    });

    it('passes an omitted user agent through as undefined on both create and update', async () => {
        await registerPushToken(USER_ID, EXPO_TOKEN, 'expo');

        const arg = prismaMock.pushSubscription.upsert.mock.calls[0]?.[0];
        expect(arg.where).toEqual({ userId: USER_ID });
        expect(arg.create.userId).toBe(USER_ID);
        expect(arg.create.endpoint).toBe(EXPO_TOKEN);
        expect(arg.create.p256dh).toBe('EXPO');
        expect(arg.create.auth).toBe('NONE');
        expect(arg.create.userAgent).toBeUndefined();
        expect(arg.update.endpoint).toBe(EXPO_TOKEN);
        expect(arg.update.p256dh).toBe('EXPO');
        expect(arg.update.userAgent).toBeUndefined();
        // Update must not rewrite the auth marker written at create time.
        expect(arg.update).not.toHaveProperty('auth');
    });

    it('propagates an upsert failure instead of swallowing it', async () => {
        prismaMock.pushSubscription.upsert.mockRejectedValue(new Error('db down'));

        await expect(registerPushToken(USER_ID, EXPO_TOKEN, 'expo', USER_AGENT)).rejects.toThrow('db down');
        expect(prismaMock.pushSubscription.upsert).toHaveBeenCalledTimes(1);
    });
});
