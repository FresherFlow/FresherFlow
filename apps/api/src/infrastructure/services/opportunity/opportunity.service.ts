/**
 * Opportunity service facade.
 *
 * Each concern lives in its own sibling module; this facade re-exports
 * them and keeps the legacy OpportunityService class delegating to
 * them, so existing imports from './opportunity.service' keep working
 * unchanged:
 *
 * - ./opportunityShared (editable-field allowlist and the update-payload
 *   builder; not a service - only buildOpportunityUpdateData, which
 *   this module already exported, is re-exported from it)
 * - ./opportunityLifecycle.service (create, publish, update, soft
 *   delete and expire for a single opportunity)
 * - ./opportunityReads.service (admin list and eligibility-filtered
 *   reads)
 * - ./opportunityBulk.service (bulk DELETE/ARCHIVE/PUBLISH/EXPIRE)
 *
 * Nothing in those modules may import from opportunity.service.ts:
 * this facade imports them, so an import back would be a cycle.
 */

import { Opportunity } from '@fresherflow/types';
import { OpportunityBulkService } from './opportunityBulk.service';
import { OpportunityLifecycleService } from './opportunityLifecycle.service';
import { OpportunityReadsService } from './opportunityReads.service';

// Name this module already exported before the split, re-exported from
// its new home in ./opportunityShared.
export { buildOpportunityUpdateData, buildOpportunityCreateData } from './opportunityShared';
export * from './opportunityBulk.service';
export * from './opportunityLifecycle.service';
export * from './opportunityReads.service';

export class OpportunityService {
    // Lifecycle writes (./opportunityLifecycle.service)
    static async createOpportunity(data: Partial<Opportunity>, adminId: string) {
        return OpportunityLifecycleService.createOpportunity(data, adminId);
    }

    static async publishOpportunity(id: string, adminId: string) {
        return OpportunityLifecycleService.publishOpportunity(id, adminId);
    }

    static async updateOpportunity(id: string, data: Partial<Opportunity>, adminId: string) {
        return OpportunityLifecycleService.updateOpportunity(id, data, adminId);
    }

    static async deleteOpportunity(id: string, adminId: string, reason: string) {
        return OpportunityLifecycleService.deleteOpportunity(id, adminId, reason);
    }

    static async expireOpportunity(id: string) {
        return OpportunityLifecycleService.expireOpportunity(id);
    }

    // Reads (./opportunityReads.service)
    static async getAllForAdmin(adminId?: string) {
        return OpportunityReadsService.getAllForAdmin(adminId);
    }

    static async getEligibleOpportunities(userId: string) {
        return OpportunityReadsService.getEligibleOpportunities(userId);
    }

    // Bulk actions (./opportunityBulk.service)
    static async executeBulkAction(ids: string[], action: 'DELETE' | 'ARCHIVE' | 'PUBLISH' | 'EXPIRE', reason?: string) {
        return OpportunityBulkService.executeBulkAction(ids, action, reason);
    }
}
