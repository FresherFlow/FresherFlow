'use client';

import { useEffect, useState } from 'react';
import { apiClient } from '@/lib/api/core';

const SESSION_KEY_PREFIX = 'ff_view_session_';

function createViewerSession(): string {
    // A per-viewer session id, not a credential. Web Crypto is the client-side source the
    // repo standardises on, so this does not reach for Math.random.
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return `${Date.now()}-${Math.floor(performance.now() * 1000)}`;
}

/**
 * Counts one visit per browser session and reports whether the viewer owns the page.
 *
 * `enabled: false` skips the ping entirely — the owner previewing their own page from the
 * editor must not add to their own view count, which is a number recruiters never see but the
 * owner does.
 */
export function usePublicProfileView({
    username,
    userId,
    viewerId,
    enabled = true,
}: {
    username: string | null;
    userId: string;
    /** The current viewer from AuthContext. No network call is needed to know if they own the page. */
    viewerId?: string | null;
    enabled?: boolean;
}) {
    const [views, setViews] = useState<number | null>(null);
    const [isOwner, setIsOwner] = useState(false);

    useEffect(() => {
        if (!enabled || !username) return;
        let cancelled = false;

        const key = `${SESSION_KEY_PREFIX}${username}`;
        let viewerSession = '';
        try {
            viewerSession = sessionStorage.getItem(key) || '';
            if (!viewerSession) {
                viewerSession = createViewerSession();
                sessionStorage.setItem(key, viewerSession);
            }
        } catch {
            // Storage is unavailable (e.g. private mode): fall back to a
            // per-mount id that is never persisted, so each fresh page load
            // still counts exactly once instead of collapsing all
            // no-storage viewers into a single deduped session.
            viewerSession = `no-storage:${createViewerSession()}`;
        }

        apiClient<{ success: boolean; views: number; countedNow: boolean }>(
            `/api/public/profiles/${encodeURIComponent(username)}/view`,
            { method: 'POST', body: JSON.stringify({ viewerSession }) },
        )
            .then((data) => {
                if (cancelled || !data) return;
                // Ownership is already known from the session context. Calling
                // /api/auth/me here made an anonymous public-page visit trigger a
                // 401 and a global redirect to /login.
                const mine = Boolean(viewerId && viewerId === userId);
                setIsOwner(mine);
                if (mine) setViews(data.views);
            })
            .catch(() => {
                /* view counting must never break the page */
            });

        return () => {
            cancelled = true;
        };
    }, [username, userId, viewerId, enabled]);

    return { views, isOwner };
}
