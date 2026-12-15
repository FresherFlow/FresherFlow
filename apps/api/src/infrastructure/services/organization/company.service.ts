import prisma from '../../database/prisma';
import { OpportunityStatus } from '@fresherflow/types';
import { slugify } from '@fresherflow/utils';

export class CompanyService {
    /**
     * Get company profile and basic stats by name
     */
    static async getCompanyProfile(name: string) {
        const activeCount = await prisma.opportunity.count({
            where: {
                company: { equals: name, mode: 'insensitive' },
                status: OpportunityStatus.PUBLISHED,
                deletedAt: null,
                OR: [
                    { expiresAt: null },
                    { expiresAt: { gt: new Date() } }
                ]
            }
        });

        const latestOpportunity = await prisma.opportunity.findFirst({
            where: {
                company: { equals: name, mode: 'insensitive' },
                status: OpportunityStatus.PUBLISHED,
                deletedAt: null
            },
            orderBy: { postedAt: 'desc' }
        });

        if (!latestOpportunity) {
            return null;
        }

        return {
            name: latestOpportunity.company,
            website: latestOpportunity.companyWebsite,
            logo: latestOpportunity.companyLogoUrl,
            stats: {
                activeJobs: activeCount
            }
        };
    }

    /**
     * Search/List unique companies
     */
    static async listCompanies(query?: string) {
        const companies = await prisma.opportunity.groupBy({
            by: ['company'],
            where: {
                status: OpportunityStatus.PUBLISHED,
                deletedAt: null,
                ...(query ? { company: { contains: query, mode: 'insensitive' } } : {})
            },
            _count: {
                id: true
            },
            orderBy: {
                company: 'asc'
            },
            take: 50
        });

        return companies.map((c) => ({
            name: c.company,
            slug: slugify(c.company),
            jobCount: c._count.id
        }));
    }
}
