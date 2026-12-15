import { env } from '@fresherflow/utils';
import { Router, Request, Response, NextFunction } from 'express';
import prisma from '../infrastructure/database/prisma';
import { requireAuth } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { claimUsernameSchema } from '@fresherflow/types';
import { AppError } from '../middleware/errorHandler';
import { StaticFeedService } from '../infrastructure/services/opportunity/staticFeed.service';
import { deleteStaleProfileSnapshot } from '../infrastructure/services/platform/profilePublic.service';

const router = Router();

/**
 * @route   GET /api/username/check
 * @desc    Check if a username is available
 * @access  Public
 */
router.get('/check', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const username = String(req.query.u || '').toLowerCase();
        
        if (!username || username.length < 3) {
            return res.json({ available: false, reason: 'Username too short' });
        }

        // Same 20-char upper bound as claimUsernameSchema / the profile check route.
        if (username.length > 20) {
            return res.json({ available: false, reason: 'Too long' });
        }

        if (!/^[a-z0-9_]+$/.test(username)) {
            return res.json({ available: false, reason: 'Invalid characters' });
        }

        const existingUser = await prisma.user.findUnique({
            where: { username },
            select: { id: true }
        });

        if (existingUser) {
            return res.json({ available: false, reason: 'Username already taken' });
        }

        res.json({ available: true });
    } catch (error) {
        next(error);
    }
});

/**
 * @route   POST /api/username/claim
 * @desc    Claim or update a username
 * @access  Authenticated
 */
router.post('/claim', requireAuth, validate(claimUsernameSchema), async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { username } = req.body;
        const userId = req.userId as string;

        if (req.isAnonymous) {
            throw new AppError('Guests cannot claim a username. Please sign in first.', 403);
        }

        // Check uniqueness first (fail fast)
        const existing = await prisma.user.findUnique({
            where: { username },
            select: { id: true }
        });

        if (existing && existing.id !== userId) {
            throw new AppError('Username is already taken', 409);
        }

        // Fix: read the current username before the rename overwrites
        // it, so a successful rename can delete the stale snapshot.
        const currentUser = await prisma.user.findUnique({
            where: { id: userId },
            select: { username: true }
        });
        const previousUsername = currentUser?.username ?? null;

        const cooldownDays = Number(env.USERNAME_COOLDOWN_DAYS || 30);
        const cooldownThreshold = new Date(Date.now() - cooldownDays * 24 * 60 * 60 * 1000);

        // Atomic update with cooldown check
        const result = await prisma.user.updateMany({
            where: {
                id: userId,
                OR: [
                    { usernameUpdatedAt: null },
                    { usernameUpdatedAt: { lt: cooldownThreshold } }
                ]
            },
            data: {
                username,
                usernameUpdatedAt: new Date()
            }
        });

        if (result.count === 0) {
            // Check why it failed
            const user = await prisma.user.findUnique({
                where: { id: userId },
                select: { usernameUpdatedAt: true }
            });

            if (user?.usernameUpdatedAt && user.usernameUpdatedAt >= cooldownThreshold) {
                throw new AppError(`You can only change your username once every ${cooldownDays} days`, 429);
            }
            
            throw new AppError('Failed to update username', 500);
        }

        // Fix: a rename orphans profiles/{previousUsername}.json on the
        // public CDN — delete it after the successful update only.
        // First claims and same-name claims have nothing stale to delete.
        if (previousUsername && previousUsername !== username) {
            await deleteStaleProfileSnapshot(previousUsername);
        }

        // Regenerate static usernames index instantly
        void StaticFeedService.refreshUsernames();

        res.json({ success: true, message: 'Username claimed successfully', username });
    } catch (error) {
        // Handle unique constraint violation if race condition occurs between findUnique and updateMany
        // @ts-expect-error - Prisma error code check
        if (error?.code === 'P2002') {
            return next(new AppError('Username is already taken', 409));
        }
        next(error);
    }
});

export default router;
