/**
 * Opportunity service facade.
 *
 * Each concern lives in its own sibling module; this facade re-exports
 * them and keeps the legacy OpportunityService class delegating to
 * them, so existing imports from './opportunity.service' keep working
 * unchanged:
 *
 * - ./opportunityBulk.service (bulk DELETE/ARCHIVE/PUBLISH/EXPIRE)
 *
 * Nothing in those modules may import from opportunity.service.ts:
 * this facade imports them, so an import back would be a cycle.
 */

import { OpportunityBulkService } from './opportunityBulk.service';

export * from './opportunityBulk.service';

export class OpportunityService {
    // Bulk actions (./opportunityBulk.service)
    static async executeBulkAction(ids: string[], action: 'DELETE' | 'ARCHIVE' | 'PUBLISH' | 'EXPIRE', reason?: string) {
        return OpportunityBulkService.executeBulkAction(ids, action, reason);
    }
}
