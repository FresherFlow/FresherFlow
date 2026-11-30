/**
 * Metro alias target for `@fresherflow/utils`.
 *
 * The package barrel (`packages/utils/src/index.ts`) re-exports server-only
 * modules — the winston logger, JWT helpers, the AWS SDK, `natural`,
 * `compromise` — and `auth.ts` imports Node's `crypto`. Resolving the barrel in
 * the app pulls those into the React Native bundle and fails the Android build
 * outright ("Unable to resolve module crypto").
 *
 * This module re-exports only the pure helpers the app uses. TypeScript still
 * type-checks call sites against the package's published declarations, so the
 * import sites stay unchanged.
 *
 * Keep this list minimal: every module named here reaches the shipped JS bundle.
 */
export { slugify } from '../../../../packages/utils/src/slugify';
export { normalizeOpportunityUrl } from '../../../../packages/utils/src/urlNormalization';
export {
  BRAND_DOMAINS,
  getCompanyDomain,
  getRootDomain,
} from '../../../../packages/utils/src/domains';
export { getDisplayHandle } from '../../../../packages/utils/src/user';
export { calculateProfileCompletion } from '../../../../packages/utils/src/profile/completion';
export {
  PROFILE_BOOST_DAYS,
  getProfilePageState,
} from '../../../../packages/utils/src/profile/publicPage';
export {
  calculateOpportunityMatch,
  checkEligibility,
  isNotEligible,
} from '../../../../packages/utils/src/eligibility/match';
export type { EligibilityResult } from '../../../../packages/utils/src/eligibility/match';
