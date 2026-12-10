/**
 * Push-token registration extracted from profile.service.ts. The facade
 * in profile.service.ts re-exports this and delegates the ProfileService
 * static to it.
 */

import prisma from '../../database/prisma';

export async function registerPushToken(userId: string, token: string, platform: string, userAgent?: string): Promise<void> {
    await prisma.pushSubscription.upsert({
        where: { userId },
        create: {
            userId,
            endpoint: token,
            p256dh: platform === 'expo' ? 'EXPO' : 'NATIVE',
            auth: 'NONE',
            userAgent
        },
        update: {
            endpoint: token,
            p256dh: platform === 'expo' ? 'EXPO' : 'NATIVE',
            userAgent
        }
    });
}
