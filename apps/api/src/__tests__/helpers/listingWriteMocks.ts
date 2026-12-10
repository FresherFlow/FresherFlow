import { vi } from 'vitest';

// Module fakes shared by the listing write-path suites.
//
// mcp-listing-write.test.ts and promote-gate.test.ts both drive the same
// listing write path, so every downstream side effect (alerts, publish hooks,
// feed refresh, CDN upload, cache invalidation) is stubbed identically here.
// The DB boundary differs per suite and stays local to each file.

export const notificationServiceMock = {
    sendNewJobAlerts: async () => ({}),
};

export const publishServiceMock = {
    handleOpportunityPublished: vi.fn(async () => undefined),
    getGranularTagsForOpportunity: () => [],
};

export const feedRefreshMock = {
    scheduleDiscoveryFeedRefresh: vi.fn(async () => undefined),
    refreshFeedsAndAnnounce: vi.fn(async () => undefined),
};

export const staticFeedServiceMock = {
    StaticFeedService: { uploadSingleJob: vi.fn(async () => undefined) },
};

export const webRevalidationServiceMock = {
    notifyWebFeedChanged: vi.fn(async () => undefined),
};

export const publicOpportunityCacheMock = {
    invalidatePublicOpportunityCache: vi.fn(async () => undefined),
};

export const adminCacheMock = {
    adminCache: { invalidate: vi.fn(), invalidateLists: vi.fn() },
};