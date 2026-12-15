import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { AppError } from '../../middleware/errorHandler';
import { browseWalkins } from '../../application/opportunity/browseWalkins';

/**
 * HTTP query contract for walk-in discovery, shared by the public route and the
 * internal MCP route. Distinct from `walkinsQuerySchema` in the application
 * service: query strings need coercion, and empty city/q values are allowed here.
 * Each route keeps its own rate limiter because their caps and key prefixes differ.
 */
export const walkinsHttpQuerySchema = z.object({
    city: z.string().trim().max(80).optional(),
    area: z.string().trim().max(80).optional(),
    pincode: z.string().trim().regex(/^[1-9][0-9]{5}$/).optional(),
    q: z.string().trim().max(100).optional(),
    latitude: z.coerce.number().min(-90).max(90).optional(),
    longitude: z.coerce.number().min(-180).max(180).optional(),
    radiusKm: z.coerce.number().min(0.5).max(500).optional(),
    withinDays: z.coerce.number().int().min(1).max(90).optional(),
    skills: z.string().trim().max(200).optional(),
    page: z.coerce.number().int().min(1).max(50).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
}).refine(
    (value) => (value.latitude === undefined) === (value.longitude === undefined),
    { message: 'latitude and longitude must be supplied together', path: ['latitude'] },
);

/** Shared handler: validate the query, browse, and return the ranked result. */
export async function handleBrowseWalkins(req: Request, res: Response, next: NextFunction) {
    try {
        const parsed = walkinsHttpQuerySchema.safeParse(req.query);
        if (!parsed.success) {
            throw new AppError('Invalid query parameters. latitude and longitude must be supplied together.', 400);
        }
        // Internal MCP surface sets req.userId (mcpSurfaceAuth); browseWalkins
        // loads profile ranking inputs from it. Public surface leaves it unset.
        const result = await browseWalkins({ ...parsed.data, ...((req as Request & { userId?: string }).userId ? { userId: (req as Request & { userId?: string }).userId } : {}) });
        res.json(result);
    } catch (error) {
        next(error);
    }
}
