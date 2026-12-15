import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Direct-service slice of orgAccess.ts (requireOrgMembership — the single
 * surviving export; getUserOrgIds/hasOrgAccess were removed as provably
 * dead in this same run).
 *
 * Before this suite (isolated probe via organization-membership.test.ts):
 * lines 60% (9/15), branches 80% (8/10), functions 25% (1/4); the uncovered
 * functions were the two dead helpers above.
 *
 * Seam: requireOrgMembership observed at the mocked Prisma boundary.
 * The denial contract is the security-relevant pin: every failure is the
 * identical 403/DENIED so the gate cannot be used as an existence oracle.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        organizationMembership: {
            findFirst: vi.fn(),
        },
    };
    return { prismaMock };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
    prisma: h.prismaMock,
}));

vi.mock('@fresherflow/database', async () => ({
    ...(await import('./helpers/dbEnums')),
    prisma: h.prismaMock,
    redis: {},
}));

import { DENIED, requireOrgMembership } from '../infrastructure/services/organization/orgAccess';

const { prismaMock } = h;

function membershipRow(overrides: Record<string, unknown> = {}) {
    return {
        organizationId: 'org-1',
        userId: 'user-1',
        role: 'RECRUITER',
        status: 'APPROVED',
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.organizationMembership.findFirst.mockResolvedValue(membershipRow());
});

describe('requireOrgMembership', () => {
    it('returns the membership row and queries by user+org with the access select', async () => {
        const row = membershipRow();
        prismaMock.organizationMembership.findFirst.mockResolvedValue(row);

        const result = await requireOrgMembership('user-1', 'org-1');

        expect(prismaMock.organizationMembership.findFirst).toHaveBeenCalledWith({
            where: { userId: 'user-1', organizationId: 'org-1' },
            select: { organizationId: true, userId: true, role: true, status: true },
        });
        expect(result).toBe(row);
    });

    it('denies with the identical 403 when no membership row exists', async () => {
        prismaMock.organizationMembership.findFirst.mockResolvedValue(null);

        await expect(requireOrgMembership('user-1', 'org-1')).rejects.toMatchObject({
            message: DENIED,
            statusCode: 403,
        });
        expect(DENIED).toBe('Not an active member of this organization');
    });

    it.each(['PENDING', 'REJECTED'])('denies a %s membership with the same 403', async (status) => {
        prismaMock.organizationMembership.findFirst.mockResolvedValue(membershipRow({ status }));

        await expect(requireOrgMembership('user-1', 'org-1')).rejects.toMatchObject({
            message: DENIED,
            statusCode: 403,
        });
    });

    it('defaults minRole to RECRUITER: VIEWER is denied, RECRUITER passes', async () => {
        prismaMock.organizationMembership.findFirst.mockResolvedValue(membershipRow({ role: 'VIEWER' }));
        await expect(requireOrgMembership('user-1', 'org-1')).rejects.toMatchObject({ statusCode: 403 });

        prismaMock.organizationMembership.findFirst.mockResolvedValue(membershipRow({ role: 'RECRUITER' }));
        await expect(requireOrgMembership('user-1', 'org-1')).resolves.toMatchObject({ role: 'RECRUITER' });
    });

    it('enforces the rank table: ADMIN does not satisfy an OWNER gate, OWNER satisfies ADMIN', async () => {
        prismaMock.organizationMembership.findFirst.mockResolvedValue(membershipRow({ role: 'ADMIN' }));
        await expect(
            requireOrgMembership('user-1', 'org-1', { minRole: 'OWNER' as never }),
        ).rejects.toMatchObject({ message: DENIED, statusCode: 403 });

        prismaMock.organizationMembership.findFirst.mockResolvedValue(membershipRow({ role: 'OWNER' }));
        await expect(
            requireOrgMembership('user-1', 'org-1', { minRole: 'ADMIN' as never }),
        ).resolves.toMatchObject({ role: 'OWNER' });
    });

    it('allows the exact minimum role (boundary is inclusive)', async () => {
        prismaMock.organizationMembership.findFirst.mockResolvedValue(membershipRow({ role: 'VIEWER' }));

        await expect(
            requireOrgMembership('user-1', 'org-1', { minRole: 'VIEWER' as never }),
        ).resolves.toMatchObject({ role: 'VIEWER' });
    });
});