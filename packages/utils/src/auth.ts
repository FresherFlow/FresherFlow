import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { getAccessTokenSecret, getRefreshTokenSecret, getAdminTokenSecret } from './config.js';

// Secret resolution lives in `./config.ts`, next to the env schema that owns
// the same precedence chain. Keeping a second copy here is what let the two
// disagree: this file demanded `JWT_REFRESH_SECRET` while the schema fell back
// to `JWT_SECRET`, so one deployment could sign and verify with different keys.

export interface TokenPayload {
    userId: string;
    type: 'access' | 'refresh';
}

export interface AdminTokenPayload {
    adminId: string;
    role: 'admin';
}

// User Tokens
export function generateAccessToken(userId: string): string {
    const expiry = '15m';
    return jwt.sign({ userId, type: 'access' }, getAccessTokenSecret(), { expiresIn: expiry });
}

export function generateRefreshToken(userId: string): { token: string; hash: string } {
    const expiry = '90d';
    const token = jwt.sign({ userId, type: 'refresh', jti: crypto.randomUUID() }, getRefreshTokenSecret(), { expiresIn: expiry });

    // Hash for DB storage
    const hash = crypto.createHash('sha256').update(token as string).digest('hex');

    return { token: token as string, hash };
}

export function verifyAccessToken(token: string): string | null {
    try {
        const payload = jwt.verify(token, getAccessTokenSecret()) as TokenPayload;
        if (payload.type !== 'access') return null;
        return payload.userId;
    } catch {
        return null;
    }
}

export function verifyRefreshToken(token: string): string | null {
    try {
        const payload = jwt.verify(token, getRefreshTokenSecret()) as TokenPayload;
        if (payload.type !== 'refresh') return null;
        return payload.userId;
    } catch {
        return null;
    }
}

export function hashRefreshToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
}

// Admin Tokens
export function generateAdminToken(adminId: string): string {
    const expiry = '7d';
    return jwt.sign({ adminId, role: 'admin', type: 'admin' }, getAdminTokenSecret(), { expiresIn: expiry });
}

export function verifyAdminToken(token: string): string | null {
    try {
        const payload = jwt.verify(token, getAdminTokenSecret()) as AdminTokenPayload & { type?: string };
        if (payload.type !== 'admin') return null;
        if (payload.role !== 'admin') return null;
        return payload.adminId;
    } catch {
        return null;
    }
}
