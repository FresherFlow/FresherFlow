import Fuse from 'fuse.js';
import type { Opportunity } from '@fresherflow/types';

export type GovtFeedItem =
  | { type: 'opportunity'; data: Opportunity; index: number; key: string }
  | { type: 'skeleton'; key: string }
  | { type: 'empty'; key: string };

export const createGovtSearchIndex = (
    opportunities: Opportunity[],
    debouncedSearchQuery: string,
): Fuse<Opportunity> | null => {
  if (opportunities.length === 0 || debouncedSearchQuery.trim().length < 2) return null;
  return new Fuse(opportunities, {
    keys: [
      'title',
      'company',
      'governmentJobDetails.examName',
      'governmentJobDetails.recruitingBody',
      'governmentJobDetails.posts.name',
      'jobFunction',
      'locations'
    ],
    threshold: 0.3,
  });
};

export const filterGovtOpportunities = (
    opportunities: Opportunity[],
    searchQuery: string,
    debouncedSearchQuery: string,
    fuseIndex: Fuse<Opportunity> | null,
): Opportunity[] => {
  if (!searchQuery.trim()) return opportunities;
  if (fuseIndex && debouncedSearchQuery.trim().length >= 2) {
    return fuseIndex.search(debouncedSearchQuery).map(r => r.item);
  }
  return opportunities;
};

export const buildGovtFeedListData = ({
    isBootstrapping,
    filteredOpportunities,
    isRefreshing,
    isSyncing,
}: {
    isBootstrapping: boolean;
    filteredOpportunities: Opportunity[];
    isRefreshing: boolean;
    isSyncing: boolean;
}): GovtFeedItem[] => {
  const data: GovtFeedItem[] = [];

  if ((isBootstrapping || (filteredOpportunities.length === 0 && isSyncing)) && !isRefreshing) {
    [1, 2, 3].forEach(i => data.push({ type: 'skeleton', key: `skeleton-${i}` }));
    return data;
  }

  if (filteredOpportunities.length === 0) {
    data.push({ type: 'empty', key: 'empty' });
  } else {
    const seenIds = new Set<string>();
    filteredOpportunities.forEach((item, index) => {
      if (!seenIds.has(item.id)) {
        seenIds.add(item.id);
        data.push({ type: 'opportunity', data: item, index, key: `govt-job-${item.id}` });
      }
    });
  }

  return data;
};
