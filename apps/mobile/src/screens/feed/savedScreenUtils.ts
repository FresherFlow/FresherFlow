import type { Opportunity, SharedResource } from '@fresherflow/types';
import type { JobSector } from '@/utils/storage/scopedKeys';
import { isGovernmentOpportunity } from '@/utils/taxonomy';

export type SavedHeaderItem = { id: string; isHeader: true };
export type SavedListItem = SavedHeaderItem | Opportunity | SharedResource;

export const filterSavedJobsBySector = (
    savedJobs: Opportunity[] | null | undefined,
    sector: JobSector | null,
): Opportunity[] => {
    if (!savedJobs) return [];
    return savedJobs.filter((job) => {
        const isGov = isGovernmentOpportunity(job);
        if (sector === 'GOVERNMENT') {
            return isGov;
        } else {
            return !isGov;
        }
    });
};

export const buildSavedListData = ({
    activeTab,
    filteredSavedJobs,
    savedResources,
}: {
    activeTab: 'JOBS' | 'RESOURCES';
    filteredSavedJobs: Opportunity[];
    savedResources: SharedResource[];
}): SavedListItem[] => {
    if (activeTab === 'RESOURCES') {
        return [{ id: 'nudge-header-item', isHeader: true } satisfies SavedHeaderItem, ...savedResources];
    }
    return [{ id: 'nudge-header-item', isHeader: true } satisfies SavedHeaderItem, ...filteredSavedJobs];
};
