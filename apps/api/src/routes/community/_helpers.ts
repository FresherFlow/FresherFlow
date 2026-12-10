import { Request, Response, NextFunction, RequestHandler } from 'express';
import { AppError } from '../../middleware/errorHandler';

/**
 * Route helpers shared by the community route files. Only the parts that
 * were identical in `communityPosts.ts` and `interviews.ts` live here;
 * each route keeps its own schemas, limiters and handlers.
 */
export const asyncHandler =
    (handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
        (req, res, next) => {
            handler(req, res, next).catch(next);
        };

export function requireMember(req: Request, next: NextFunction): string | null {
    if (!req.userId || req.isAnonymous) {
        next(new AppError('Sign in required', 401));
        return null;
    }
    return req.userId;
}