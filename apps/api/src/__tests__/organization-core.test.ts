import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Direct-service slice of the live half of organizationCore.service.ts:
 * getOrganization + createOrJoinOrganization (both route-called from
 * routes/organizations.ts).
 *
 * Before this suite (isolated probe via security-regressions.test.ts,
 * which already pins inviteTeamMember/isActiveMember): lines 45.83%
 * (11/24), uncovered lines 20 (getOrganization) and 55-118
 * (createOrJoinOrganization). inviteTeamMember has no production caller
 * (the invite route uses OrganizationMembershipService.createInvite) but
 * is security-pinned by security-regressions.test.ts, so it is kept and
 * not re-tested here — flagged as a future deletion decision in the report.
 *
 * Seam: OrganizationCoreService observed at the mocked Prisma boundary,
 * with the real slugify. Expected values are independent literals.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        organization: {
            findFirst: vi.fn(),
            create: vi.fn(),
        },
        organizationMembership: {
            upsert: vi.fn(),
        },
    };
    const cryptoMock = {
        randomInt: vi.fn(),
    };
    return { prismaMock, cryptoMock };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
    prisma: h.prismaMock,
}));

vi.mock('crypto', () => ({
    default: { randomInt: h.cryptoMock.randomInt },
}));

import { OrganizationCoreService } from '../infrastructure/services/organization/organizationCore.service';

const { prismaMock, cryptoMock } = h;

const NOW = new Date('2026-04-10T02:30:00.000Z');

