import express, { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth, optionalAuth, requireVerifiedAuth } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { educationSchema, preferencesSchema, readinessSchema, demographicsSchema, contributionSchema, profileUpdateSchema } from '../utils/validation';
import { ProfileService } from '../infrastructure/services/platform/profile.service';
import { AppError } from '../middleware/errorHandler';
import { createRateLimiter } from '../middleware/rateLimit';
import { profileBoostEndsAt, env } from '@fresherflow/utils';
import { claimUsernameSchema } from '@fresherflow/types';

const router: Router = express.Router();

// Publishing rebuilds and uploads the public profile payload; keep it bounded.
const publishLimiter = createRateLimiter({
    windowMs: 60 * 60 * 1000,
    max: 30,
    message: 'Too many publish attempts. Please try again later.',
    keyPrefix: 'profile-publish',
});

// Reads stay lenient (120/min, like communityReadLimiter); profile writes are
// stricter (60/min, like applicationWriteLimiter). Limiter sits before auth,
// matching the publishLimiter pattern above.
const profileReadLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 120,
    message: 'Too many requests. Please try again in a minute.',
    keyPrefix: 'profile-read',
});

const profileWriteLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 60,
    message: 'Too many profile updates. Please slow down.',
    keyPrefix: 'profile-write',
});

// GET /api/profile
router.get('/', profileReadLimiter, requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
        const profile = await ProfileService.getProfile(req.userId as string);
        res.json({ profile });
    } catch (error) {
        next(error);
    }
});

// PUT /api/profile - Comprehensive update
router.put('/', profileWriteLimiter, requireAuth, validate(profileUpdateSchema), async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { profile, newCompletion } = await ProfileService.updateProfile(req.userId as string, req.body);
        res.json({
            profile,
            message: `Profile synchronized. Completion: ${newCompletion}%`
        });
    } catch (error) {
        next(error);
    }
});

// PATCH /api/profile/visibility
router.patch('/visibility', profileWriteLimiter, requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { visibility } = req.body;
        const allowed = ['PUBLIC', 'UNLISTED', 'PRIVATE'];
        if (!visibility || !allowed.includes(visibility)) {
            return next(new AppError('visibility must be PUBLIC, UNLISTED, or PRIVATE', 400));
        }
        const { profile } = await ProfileService.updateProfile(req.userId as string, { visibility });
        res.json({ profile, message: `Visibility updated to ${visibility}` });
    } catch (error) {
        next(error);
    }
});

// POST /api/profile/publish
router.post('/publish', publishLimiter, requireVerifiedAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { publishedAt } = await ProfileService.publishProfile(req.userId as string);
        res.json({
            publishedAt: publishedAt.toISOString(),
            // Publishing is permanent — the URL keeps working from here on. This only bounds
            // the boost (recruiter-directory presence), which the owner can renew any time.
            boostedUntil: profileBoostEndsAt(publishedAt).toISOString(),
        });
    } catch (error) {
        next(error);
    }
});



// PUT /api/profile/education
router.put('/education', profileWriteLimiter, requireAuth, validate(educationSchema.extend({ fullName: z.string().min(1, 'Full name is required').optional() })), async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { profile, newCompletion } = await ProfileService.updateEducation(req.userId as string, req.body);
        res.json({
            profile,
            message: `Profile updated. Completion: ${newCompletion}%`
        });
    } catch (error) {
        next(error);
    }
});

// PUT /api/profile/preferences
router.put('/preferences', profileWriteLimiter, requireAuth, validate(preferencesSchema), async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { profile, newCompletion } = await ProfileService.updatePreferences(req.userId as string, req.body);
        res.json({
            profile,
            message: `Profile updated. Completion: ${newCompletion}%`
        });
    } catch (error) {
        next(error);
    }
});

