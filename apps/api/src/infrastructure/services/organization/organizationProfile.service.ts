/**
 * Organization profile: profile edits and the verification flag.
 *
 * Extracted verbatim from organization.service.ts
 * (OrganizationMembershipService); the OrganizationMembershipService
 * facade there delegates to this class.
 */

import prisma from '../../database/prisma';
import { AppError } from '../../../middleware/errorHandler';
import { requireOrgMembership } from './orgAccess';
import { OrgRole, type Organization } from '@fresherflow/database';

export class OrganizationProfileService {
    /**
     * Profile edits. Only an OWNER or ADMIN may change these, because the active
     * flag affects who else can see and join the org.
     */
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
        await requireOrgMembership(data.actorUserId, data.organizationId, { minRole: OrgRole.ADMIN });

        const patch: Record<string, unknown> = {};
        if (data.patch.name !== undefined) {
            const name = data.patch.name.trim();
            if (!name) throw new AppError('Organization name is required', 400);
            if (name.length > 120) {
                throw new AppError('Organization name must be 120 characters or fewer', 400);
            }
            patch.name = name;
        }
        if (data.patch.website !== undefined) {
            // Parsed and protocol-checked rather than substring-matched, so
            // `javascript:` and `data:` URLs cannot reach the website slot.
            if (data.patch.website) {
                let parsed: URL;
                try {
                    parsed = new URL(data.patch.website);
                } catch {
                    throw new AppError('Website must be a valid URL', 400);
                }
                if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
                    throw new AppError('Website must be an http or https URL', 400);
                }
            }
            patch.website = data.patch.website;
        }
        if (data.patch.logo !== undefined) patch.logo = data.patch.logo;
        if (data.patch.active !== undefined) patch.active = data.patch.active;

        if (Object.keys(patch).length === 0) {
            throw new AppError('No fields to update', 400);
        }

        return prisma.organization.update({
            where: { id: data.organizationId },
            data: patch,
        });
    }

}
