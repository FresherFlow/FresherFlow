/**
 * Fresher-needs service: walk-ins today, saved searches, referral
 * requests, salary reports and the company hub.
 *
 * Each concern lives in its own sibling module; this facade re-exports
 * them so existing imports from './fresherNeeds.service' keep working.
 * Shared author-shaping helpers live in ./fresherNeedsShared (not
 * re-exported here).
 */

export * from './fresherNeedsWalkIns.service';
export * from './fresherNeedsSavedSearches.service';
export * from './fresherNeedsReferrals.service';
export * from './fresherNeedsSalaryReports.service';
export * from './fresherNeedsCompanyHub.service';
