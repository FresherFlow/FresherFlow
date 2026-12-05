/**
 * Origin / cookie / issuer configuration for the API.
 *
 * The implementation moved to `@fresherflow/feed` because the API and the
 * worker must agree on every one of these values: the worker writes sitemap
 * `<loc>` entries and the revalidation target from the same origin the API puts
 * in an OAuth issuer and a share link. Two copies of this file existed and had
 * to be edited together; this path is now a re-export so existing imports keep
 * working and no second implementation can drift.
 *
 * Do not add logic here. Add it to `packages/feed/src/runtimeConfig.ts`.
 */
export {
    getPublicSiteUrl,
    getAppSiteUrl,
    getAdminSiteUrl,
    getAdminHost,
    getCanonicalShareOrigin,
    getRootDomainHost,
    getApiPublicUrl,
    getMcpPublicUrl,
    getCookieDomain,
} from '@fresherflow/feed';
