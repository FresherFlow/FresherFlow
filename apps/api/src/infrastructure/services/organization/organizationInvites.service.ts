/**
 * Organization invites: issue, list, revoke, peek at and redeem an invite.
 *
 * Extracted verbatim from organization.service.ts
 * (OrganizationMembershipService); the OrganizationMembershipService
 * facade there delegates to this class.
 */

import prisma from '../../database/prisma';
import { AppError } from '../../../middleware/errorHandler';
import {
    MembershipStatus,
    OrgRole,
    type Organization,
    type OrganizationInvite,
    type OrganizationMembership,
} from '@fresherflow/database';
import {
    INVITE_TTL_MS,
    assertInvitableRole,
    generateToken,
    normalizeEmail,
    type InviteWithIssuer,
} from './organizationShared';

export class OrganizationInvitesService {
    /**
     * Issues an invite. Re-inviting the same live address supersedes the old
     * token instead of leaving two valid ones behind, so revoking access means
     * revoking a single row.
     */
    static async createInvite(data: {
        organizationId: string;
        email: string;
        role: OrgRole;
        invitedByUserId: string;
    }): Promise<OrganizationInvite> {
        assertInvitableRole(data.role);

        const email = normalizeEmail(data.email);
        if (!email || !email.includes('@')) {
            throw new AppError('A valid email address is required', 400);
        }

        const existingUser = await prisma.user.findUnique({
            where: { email },
            select: { id: true },
        });
        if (existingUser) {
            const membership = await prisma.organizationMembership.findUnique({
                where: {
                    userId_organizationId: {
                        userId: existingUser.id,
                        organizationId: data.organizationId,
                    },
                },
                select: { status: true },
            });
            if (membership && membership.status === MembershipStatus.APPROVED) {
                throw new AppError('This person is already a member', 409);
            }
        }

        return prisma.$transaction(async (tx) => {
            await tx.organizationInvite.updateMany({
                where: { organizationId: data.organizationId, email, acceptedAt: null },
                data: { expiresAt: new Date(Date.now() - 1) },
            });

            return tx.organizationInvite.create({
                data: {
                    organizationId: data.organizationId,
                    email,
                    role: data.role,
                    invitedBy: data.invitedByUserId,
                    token: generateToken(),
                    expiresAt: new Date(Date.now() + INVITE_TTL_MS),
                },
            });
        });
    }

    /**
     * Pending invites. `OrganizationInvite.invitedBy` is a bare user id rather
     * than a relation, so the issuer's name is resolved with one grouped lookup
     * instead of being joined per row. This is a small admin list, not a hot
     * path, and a second query beats an N+1.
     */
    static async listInvites(organizationId: string): Promise<InviteWithIssuer[]> {
        const invites = await prisma.organizationInvite.findMany({
            where: { organizationId, acceptedAt: null },
            orderBy: { createdAt: 'desc' },
        });

        const issuerIds = [...new Set(invites.map((i) => i.invitedBy))];
        const issuers = issuerIds.length
            ? await prisma.user.findMany({
                  where: { id: { in: issuerIds } },
                  select: { id: true, fullName: true, email: true },
              })
            : [];
        const byId = new Map(issuers.map((u) => [u.id, u]));

        return invites.map((invite) => ({
            ...invite,
            invitedByUser: byId.get(invite.invitedBy) ?? null,
        }));
    }

    static async revokeInvite(data: { organizationId: string; inviteId: string }): Promise<void> {
        const invite = await prisma.organizationInvite.findFirst({
            where: { id: data.inviteId, organizationId: data.organizationId },
            select: { id: true, acceptedAt: true },
        });
        if (!invite) throw new AppError('Invite not found', 404);
        if (invite.acceptedAt) {
            throw new AppError('This invite has already been accepted', 409);
        }

        await prisma.organizationInvite.delete({ where: { id: invite.id } });
    }

    /**
     * Resolves an invite for display without consuming it, so the accept screen
     * can render the organization name before the user commits.
     */
    static async peekInvite(token: string): Promise<{
        organizationId: string;
        organizationName: string;
        email: string;
        role: OrgRole;
        expiresAt: Date;
    }> {
        const invite = await prisma.organizationInvite.findUnique({
            where: { token },
            select: {
                organizationId: true,
                email: true,
                role: true,
                expiresAt: true,
                acceptedAt: true,
                organization: { select: { name: true, active: true } },
            },
        });
        if (!invite) throw new AppError('This invite is not valid', 400);
        if (invite.acceptedAt) throw new AppError('This invite has already been accepted', 409);
        if (invite.expiresAt.getTime() <= Date.now()) {
            throw new AppError('This invite has expired', 400);
        }
        if (!invite.organization.active) {
            throw new AppError('This organization is not active', 400);
        }

        return {
            organizationId: invite.organizationId,
            organizationName: invite.organization.name,
            email: invite.email,
            role: invite.role,
            expiresAt: invite.expiresAt,
        };
    }

    /**
     * Redeems an invite for the authenticated user.
     *
     * The token is resolved through the unique index (`where: { token }`) rather
     * than a string compare, so there is no character-by-character timing
     * surface. Everything that must hold together — membership created, invite
     * stamped, sibling live invites retired — happens in one transaction.
     */
    static async acceptInvite(data: { token: string; userId: string }): Promise<{
        organization: Organization;
        membership: OrganizationMembership;
    }> {
        const user = await prisma.user.findUnique({
            where: { id: data.userId },
            select: { id: true, email: true, status: true },
        });
        if (!user) throw new AppError('Authentication required', 401);
        if (!user.email) {
            throw new AppError('A verified email address is required to join an organization', 400);
        }

        const invite = await prisma.organizationInvite.findUnique({
            where: { token: data.token },
            select: {
                id: true,
                organizationId: true,
                email: true,
                role: true,
                expiresAt: true,
                acceptedAt: true,
                organization: { select: { id: true, name: true, active: true } },
            },
        });

        if (!invite) throw new AppError('This invite is not valid', 400);
        if (invite.acceptedAt) throw new AppError('This invite has already been accepted', 409);
        if (invite.expiresAt.getTime() <= Date.now()) {
            throw new AppError('This invite has expired', 400);
        }
        if (!invite.organization.active) {
            throw new AppError('This organization is not active', 400);
        }
        if (invite.email !== normalizeEmail(user.email)) {
            // A token is only good for the mailbox it was sent to. Without this,
            // anyone who saw the link could claim the seat.
            throw new AppError('This invite was issued to a different email address', 403);
        }

        const membership = await prisma.$transaction(async (tx) => {
            const created = await tx.organizationMembership.upsert({
                where: {
                    userId_organizationId: {
                        userId: data.userId,
                        organizationId: invite.organizationId,
                    },
                },
                create: {
                    userId: data.userId,
                    organizationId: invite.organizationId,
                    role: invite.role,
                    status: MembershipStatus.APPROVED,
                },
                update: { status: MembershipStatus.APPROVED },
            });

            await tx.organizationInvite.update({
                where: { id: invite.id },
                data: { acceptedAt: new Date() },
            });

            // Redeeming one link should not leave its siblings alive.
            await tx.organizationInvite.updateMany({
                where: {
                    organizationId: invite.organizationId,
                    email: invite.email,
                    acceptedAt: null,
                },
                data: { expiresAt: new Date(Date.now() - 1) },
            });

            return created;
        });

        const organization = await prisma.organization.findUnique({
            where: { id: invite.organizationId },
        });
        if (!organization) throw new AppError('Organization not found', 404);

        return { organization, membership };
    }
}
