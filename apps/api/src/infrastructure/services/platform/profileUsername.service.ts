/**
 * Username availability and claiming extracted from profile.service.ts.
 * The facade in profile.service.ts re-exports these and delegates
 * ProfileService statics to them.
 */

import prisma from '../../database/prisma';
import { AppError } from '../../../middleware/errorHandler';
import { StaticFeedService } from '../opportunity/staticFeed.service';
import { FirebaseDbService } from './firebaseDb.service';
import { deleteStaleProfileSnapshot } from './profilePublic.service';

export async function checkUsername(username: string): Promise<boolean> {
    // Fix: same validity rules as claimUsername (3-20, lowercase/digits/underscore) — invalid names are never available and skip the DB query.
    if (!username || username.length < 3 || username.length > 20 || !/^[a-z0-9_]+$/.test(username)) return false;
    const existing = await prisma.user.findUnique({
        where: { username }
    });
    return !existing;
}

export async function claimUsername(userId: string, username: string, cooldownDays: number): Promise<string> {
    // 1. Basic Validation
    if (!username || username.length < 3 || username.length > 20) {
        throw new AppError('Username must be 3-20 characters', 400);
    }
    if (!/^[a-z0-9_]+$/.test(username)) {
        throw new AppError('Username can only contain lowercase letters, numbers, and underscores', 400);
    }

    // 2. Cooldown Check
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { username: true, usernameUpdatedAt: true, firebase_uid: true }
    });

    // Fix: missing user row is a mapped 404 (mirrors profileCore getProfile), not an unmapped P2025 from the update below.
    if (!user) {
        throw new AppError('Profile not found', 404);
    }

    if (user.usernameUpdatedAt) {
        const lastUpdate = new Date(user.usernameUpdatedAt);
        const now = new Date();
        const daysSinceUpdate = (now.getTime() - lastUpdate.getTime()) / (1000 * 60 * 60 * 24);
        
        if (daysSinceUpdate < cooldownDays) {
            throw new AppError(`Username can only be changed once every ${cooldownDays} days. Please wait ${Math.ceil(cooldownDays - daysSinceUpdate)} more days.`, 403);
        }
    }

    // 3. Availability Check
    const existing = await prisma.user.findUnique({
        where: { username }
    });

    if (existing && existing.id !== userId) {
        throw new AppError('Username is already taken', 409);
    }

    // 4. Update
    // Fix: the username @unique constraint is the real race guard (mirrors the rooms.service P2002 precedent) — no transaction needed: concurrent claims may both pass the cooldown/availability reads, one wins the constraint and the loser maps to the same 409 as a taken name. Firebase sync + static refresh below run only after this succeeds.
    let updatedUser;
    try {
        updatedUser = await prisma.user.update({
            where: { id: userId },
            data: {
                username,
                usernameUpdatedAt: new Date()
            }
        });
    } catch (error) {
        if (typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2002') {
            throw new AppError('Username is already taken', 409);
        }
        throw error;
    }

    // Fix: renaming orphans the previously pushed profiles/{old}.json
    // snapshot on the public CDN. The pre-update username was read above,
    // so delete that one old key here — best-effort only: a failure is
    // swallowed and logged and must never fail the claim. A first claim
    // (previous username null) never pushed a snapshot, and re-claiming
    // the same name must not delete the live snapshot.
    if (user.username && user.username !== updatedUser.username) {
        await deleteStaleProfileSnapshot(
            user.username,
            '[ProfileService] claimUsername stale profile snapshot delete failed — non-fatal'
        );
    }

    // Sync to Firebase RTDB for cold-start caching
    if (user.firebase_uid) {
        void FirebaseDbService.updateOnboardingRecord(user.firebase_uid, {
            username: updatedUser.username,
            skipUsernameSetup: true
        });
    }

    // Regenerate static usernames index instantly
    void StaticFeedService.refreshUsernames();

    return updatedUser.username as string;
}

/**
 * Get public candidate profile by username
 *
 * Enforces ProfileVisibility and returns an explicit allowlist. Never spread
 * `user.profile` directly here: the model also carries dob, gender, category
 * (reservation), isPwBD, isExServicemen and similar PII that must not reach an
 * anonymous caller, and a private profile must not be readable at all.
 */
