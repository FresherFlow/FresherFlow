/**
 * Phase 11 — organization membership and invite lifecycle.
 *
 * Three rules shape the design:
 *
 * 1. An invite is a capability, so its token is generated from the CSPRNG and
 *    it carries its own expiry. A leaked token only works until `expiresAt`.
 * 2. An invite is bound to one email. Accepting requires the authenticated
 *    user's own address to match, so a token forwarded to a third party is
 *    worthless. Addresses are compared after trimming and lowercasing because
 *    `User.email` is unique but not normalised on write.
 * 3. The last owner cannot be removed or demoted. An organization with no owner
 *    has nobody who can administer it or accept the next invite, so those two
 *    operations are refused rather than allowed to orphan the tenant.
 *
 * Every mutation that touches both an invite and a membership runs in one
 * transaction, so an accepted invite never leaves a membership behind without
 * its `acceptedAt` stamp or vice versa.
 *
 * Each concern lives in its own sibling module; this facade re-exports
 * them and keeps the legacy classes delegating to them, so existing
 * imports from './organization.service' keep working unchanged:
 *
 * - ./organizationShared (types, constants and helpers shared by the
 *   modules below; not a service - only the names this module already
 *   exported are re-exported from it)
 * - ./organizationMembers.service (member list, add, role change, remove)
 * - ./organizationInvites.service (invite create, list, revoke, peek, accept)
 * - ./organizationProfile.service (profile edits and verification flag)
 * - ./organizationCore.service (read, create-or-auto-join, active-member
 *   check and the legacy team invite)
 *
 * Nothing in those modules may import from organization.service.ts: this
 * facade imports them, so an import back would be a cycle.
 */

import type {
    OrgRole,
    Organization,
    OrganizationInvite,
    OrganizationMembership,
} from '@fresherflow/database';
import type { OrganizationType } from '@fresherflow/types';
import { OrganizationCoreService } from './organizationCore.service';
import { OrganizationInvitesService } from './organizationInvites.service';
import { OrganizationMembersService } from './organizationMembers.service';
import { OrganizationProfileService } from './organizationProfile.service';
import type { InviteWithIssuer, MemberWithUser } from './organizationShared';

// Names this module already exported before the split, re-exported from
// their new home in ./organizationShared.
export { type InviteWithIssuer, type MemberWithUser } from './organizationShared';
export * from './organizationCore.service';
export * from './organizationInvites.service';
export * from './organizationMembers.service';
export * from './organizationProfile.service';

export class OrganizationMembershipService {
    // Members (./organizationMembers.service)
    static async listMembers(organizationId: string): Promise<MemberWithUser[]> {
        return OrganizationMembersService.listMembers(organizationId);
    }

    static async addMember(data: {
        organizationId: string;
        userId: string;
        role: OrgRole;
    }): Promise<MemberWithUser> {
        return OrganizationMembersService.addMember(data);
    }

    static async updateMemberRole(data: {
        organizationId: string;
        userId: string;
        role: OrgRole;
    }): Promise<MemberWithUser> {
        return OrganizationMembersService.updateMemberRole(data);
    }

    static async removeMember(data: { organizationId: string; userId: string }): Promise<void> {
        return OrganizationMembersService.removeMember(data);
    }

    // Invites (./organizationInvites.service)
    static async createInvite(data: {
        organizationId: string;
        email: string;
        role: OrgRole;
        invitedByUserId: string;
    }): Promise<OrganizationInvite> {
        return OrganizationInvitesService.createInvite(data);
    }

    static async listInvites(organizationId: string): Promise<InviteWithIssuer[]> {
        return OrganizationInvitesService.listInvites(organizationId);
    }

    static async revokeInvite(data: { organizationId: string; inviteId: string }): Promise<void> {
        return OrganizationInvitesService.revokeInvite(data);
    }

    static async peekInvite(token: string): Promise<{
        organizationId: string;
        organizationName: string;
        email: string;
        role: OrgRole;
        expiresAt: Date;
    }> {
        return OrganizationInvitesService.peekInvite(token);
    }

    static async acceptInvite(data: { token: string; userId: string }): Promise<{
        organization: Organization;
        membership: OrganizationMembership;
    }> {
        return OrganizationInvitesService.acceptInvite(data);
    }

    // Organization profile (./organizationProfile.service)
    static async updateOrganization(data: {
        organizationId: string;
        actorUserId: string;
        patch: {
            name?: string;
            website?: string | null;
            logo?: string | null;
            active?: boolean;
        };
    }): Promise<Organization> {
        return OrganizationProfileService.updateOrganization(data);
    }

}

export class OrganizationService {
    // Core (./organizationCore.service)
    static async getOrganization(idOrSlug: string) {
        return OrganizationCoreService.getOrganization(idOrSlug);
    }

    static async createOrJoinOrganization(data: {
        userId: string;
        userEmail: string;
        orgName: string;
        type?: OrganizationType;
        website?: string;
    }) {
        return OrganizationCoreService.createOrJoinOrganization(data);
    }

    static async isActiveMember(organizationId: string, userId: string) {
        return OrganizationCoreService.isActiveMember(organizationId, userId);
    }

    static async inviteTeamMember(data: {
        organizationId: string;
        invitedByUserId: string;
        email: string;
        role?: OrgRole;
    }) {
        return OrganizationCoreService.inviteTeamMember(data);
    }
}
