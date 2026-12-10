import { env } from '@fresherflow/utils';
import prisma from '../../infrastructure/database/prisma';

/**
 * WebAuthn helpers shared by the admin passkey routes (`routes/admin/auth`)
 * and the user passkey routes (`routes/authPasskeys`).
 *
 * Only the parts that were identical in both files live here. The expected
 * origin allow-lists differ (admin host vs public web), and `getChallenge`
 * differs in whether a failed expired-row delete propagates, so those stay
 * in each route file.
 */
export const RP_ID = env.RP_ID || 'localhost';

const CHALLENGE_TTL_MS = 10 * 60 * 1000;

export function normalizeOrigin(value: string): string | null {
    const trimmed = value.trim();
    if (!trimmed) return null;
    try {
        return new URL(trimmed).origin;
    } catch {
        try {
            return new URL(`https://${trimmed}`).origin;
        } catch {
            return null;
        }
    }
}

export async function setChallenge(key: string, userId: string, type: 'reg' | 'auth', challenge: string) {
    const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);
    await prisma.webAuthnChallenge.upsert({
        where: { key },
        update: { challenge, type, expiresAt },
        create: { key, userId, challenge, type, expiresAt }
    });
}

export async function clearChallenge(key: string) {
    await prisma.webAuthnChallenge.delete({ where: { key } }).catch(() => undefined);
}