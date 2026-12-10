import { createRateLimiter } from './rateLimit';

// ========================================
// Community rate limiters (doc 23 section 3.0)
// ========================================
//
// Owned here rather than in community.service.ts: these are middleware, and
// the service had grown to 3k lines with them inside.

export const commentsWriteLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 20,
    message: 'Too many comment actions. Please slow down.',
    keyPrefix: 'community_comments',
});

export const signalsLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 30,
    message: 'Too many signal actions. Please slow down.',
    keyPrefix: 'community_signals',
});

export const submitLimiter = createRateLimiter({
    windowMs: 60 * 60 * 1000,
    max: 10,
    message: 'Too many submissions. Please try again later.',
    keyPrefix: 'community_submit',
});

export const guestSubmitLimiter = createRateLimiter({
    windowMs: 60 * 60 * 1000,
    max: 5,
    message: 'Too many guest submissions. Please sign in or try again later.',
    keyPrefix: 'community_guest_submit',
});

/** MCP-facing anonymous submissions: tighter than the general guest limiter
 *  because the caller is unauthenticated and untrusted. */
export const mcpSubmitLimiter = createRateLimiter({
    windowMs: 60 * 60 * 1000,
    max: 10,
    message: 'Too many MCP submissions. Please slow down.',
    keyPrefix: 'mcp_submit',
});

export const ingestJobsMinuteLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 60,
    message: 'Too many ingest requests. Please slow down.',
    keyPrefix: 'ingest_jobs_min',
});

export const ingestJobsHourLimiter = createRateLimiter({
    windowMs: 60 * 60 * 1000,
    max: 500,
    message: 'Ingest hourly quota exceeded. Please try again later.',
    keyPrefix: 'ingest_jobs_hour',
});

export const reportsLimiter = createRateLimiter({
    windowMs: 60 * 60 * 1000,
    max: 10,
    message: 'Too many reports. Please try again later.',
    keyPrefix: 'community_reports',
});

export const notificationsLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 60,
    message: 'Too many notification requests. Please slow down.',
    keyPrefix: 'community_notifications',
});

export const communityReadLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 120,
    message: 'Too many requests. Please try again in a minute.',
    keyPrefix: 'community_read',
});
