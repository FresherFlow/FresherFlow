/**
 * Platform routing for a stored PushSubscription row, shared by the two
 * consumers (push.service.ts, push-notification.service.ts) so the mapping
 * cannot drift between them again.
 *
 * Row shapes in the wild (one per writer):
 * - Expo: profilePush.service with platform 'expo' -> p256dh 'EXPO',
 *   auth 'NONE', endpoint = Expo push token.
 * - Web: POST /alerts/push/subscribe -> endpoint is a push-service URL
 *   (validated as a URL at write time) and p256dh/auth are the browser's
 *   real subscription keys.
 * - Native: profilePush.service for fcm/apns/native -> p256dh 'NATIVE',
 *   endpoint = device token. No sender for these rows exists: the queue
 *   worker speaks only Expo and webpush, and the admin FCM broadcast reads
 *   DeviceToken rows (registered via /api/device-token), never
 *   PushSubscription rows. Consumers must skip them (null) instead of
 *   feeding a device token to webpush as a web subscription.
 *
 * The EXPO check runs before the auth marker check because the
 * profilePush update path rewrites p256dh without touching auth, so an
 * EXPO row may carry a stale web auth secret — and the Expo send path
 * ignores auth entirely.
 */

export type PushSubscriptionPlatform = 'expo' | 'web';

export function resolvePushSubscriptionPlatform(subscription: {
    endpoint?: string | null;
    p256dh?: string | null;
    auth?: string | null;
}): PushSubscriptionPlatform | null {
    const { endpoint, p256dh, auth } = subscription;

    if (!endpoint || !p256dh || !auth) {
        return null;
    }

    if (p256dh === 'EXPO') {
        return 'expo';
    }

    if (p256dh === 'NATIVE' || auth === 'NONE') {
        return null;
    }

    let url: URL;
    try {
        url = new URL(endpoint);
    } catch {
        return null;
    }

    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        return null;
    }

    return 'web';
}