function createdOrg(overrides: Record<string, unknown> = {}) {
    return {
        id: 'org-new',
        members: [{ id: 'mem-owner', userId: 'user-1', role: 'OWNER', status: 'APPROVED' }],
        ...overrides,
    };
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.clearAllMocks();
    cryptoMock.randomInt.mockReturnValue(1000);
    prismaMock.organization.findFirst.mockResolvedValue(null);
    prismaMock.organization.create.mockResolvedValue(createdOrg());
    prismaMock.organizationMembership.upsert.mockResolvedValue({ id: 'mem-recruiter' });
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('OrganizationCoreService.getOrganization', () => {
    it('looks up by id OR slug with the member-user include, returning the row as-is', async () => {
        const orgRow = { id: 'org-1', slug: 'acme-corp', members: [] };
        prismaMock.organization.findFirst.mockResolvedValue(orgRow);

        const result = await OrganizationCoreService.getOrganization('acme-corp');

        expect(prismaMock.organization.findFirst).toHaveBeenCalledWith({
            where: { OR: [{ id: 'acme-corp' }, { slug: 'acme-corp' }] },
            include: {
                members: {
                    include: {
                        user: {
                            select: { id: true, fullName: true, username: true, email: true, role: true },
                        },
                    },
                },
            },
        });
        expect(result).toBe(orgRow);
    });

    it('returns null when nothing matches', async () => {
        prismaMock.organization.findFirst.mockResolvedValue(null);

        await expect(OrganizationCoreService.getOrganization('nope')).resolves.toBeNull();
    });
});

describe('OrganizationCoreService.createOrJoinOrganization auto-join', () => {
    it('auto-joins as APPROVED RECRUITER when a verified org owns the corporate domain', async () => {
        const existingOrg = { id: 'org-existing', name: 'Acme Corp', verified: true };
        prismaMock.organization.findFirst.mockResolvedValue(existingOrg);

        const result = await OrganizationCoreService.createOrJoinOrganization({
            userId: 'user-1',
            userEmail: 'ada@acme.com',
            orgName: 'Acme Corp',
        });

        expect(prismaMock.organization.findFirst).toHaveBeenCalledWith({
            where: { emailDomain: 'acme.com', verified: true },
        });
        expect(prismaMock.organizationMembership.upsert).toHaveBeenCalledWith({
            where: { userId_organizationId: { userId: 'user-1', organizationId: 'org-existing' } },
            create: {
                userId: 'user-1',
                organizationId: 'org-existing',
                role: 'RECRUITER',
                status: 'APPROVED',
            },
            update: {},
        });
        expect(prismaMock.organization.create).not.toHaveBeenCalled();
        expect(result).toEqual({
            organization: existingOrg,
            membership: { id: 'mem-recruiter' },
            autoJoined: true,
        });
    });

    it('lowercases the email domain before the existing-org lookup', async () => {
        prismaMock.organization.findFirst.mockResolvedValue({ id: 'org-existing', verified: true });

        await OrganizationCoreService.createOrJoinOrganization({
            userId: 'user-1',
            userEmail: 'ADA@ACME.COM',
            orgName: 'Acme Corp',
        });

        expect(prismaMock.organization.findFirst).toHaveBeenCalledWith({
            where: { emailDomain: 'acme.com', verified: true },
        });
    });
});

describe('OrganizationCoreService.createOrJoinOrganization create path', () => {
    it('creates an OWNER membership org for a personal domain with no emailDomain and no auto-verify', async () => {
        const result = await OrganizationCoreService.createOrJoinOrganization({
            userId: 'user-1',
            userEmail: 'ada@gmail.com',
            orgName: 'Acme Corp',
        });

        expect(prismaMock.organization.findFirst).not.toHaveBeenCalled();
        const createArg = prismaMock.organization.create.mock.calls[0][0];
        expect(createArg.data).toMatchObject({
            name: 'Acme Corp',
            type: 'COMPANY',
            emailDomain: null,
            website: null,
            verified: false,
            verifiedAt: null,
            members: { create: { userId: 'user-1', role: 'OWNER', status: 'APPROVED' } },
        });
        expect(createArg.include).toEqual({ members: true });
        expect(result.autoJoined).toBe(false);
        expect(result.membership).toEqual({
            id: 'mem-owner',
            userId: 'user-1',
            role: 'OWNER',
            status: 'APPROVED',
        });
    });

    it('Fix: derives the slug suffix from crypto.randomInt with a fixed 4-char base36 pad (not Math.random)', async () => {
        const mathSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);

        await OrganizationCoreService.createOrJoinOrganization({
            userId: 'user-1',
            userEmail: 'ada@gmail.com',
            orgName: 'Acme Corp',
        });

        expect(cryptoMock.randomInt).toHaveBeenCalledWith(0, 36 ** 4);
        // 1000 in base36 is "rs", zero-padded to 4 chars.
        expect(prismaMock.organization.create.mock.calls[0][0].data.slug).toBe('acme-corp-00rs');
        expect(mathSpy).not.toHaveBeenCalled();
    });

    it('auto-verifies a trusted corporate domain with verifiedAt stamped now', async () => {
        await OrganizationCoreService.createOrJoinOrganization({
            userId: 'user-1',
            userEmail: 'ada@tcs.com',
            orgName: 'Tata Consulting',
            website: 'https://tcs.example',
            type: 'ENGINEERING_COLLEGE' as never,
        });

        const data = prismaMock.organization.create.mock.calls[0][0].data;
        expect(data).toMatchObject({
            emailDomain: 'tcs.com',
            verified: true,
            verifiedAt: NOW,
            website: 'https://tcs.example',
            type: 'ENGINEERING_COLLEGE',
        });
    });

    it('keeps an untrusted corporate domain unverified but records the domain', async () => {
        await OrganizationCoreService.createOrJoinOrganization({
            userId: 'user-1',
            userEmail: 'ada@acme.com',
            orgName: 'Acme Corp',
        });

        const data = prismaMock.organization.create.mock.calls[0][0].data;
        expect(data).toMatchObject({ emailDomain: 'acme.com', verified: false, verifiedAt: null });
    });

    it('treats an email with no @ as a personal domain (no lookup, no emailDomain)', async () => {
        await OrganizationCoreService.createOrJoinOrganization({
            userId: 'user-1',
            userEmail: 'not-an-email',
            orgName: 'Acme Corp',
        });

        expect(prismaMock.organization.findFirst).not.toHaveBeenCalled();
        expect(prismaMock.organization.create.mock.calls[0][0].data).toMatchObject({
            emailDomain: null,
            verified: false,
        });
    });

    it('treats an empty domain after @ as personal', async () => {
        await OrganizationCoreService.createOrJoinOrganization({
            userId: 'user-1',
            userEmail: 'ada@',
            orgName: 'Acme Corp',
        });

        expect(prismaMock.organization.findFirst).not.toHaveBeenCalled();
        expect(prismaMock.organization.create.mock.calls[0][0].data.emailDomain).toBeNull();
    });
});