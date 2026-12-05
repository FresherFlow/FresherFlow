import { Request, Response, NextFunction } from 'express';
import { timingSafeEqual, createHash } from 'crypto';
import { getAccessTokenSecret, env } from '@fresherflow/utils';

// Precedence is unchanged: this service's own secret first, then the JWT pair it
// historically shared with the API. The fallback goes through the shared
// resolver instead of reading those variables inline, so production refuses to
// boot on a missing or placeholder key rather than accepting requests that can
// only fail authentication.
const secret: string =
  env.INTERNAL_API_SECRET || env.INGESTION_SECRET || getAccessTokenSecret();

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing or invalid Authorization header' });
    return;
  }

  const token = authHeader.split(' ')[1];

  // Timing-safe comparison to prevent side-channel attacks
  // Hash both to ensure equal length buffers (required by timingSafeEqual)
  const tokenHash = createHash('sha256').update(token).digest();
  const secretHash = createHash('sha256').update(secret).digest();

  if (!timingSafeEqual(tokenHash, secretHash)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  next();
}
