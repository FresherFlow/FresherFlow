import type { CommunityPostUser } from './shared';

export type CommunityPostCommentNode = {
    id: string;
    body: string;
    isAnonymous: boolean;
    anonId: string | null;
    likesCount: number;
    createdAt: Date;
    updatedAt: Date;
    deletedAt: Date | null;
    author: CommunityPostUser;
    myVote: number | null;
    replies: CommunityPostCommentNode[];
};

/**
 * Community service - real Postgres-backed comments, votes, signals,
 * submissions, reports, notifications.
 *
 * Design (per 09b section 7/8):
 * - commentId/opportunityId accept slug-or-id (detail.ts resolves both)
 * - writes never 500 on identity confusion; anonymous users rejected up front
 * - aggregates only (no per-user rows exposed in reads)
 * - Report dedupe: one OPEN report per (reporter, target, reason)
 */

// ========================================
// Rate limiters (doc 23 section 3.0)
// ========================================

// Owned by middleware/communityRateLimit.ts. Re-exported here while importers
// migrate so existing route imports keep working.
export * from '../../../middleware/communityRateLimit';

// Comments live in ./comments.service.ts and shared helpers in ./shared.ts.
// Re-exported here while importers migrate so existing route imports keep working.
export * from './shared';
export * from './comments.service';
export * from './signals.service';
export * from './notifications.service';
export * from './rooms.service';
export * from './communityPosts.service';
export * from './interviewExperiences.service';
export * from './applicationUpdates.service';
export * from './contributions.service';
export * from './submissions.service';
export * from './reports.service';
export * from './activity.service';

// ========================================
// Types
// ========================================


// ========================================
// Signals (P0.4)
// ========================================

// ========================================
// Submission (P0.5)
// ========================================

// ========================================
// PHASE 10: application updates — evidence + provenance
// ========================================

// Owned by ./evidence.ts; re-exported so the public surface is unchanged.
import { validateEvidenceUrl } from './evidence';
export { validateEvidenceUrl };
