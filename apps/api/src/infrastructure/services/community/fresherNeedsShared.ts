/**
 * Helpers shared by the fresher-needs modules extracted from
 * fresherNeeds.service.ts.
 *
 * Nothing here may import from fresherNeeds.service.ts: the facade re-exports
 * the service modules, so an import back would be a cycle.
 */

import type { Prisma } from '@prisma/client';

export type PostUser = {
    id: string;
    fullName: string | null;
    username: string | null;
    avatarUrl: string | null;
};

export const postUserSelect = {
    id: true,
    fullName: true,
    username: true,
    profile: { select: { avatarUrl: true } },
} satisfies Prisma.UserSelect;

export const toPostUser = (user: {
    id: string;
    fullName: string | null;
    username: string | null;
    profile: { avatarUrl: string | null } | null;
}): PostUser => ({
    id: user.id,
    fullName: user.fullName,
    username: user.username,
    avatarUrl: user.profile?.avatarUrl ?? null,
});
