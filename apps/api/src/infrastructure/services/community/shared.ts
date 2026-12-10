/**
 * Helpers shared by community.service.ts and its extracted modules.
 *
 * Nothing here may import from community.service.ts: the facade re-exports
 * these names, so an import back would be a cycle.
 */

import prisma from '../../database/prisma';
import { AppError } from '../../../middleware/errorHandler';

export interface CommunityViewer {
    userId?: string | null;
}

export interface CommunityCommentUser {
    id: string;
    fullName: string | null;
    username: string | null;
    avatarUrl: string | null;
}

export const COMMENT_AUTHOR_SELECT = {
    id: true,
    fullName: true,
    username: true,
    profile: { select: { avatarUrl: true } },
} as const;

export const MAX_ID_LENGTH = 200;

export function mapCommentUser(user: {
    id: string;
    fullName: string | null;
    username: string | null;
    profile: { avatarUrl: string | null } | null;
}): CommunityCommentUser {
    return {
        id: user.id,
        fullName: user.fullName,
        username: user.username,
        avatarUrl: user.profile?.avatarUrl ?? null,
    };
}

// ========================================
// Slug-or-id resolution
// ========================================

function decodeSafe(value: string): string {
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
}

function normalizeSlugOrId(value: string): string {
    const decoded = decodeSafe(value).trim();
    if (/^https?:\/\//i.test(decoded)) {
        try {
            const url = new URL(decoded);
            const segments = url.pathname.split('/').filter(Boolean);
            return segments[segments.length - 1] || decoded;
        } catch {
            return decoded.replace(/^https?:\/+/i, '');
        }
    }
    return decoded;
}

/** Resolve a slug-or-id to the canonical Opportunity row (must not be soft-deleted). */
export async function resolveOpportunity(slugOrId: string) {
    const id = normalizeSlugOrId(slugOrId);
    if (!id || id.length > MAX_ID_LENGTH) {
        throw new AppError('Opportunity not found', 404);
    }

    const select = { id: true, slug: true, title: true, company: true, postedByUserId: true } as const;

    let opportunity = await prisma.opportunity.findFirst({
        where: { OR: [{ slug: id }, { id }], deletedAt: null },
        select,
    });

    if (!opportunity) {
        const parts = id.split('-').filter(Boolean);
        const last = parts[parts.length - 1] || '';
        if (/^[a-f0-9]{6,12}$/i.test(last)) {
            // Slug suffix is the HEAD of the UUID (slugify.ts), so rescue
            // drifted slugs with a head match, not a tail match.
            opportunity = await prisma.opportunity.findFirst({
                where: { id: { startsWith: last.toLowerCase() }, deletedAt: null },
                select,
            });
        }
    }

    if (!opportunity) {
        throw new AppError('Opportunity not found', 404);
    }
    return opportunity;
}

// ========================================
// Community post author shaping
// ========================================

// Re-export CommunityPostUser for consumers
export type CommunityPostUser = {
    id: string;
    fullName: string | null;
    username: string | null;
    avatarUrl: string | null;
};

export const COMMUNITY_POST_AUTHOR_SELECT = {
    id: true,
    fullName: true,
    username: true,
    profile: { select: { avatarUrl: true } },
} as const;

export const COMMUNITY_POST_COMMENT_AUTHOR_SELECT = {
    id: true,
    fullName: true,
    username: true,
    profile: { select: { avatarUrl: true } },
} as const;

export function mapCommunityPostUser(user: {
    id: string;
    fullName: string | null;
    username: string | null;
    profile: { avatarUrl: string | null } | null;
}): CommunityPostUser {
    return {
        id: user.id,
        fullName: user.fullName,
        username: user.username,
        avatarUrl: user.profile?.avatarUrl ?? null,
    };
}

export function maskPostAuthor<T extends { isAnonymous: boolean; anonId: string | null; author: CommunityPostUser }>(
    post: T
): T {
    if (!post.isAnonymous) return post;
    return {
        ...post,
        author: { id: '', fullName: 'Anonymous', username: post.anonId ?? 'anonymous', avatarUrl: null },
    };
}

export function maskCommentAuthor<T extends { isAnonymous: boolean; anonId: string | null; author: CommunityPostUser }>(
    comment: T
): T {
    if (!comment.isAnonymous) return comment;
    return {
        ...comment,
        author: { id: '', fullName: 'Anonymous', username: comment.anonId ?? 'anonymous', avatarUrl: null },
    };
}