// PUT /api/profile/readiness
router.put('/readiness', profileWriteLimiter, requireAuth, validate(readinessSchema), async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { profile, newCompletion } = await ProfileService.updateReadiness(req.userId as string, req.body);
        res.json({
            profile,
            message: `Profile updated. Completion: ${newCompletion}%`
        });
    } catch (error) {
        next(error);
    }
});

// PUT /api/profile/demographics
router.put('/demographics', profileWriteLimiter, requireAuth, validate(demographicsSchema), async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { profile, newCompletion } = await ProfileService.updateDemographics(req.userId as string, req.body);
        res.json({
            profile,
            message: `Profile updated. Completion: ${newCompletion}%`
        });
    } catch (error) {
        next(error);
    }
});

// GET /api/profile/completion
router.get('/completion', profileReadLimiter, requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
        const completion = await ProfileService.getCompletion(req.userId as string);
        res.json(completion);
    } catch (error) {
        next(error);
    }
});

// POST /api/profile/push-token
router.post('/push-token', profileWriteLimiter, requireAuth, validate(z.object({
    token: z.string().min(1).max(500),
    platform: z.enum(['expo', 'fcm', 'apns', 'native']).optional(),
})), async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { token, platform } = req.body;
        if (!token) {
            return next(new AppError('Push token is required', 400));
        }

        await ProfileService.registerPushToken(req.userId as string, token, platform, req.headers['user-agent']);
        res.json({ success: true, message: 'Push token registered' });
    } catch (error) {
        next(error);
    }
});

// GET /api/profile/shares
router.get('/shares', profileReadLimiter, requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
        const page = parseInt(req.query.page as string) || 1;
        const limit = 20;
        const result = await ProfileService.getShares(req.userId as string, page, limit);
        res.json(result);
    } catch (error) {
        next(error);
    }
});

// POST /api/profile/shares
router.post('/shares', profileWriteLimiter, requireAuth, validate(contributionSchema), async (req: Request, res: Response, next: NextFunction) => {
    try {
        const share = await ProfileService.createShare(req.userId as string, req.body);
        res.status(201).json({
            success: true,
            message: 'Share received! Our team will review and publish it soon.',
            share
        });
    } catch (error) {
        next(error);
    }
});

// GET /api/profile/username/check
router.get('/username/check', profileReadLimiter, optionalAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
        const username = (req.query.username as string)?.toLowerCase();
        // Fix: invalid-reason covers the same 3-20 + pattern rules as claimUsername / routes/username.ts, instead of only <3.
        let reason: string | undefined;
        if (!username || username.length < 3) reason = 'Too short';
        else if (username.length > 20) reason = 'Too long';
        else if (!/^[a-z0-9_]+$/.test(username)) reason = 'Invalid characters';
        if (reason) {
            return res.json({ available: false, reason });
        }
        const available = await ProfileService.checkUsername(username);
        res.json({ available });
    } catch (error) {
        next(error);
    }
});

// POST /api/profile/username/claim
// Fix: canonical claimUsernameSchema from @fresherflow/types (3-20, lowercase-only), same as routes/username.ts — was max 30 + uppercase allowed here.
router.post('/username/claim', profileWriteLimiter, requireVerifiedAuth, validate(claimUsernameSchema), async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { username } = req.body;
        const cooldownDays = Number(env.USERNAME_COOLDOWN_DAYS || 30);
        const claimed = await ProfileService.claimUsername(req.userId as string, username, cooldownDays);
        res.json({
            success: true,
            username: claimed,
            message: 'Username claimed successfully'
        });
    } catch (error) {
        next(error);
    }
});

// GET /api/profile/public/:username
router.get('/public/:username', profileReadLimiter, optionalAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
        const username = req.params.username as string;
        const result = await ProfileService.getPublicProfileByUsername(username);
        res.json(result);
    } catch (error) {
        next(error);
    }
});

// Backward-compatible aliases
router.get('/contributions', requireAuth, (req, res, _next) => {
    res.redirect(301, '/api/profile/shares');
});

export default router;
