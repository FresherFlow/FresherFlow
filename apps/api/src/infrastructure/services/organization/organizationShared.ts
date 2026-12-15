/**
 * Helpers, types and constants shared by the organization modules extracted
 * from organization.service.ts.
 *
 * Nothing here may import from organization.service.ts: the facade
 * re-exports the service modules, so an import back would be a cycle.
 */

import prisma from '../../database/prisma';
import { AppError } from '../../../middleware/errorHandler';
import {
    MembershipStatus,
    OrgRole,
    type OrganizationInvite,
    type OrganizationMembership,
} from '@fresherflow/database';
import crypto from 'crypto';

/** An invite is a bearer capability, so it expires. Seven days matches the
 *  window recruiters expect from a "join my team" email. */
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const MAX_MEMBERS = 500;

export interface MemberWithUser extends OrganizationMembership {
    user: { id: string; fullName: string | null; username: string | null; email: string | null };
}

export interface InviteWithIssuer extends OrganizationInvite {
    invitedByUser: { id: string; fullName: string | null; email: string | null } | null;
}

/**
 * Normalises an address for comparison. `User.email` and
 * `OrganizationInvite.email` are both free text, so a mixed-case or padded
 * address would otherwise compare unequal to the same mailbox.
 */
export function normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
}

/** 32 bytes of CSPRNG output, hex encoded. `crypto.randomUUID` would do, but
 *  an invite token is a bearer credential with a long lifetime, so it is
 *  sized for entropy rather than for uniqueness. */
export function generateToken(): string {
    return crypto.randomBytes(32).toString('hex');
}

export function assertInvitableRole(role: OrgRole): void {
    // OWNER is not grantable through an invite. Ownership is transferred
    // deliberately, never as a side effect of inviting a teammate.
    if (role === OrgRole.OWNER) {
        throw new AppError('An organization role cannot be granted to another member', 400);
    }
}

export async function assertOwnerRemains(organizationId: string): Promise<void> {
    const owners = await prisma.organizationMembership.count({
        where: { organizationId, role: OrgRole.OWNER, status: MembershipStatus.APPROVED },
    });
    if (owners < 2) {
        throw new AppError('An organization must keep at least one owner', 409);
    }
}
