/**
 * Organization membership: list members, add a member directly, change a
 * member's role and remove a member.
 *
 * Extracted verbatim from organization.service.ts
 * (OrganizationMembershipService); the OrganizationMembershipService
 * facade there delegates to this class.
 */

import prisma from '../../database/prisma';
import { AppError } from '../../../middleware/errorHandler';
import { MembershipStatus, OrgRole } from '@fresherflow/database';
import {
    MAX_MEMBERS,
    assertInvitableRole,
    assertOwnerRemains,
    type MemberWithUser,
} from './organizationShared';

export class OrganizationMembersService {
    static async listMembers(organizationId: string): Promise<MemberWithUser[]> {
        return prisma.organizationMembership.findMany({
            where: { organizationId },
            include: {
                user: { select: { id: true, fullName: true, username: true, email: true } },
            },
            orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
        });
    }

    /**
     * Adds an existing user directly, bypassing the invite email round-trip.
     * Reserved for an admin who already knows the exact account they want; the
     * invite path is the default for everyone else.
     */
    static async addMember(data: {
        organizationId: string;
        userId: string;
        role: OrgRole;
    }): Promise<MemberWithUser> {
        assertInvitableRole(data.role);

        const user = await prisma.user.findUnique({
            where: { id: data.userId },
            select: { id: true, email: true, fullName: true, username: true, status: true },
        });
        if (!user) throw new AppError('User not found', 404);
        if (user.status !== 'ACTIVE') {
            throw new AppError('Only an active account can join an organization', 400);
        }

        const existing = await prisma.organizationMembership.findUnique({
            where: {
                userId_organizationId: {
                    userId: data.userId,
                    organizationId: data.organizationId,
                },
            },
            select: { id: true, status: true },
        });

        if (existing && existing.status === MembershipStatus.APPROVED) {
            throw new AppError('User is already a member of this organization', 409);
        }

        const count = await prisma.organizationMembership.count({
            where: { organizationId: data.organizationId },
        });
        if (count >= MAX_MEMBERS) {
            throw new AppError('This organization has reached its member limit', 409);
        }

        // A previously rejected or pending membership is revived rather than
        // duplicated: the compound unique key makes a second row impossible.
        const membership = existing
            ? await prisma.organizationMembership.update({
                  where: { id: existing.id },
                  data: { role: data.role, status: MembershipStatus.APPROVED },
              })
            : await prisma.organizationMembership.create({
                  data: {
                      userId: data.userId,
                      organizationId: data.organizationId,
                      role: data.role,
                      status: MembershipStatus.APPROVED,
                  },
              });

        return {
            ...membership,
            user: { id: user.id, fullName: user.fullName, username: user.username, email: user.email },
        };
    }

    /**
     * Changes a member's role. Promotion and demotion share this path so the
     * "keep one owner" rule cannot be bypassed by routing a demotion elsewhere.
     */
    static async updateMemberRole(data: {
        organizationId: string;
        userId: string;
        role: OrgRole;
    }): Promise<MemberWithUser> {
        const membership = await prisma.organizationMembership.findUnique({
            where: {
                userId_organizationId: { userId: data.userId, organizationId: data.organizationId },
            },
            select: { id: true, role: true, status: true },
        });
        if (!membership || membership.status !== MembershipStatus.APPROVED) {
            throw new AppError('Member not found', 404);
        }

        if (membership.role === OrgRole.OWNER && data.role !== OrgRole.OWNER) {
            await assertOwnerRemains(data.organizationId);
        }

        if (data.role === OrgRole.OWNER && membership.role !== OrgRole.OWNER) {
            // Granting ownership is an explicit, audited decision, not something
            // reachable by PATCHing an arbitrary role.
            throw new AppError('Ownership must be transferred explicitly', 400);
        }

        const updated = await prisma.organizationMembership.update({
            where: { id: membership.id },
            data: { role: data.role },
        });

        const user = await prisma.user.findUnique({
            where: { id: data.userId },
            select: { id: true, fullName: true, username: true, email: true },
        });

        return { ...updated, user: user as MemberWithUser['user'] };
    }

    static async removeMember(data: { organizationId: string; userId: string }): Promise<void> {
        const membership = await prisma.organizationMembership.findUnique({
            where: {
                userId_organizationId: { userId: data.userId, organizationId: data.organizationId },
            },
            select: { id: true, role: true, status: true },
        });
        if (!membership || membership.status !== MembershipStatus.APPROVED) {
            throw new AppError('Member not found', 404);
        }
        if (membership.role === OrgRole.OWNER) {
            await assertOwnerRemains(data.organizationId);
        }

        await prisma.organizationMembership.delete({ where: { id: membership.id } });
    }
}
