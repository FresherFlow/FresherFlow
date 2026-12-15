import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Direct-service slice of company.service.ts (listCompanies +
 * getCompanyProfile), previously at 0% lines (no existing suite loads this
 * module; the public companies route is untested at service level).
 *
 * getCompanyBySlug was removed alongside this suite as provably dead
 * (zero callers repo-wide — see report); the live surface is exactly the
 * two methods the public companies route calls.
 *
 * Seam: CompanyService observed at the mocked Prisma boundary, with the
 * real slugify from @fresherflow/utils. Expected values are literals.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        opportunity: {
            count: vi.fn(),
            findFirst: vi.fn(),
            groupBy: vi.fn(),
        },
    };
    return { prismaMock };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
    prisma: h.prismaMock,
}));

import { CompanyService } from '../infrastructure/services/organization/company.service';

const { prismaMock } = h;

const NOW = new Date('2026-04-10T02:30:00.000Z');

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.clearAllMocks();
    prismaMock.opportunity.groupBy.mockResolvedValue([]);
    prismaMock.opportunity.count.mockResolvedValue(0);
    prismaMock.opportunity.findFirst.mockResolvedValue(null);
});

afterEach(() => {
    vi.useRealTimers();
});

describe('CompanyService.listCompanies', () => {
    it('lists published non-deleted companies grouped by company, mapped to name/slug/jobCount', async () => {
        prismaMock.opportunity.groupBy.mockResolvedValue([
            { company: 'Acme Corp', _count: { id: 3 } },
            { company: 'Tata Consultancy Services', _count: { id: 7 } },
        ]);

        const result = await CompanyService.listCompanies();

        expect(prismaMock.opportunity.groupBy).toHaveBeenCalledWith({
            by: ['company'],
            where: { status: 'PUBLISHED', deletedAt: null },
            _count: { id: true },
            orderBy: { company: 'asc' },
            take: 50,
        });
        expect(result).toEqual([
            { name: 'Acme Corp', slug: 'acme-corp', jobCount: 3 },
            { name: 'Tata Consultancy Services', slug: 'tata-consultancy-services', jobCount: 7 },
        ]);
    });

    it('adds a case-insensitive contains filter when a query is supplied', async () => {
        prismaMock.opportunity.groupBy.mockResolvedValue([{ company: 'Tata', _count: { id: 1 } }]);

        const result = await CompanyService.listCompanies('tata');

        expect(prismaMock.opportunity.groupBy.mock.calls[0][0].where).toEqual({
            status: 'PUBLISHED',
            deletedAt: null,
            company: { contains: 'tata', mode: 'insensitive' },
        });
        expect(result).toEqual([{ name: 'Tata', slug: 'tata', jobCount: 1 }]);
    });

    it('treats an empty-string query as no filter', async () => {
        await CompanyService.listCompanies('');

        expect(prismaMock.opportunity.groupBy.mock.calls[0][0].where).toEqual({
            status: 'PUBLISHED',
            deletedAt: null,
        });
    });

    it('returns [] when no companies match', async () => {
        prismaMock.opportunity.groupBy.mockResolvedValue([]);

        await expect(CompanyService.listCompanies('nope')).resolves.toEqual([]);
    });
});

describe('CompanyService.getCompanyProfile', () => {
    it('counts active jobs and returns the latest row\u2019s canonical company/website/logo', async () => {
        prismaMock.opportunity.count.mockResolvedValue(4);
        prismaMock.opportunity.findFirst.mockResolvedValue({
            company: 'Acme Corp',
            companyWebsite: 'https://acme.example',
            companyLogoUrl: 'https://acme.example/logo.png',
        });

        const result = await CompanyService.getCompanyProfile('acme corp');

        expect(prismaMock.opportunity.count).toHaveBeenCalledWith({
            where: {
                company: { equals: 'acme corp', mode: 'insensitive' },
                status: 'PUBLISHED',
                deletedAt: null,
                OR: [{ expiresAt: null }, { expiresAt: { gt: NOW } }],
            },
        });
        expect(prismaMock.opportunity.findFirst).toHaveBeenCalledWith({
            where: {
                company: { equals: 'acme corp', mode: 'insensitive' },
                status: 'PUBLISHED',
                deletedAt: null,
            },
            orderBy: { postedAt: 'desc' },
        });
        expect(result).toEqual({
            name: 'Acme Corp',
            website: 'https://acme.example',
            logo: 'https://acme.example/logo.png',
            stats: { activeJobs: 4 },
        });
    });

    it('returns null when no published listing matches (route maps this to 404)', async () => {
        prismaMock.opportunity.count.mockResolvedValue(0);
        prismaMock.opportunity.findFirst.mockResolvedValue(null);

        await expect(CompanyService.getCompanyProfile('Unknown Co')).resolves.toBeNull();
        expect(prismaMock.opportunity.count).toHaveBeenCalledTimes(1);
    });

    it('passes through null website/logo from the latest row', async () => {
        prismaMock.opportunity.count.mockResolvedValue(1);
        prismaMock.opportunity.findFirst.mockResolvedValue({
            company: 'Globex',
            companyWebsite: null,
            companyLogoUrl: null,
        });

        const result = await CompanyService.getCompanyProfile('Globex');

        expect(result).toEqual({
            name: 'Globex',
            website: null,
            logo: null,
            stats: { activeJobs: 1 },
        });
    });
});