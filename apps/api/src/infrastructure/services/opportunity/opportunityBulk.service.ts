/**
 * Bulk lifecycle actions over a set of opportunities: DELETE, ARCHIVE,
 * PUBLISH and EXPIRE, plus the tag rows callers need afterwards.
 *
 * Extracted verbatim from opportunity.service.ts (OpportunityService);
 * the OpportunityService facade there delegates to this class.
 */

import prisma, { OpportunityStatus as DbOpportunityStatus } from '../../database/prisma';
import { OpportunityStatus } from '@fresherflow/types';

export class OpportunityBulkService {
    /**
     * Bulk action execution (DELETE, ARCHIVE, PUBLISH, EXPIRE)
     */
    static async executeBulkAction(ids: string[], action: 'DELETE' | 'ARCHIVE' | 'PUBLISH' | 'EXPIRE', reason?: string) {
        const now = new Date();
        let result: { count: number };
        let idsNeedingAlerts: string[] = [];

        switch (action) {
            case 'DELETE':
                // Only live rows are eligible: re-deleting an already-deleted row
                // would refresh its deletedAt and erase the original deletion
                // timestamp, breaking audit and any restore window.
                result = await prisma.opportunity.updateMany({
                    where: { id: { in: ids }, deletedAt: null },
                    data: { status: OpportunityStatus.ARCHIVED as unknown as DbOpportunityStatus, deletedAt: now, deletionReason: reason || 'Bulk deleted by admin' },
                });
                break;
            case 'ARCHIVE':
                result = await prisma.opportunity.updateMany({
                    where: { id: { in: ids }, deletedAt: null },
                    data: { status: OpportunityStatus.ARCHIVED as unknown as DbOpportunityStatus },
                });
                break;
            case 'PUBLISH': {
                // Publishing must never resurrect a soft-deleted listing. The old
                // query had no deletedAt guard while explicitly setting
                // deletedAt: null, so a bulk publish could silently un-delete rows
                // that had been removed and return them to the public feed.
                const liveIds = (await prisma.opportunity.findMany({
                    where: { id: { in: ids }, deletedAt: null },
                    select: { id: true, status: true },
                })).filter((row) =>
                    row.status !== (OpportunityStatus.PUBLISHED as unknown as DbOpportunityStatus)
                ).map((row) => row.id);

                idsNeedingAlerts = liveIds;
                result = liveIds.length > 0
                    ? await prisma.opportunity.updateMany({
                        where: { id: { in: liveIds }, deletedAt: null },
                        data: { status: OpportunityStatus.PUBLISHED as unknown as DbOpportunityStatus, expiredAt: null },
                    })
                    : { count: 0 };
                break;
            }
            case 'EXPIRE':
                result = await prisma.opportunity.updateMany({
                    where: { id: { in: ids }, deletedAt: null },
                    data: { expiredAt: now },
                });
                break;
            default:
                throw new Error('Invalid bulk action');
        }

        const oppsForTags = await prisma.opportunity.findMany({
            where: { id: { in: ids }, deletedAt: null },
            select: { id: true, slug: true, company: true, category: true, employmentTypes: true, recruitmentMethod: true, sector: true, locations: true, requiredSkills: true, title: true, allowedPassoutYears: true }
        });

        return {
            result,
            idsNeedingAlerts,
            oppsForTags,
        };
    }
}
