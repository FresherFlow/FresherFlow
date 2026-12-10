import type { Application, RequestHandler } from 'express';
import cors from 'cors';
import { optionalAuth } from '../middleware/auth';
import { ensureDomainHost } from '../middleware/ensureDomain';
import { mcpSurfaceAuth } from '../middleware/mcpAccessToken';
import { getAdminHost } from '../utils/runtimeConfig';
// Import routes
import authRoutes from './auth';
import authTwoFactorRoutes from './authTwoFactor';
import authPasskeysRoutes from './authPasskeys';
import profileRoutes from './profile';
import opportunitiesRoutes from './opportunities';
import actionsRoutes from './actions';
import applicationsRoutes from './applications';
import feedbackRoutes from './feedback';
import appFeedbackRoutes from './appFeedback';
import savedRoutes from './saved';
import dashboardRoutes from './dashboard';
import alertsRoutes from './alerts';
import adminAuthRoutes from './admin/auth';
import adminOpportunitiesRoutes from './admin/opportunities';
import internalMcpListingRoutes from './internal/mcp/listings';
import internalMcpContributionRoutes from './internal/mcp/contributions';
import internalMcpWalkinsRoutes from './internal/mcp/walkins';
import internalRouteMetricsRoutes from './internal/routeMetrics';
import oauthRoutes from './oauth';
import adminFeedbackRoutes from './admin/feedback';
import adminAppFeedbackRoutes from './admin/appFeedback';
import adminSystemRoutes from './admin/system';
import adminAnalyticsRoutes from './admin/analytics';
import adminTotpRoutes from './admin/totp';
import adminSocialRoutes from './admin/social';
import adminQueuesRoutes from './admin/queues';
import adminPushRoutes from './admin/push';
import adminUsersRoutes from './admin/users';
import adminModeratorsRoutes from './admin/moderators';
import adminAuditRoutes from './admin/audit';
import adminReportsRoutes from './admin/reports';
import adminCommunityRoutes from './admin/community';
import adminModerationRoutes from './admin/moderation';
import adminTrustRoutes from './admin/trust';
import adminNotificationsRoutes from './admin/notifications';
import adminRoomsRoutes from './admin/rooms';
import adminTargetsRoutes from './admin/targets';
import adminProfilesRoutes from './admin/profiles';
import adminIngestionRoutes from './admin/ingestion';
import healthRoutes from './public/health';
import readyRoutes from './public/ready';
import companyRoutes from './public/companies';
import sitemapRoutes from './public/sitemap';
import cronRoutes from './cron';
import referralRoutes from './referrals';
import contributorsRoutes from './public/contributors';
import followsRoutes from './follows';
import joblinksRoutes from './public/joblinks';
import usernameRoutes from './username';
import publicStatsRoutes from './public/stats';
import resourcesRoutes from './resources';
import deviceTokenRoutes from './deviceToken';
import adminGovernmentJobsRoutes from './admin/governmentJobs';
import adminResourcesRoutes from './admin/resources';
import publicGovernmentJobsRoutes from './public/governmentJobs';
import publicWalkinsRoutes from './public/walkins';
import publicProfilesRoutes from './public/profiles';
import expireJobsRoute from './pipeline/expireJobs';
import pipelineRoutes from './pipeline/index';
import organizationsRoutes, { inviteRouter } from './organizations';
import recruiterCandidatesRoutes from './recruiterCandidates';
import candidateInterestsRoutes from './candidateInterests';
import candidateProjectsRoutes from './candidateProjects';
import communityJobsRouter from './community/jobs';
import communityNotificationsRouter from './community/notifications';
import communityDiscussionActivityRouter from './community/discussionActivity';
import communityUsersRouter from './community/users';
import communityPostsRouter from './community/communityPosts';
import communityInterviewsRouter from './community/interviews';
import communityUpdatesRouter from './community/updates';
import communityRoomsRouter from './community/rooms';
import fresherNeedsRouter from './fresherNeeds';
import ingestRouter from './ingest';

export interface MountRoutesOptions {
    isUserMode: boolean;
    isAdminMode: boolean;
    registerLimiter: RequestHandler;
    authLimiter: RequestHandler;
}

/**
 * Health and readiness probes. Called from index.ts BEFORE the readiness
 * gate on purpose: that gate answers 503 with a generic "Service
 * initializing..." body, which is the opposite of what a probe needs.
 * /ready has to run its own dependency check and report a structured
 * verdict while the app is still starting up.
 */
export function mountEarlyRoutes(app: Application): void {
    // Lightweight Health Check (Zero-DB, Zero-Auth)
    app.use('/api', healthRoutes);

    // Readiness probe; see the doc comment above.
    app.use('/api', readyRoutes);
}

/**
 * User-mode public/pipeline mounts that sit after the default rate limiter
 * and before the CSRF gate in index.ts. Kept as a separate phase so the
 * surrounding middleware order is unchanged.
 */
export function mountPreCsrfRoutes(app: Application, options: { isUserMode: boolean }): void {
    if (options.isUserMode) {
        app.use('/api/public/stats', publicStatsRoutes);
        app.use('/api/cron', cronRoutes);
        app.use('/api/pipeline', expireJobsRoute);
        // Phase 12 hiring pipelines. Mounted as a sibling on the same prefix:
        // expireJobsRoute owns its own job-expiry paths and is untouched, while this
        // router handles /organizations, /stages and /applications under it.
        app.use('/api/pipeline', pipelineRoutes);
    }
}

/**
 * The main route block: internal metrics/MCP/OAuth mounts followed by the
 * APP_MODE-gated user and admin routes. Called from index.ts at the exact
 * point where these mounts previously sat inline (after the feed handlers,
 * before express.static / 404 / error handler).
 */
export function mountRoutes(app: Application, options: MountRoutesOptions): void {
    const { isUserMode, isAdminMode, registerLimiter, authLimiter } = options;

    // Per-route cost metrics from the web app. Fire-and-forget ingest after the
    // response is sent, aggregated in Redis so burn can be attributed to routes
    // beyond Vercel's 12-hour Hobby retention. Service key only.
    app.use('/api/internal/route-metrics', internalRouteMetricsRoutes);

    // Full-payload listing API for the FresherFlow MCP server, gated on the
    // internal service key rather than an admin session: `opportunity.create` and
    // `opportunity.edit` are SUPER_ADMIN-only, so routing MCP writes through the
    // admin router would mean the MCP server holding super-admin credentials.
    // Mounted outside the mode split because it is infrastructure, not a
    // user-facing feature, and it is unreachable without INTERNAL_API_SECRET.
    // Credential: an OAuth 2.1 bearer token from a signed-in user (which sets
    // req.userId, so the RBAC checks below apply unchanged) or the first-party
    // service key for pipeline scripts. `mcpSurfaceAuth` owns that choice.
    app.use(
        '/api/internal/mcp',
        mcpSurfaceAuth,
        internalMcpListingRoutes,
        // Contributor + moderator tools (whoami, own submissions, review queue).
        internalMcpContributionRoutes,
        // Typed walk-in discovery for find_walkins.
        internalMcpWalkinsRoutes,
    );

    // OAuth 2.1 authorization server for AI clients: discovery documents, dynamic
    // client registration, consent, token exchange and revocation. Serves both
    // `/.well-known/*` and `/oauth/*` from this router.
    //
    // The app-wide CORS allowlist above is for the website's own origins. OAuth is
    // a cross-origin protocol surface: discovery, DCR and token requests come from
    // wherever the AI client runs, and there is no fixed list of those hosts.
    // Reflect the caller's Origin here instead — exactly what the Cloudflare OAuth
    // provider in the reference implementation does. These endpoints grant nothing
    // on their own: code exchange still needs PKCE and the registered redirect URI.
    app.use(
        ['/.well-known', '/oauth'],
        cors({
            origin: true,
            credentials: true,
            methods: ['GET', 'POST', 'OPTIONS'],
            allowedHeaders: ['Content-Type', 'Authorization'],
            exposedHeaders: ['WWW-Authenticate'],
            maxAge: 3600,
        }),
    );
    app.use(oauthRoutes);

    if (isUserMode) {
        app.use('/api/auth/register', registerLimiter);
        app.use('/api/auth/login', authLimiter);
        app.use('/api/auth', authRoutes);
        app.use('/api/auth/2fa', authTwoFactorRoutes);
        app.use('/api/auth/passkeys', authPasskeysRoutes);
        app.use('/api/profile', profileRoutes);
        app.use('/api/opportunities', optionalAuth, opportunitiesRoutes);
        app.use('/api/actions', actionsRoutes);
        app.use('/api/applications', applicationsRoutes);
        app.use('/api/saved', savedRoutes);
        app.use('/api/dashboard', dashboardRoutes);
        app.use('/api/alerts', alertsRoutes);
        app.use('/api/public/walkins', publicWalkinsRoutes);
        app.use('/api/public/companies', companyRoutes);
        app.use('/api/public/sitemap', sitemapRoutes);
        app.use('/api/public', joblinksRoutes);
        app.use('/api/opportunities', feedbackRoutes);
        app.use('/api/feedback', appFeedbackRoutes);
        app.use('/api/referrals', referralRoutes);
        app.use('/api/public/referrals', referralRoutes);
        app.use('/api/public/contributors', contributorsRoutes);
        app.use('/api/follows', followsRoutes);
        app.use('/api/username', usernameRoutes);
        app.use('/api/resources', resourcesRoutes);
        app.use('/api/device-token', deviceTokenRoutes);
        app.use('/api/public/government-jobs', publicGovernmentJobsRoutes);
        app.use('/api/public/profiles', publicProfilesRoutes);
        // Invite acceptance is mounted first so `/invites/*` is matched before the
        // organization router's `/:id` patterns can claim those paths.
        app.use('/api/organizations', inviteRouter);
        app.use('/api/organizations', organizationsRoutes);
        app.use('/api/recruiter', recruiterCandidatesRoutes);
        app.use('/api/interests', candidateInterestsRoutes);
        app.use('/api/candidate/projects', candidateProjectsRoutes);
        app.use('/api/jobs', communityJobsRouter);
        app.use('/api/discussions', communityDiscussionActivityRouter);
        app.use('/api/notifications', communityNotificationsRouter);
        app.use('/api/users', communityUsersRouter);
        app.use('/api/community', communityPostsRouter);
        app.use('/api/interviews', communityInterviewsRouter);
        app.use('/api/updates', communityUpdatesRouter);
        app.use('/api/rooms', communityRoomsRouter);
        app.use('/api', fresherNeedsRouter);
        app.use('/api/ingest', ingestRouter);
    }

    if (isAdminMode) {
        const adminDomain = getAdminHost();
        const restrictAdmin = ensureDomainHost(adminDomain);

        app.use('/api/admin/auth/totp', restrictAdmin, adminTotpRoutes);
        app.use('/api/admin/auth/login', authLimiter, restrictAdmin, adminAuthRoutes);
        app.use('/api/admin/auth', restrictAdmin, adminAuthRoutes);
        app.use('/api/admin/opportunities', restrictAdmin, adminOpportunitiesRoutes);
        app.use('/api/admin/feedback', restrictAdmin, adminFeedbackRoutes);
        app.use('/api/admin/app-feedback', restrictAdmin, adminAppFeedbackRoutes);
        app.use('/api/admin/system', restrictAdmin, adminSystemRoutes);
        app.use('/api/admin/analytics', restrictAdmin, adminAnalyticsRoutes);
        app.use('/api/admin/social-posts', restrictAdmin, adminSocialRoutes);
        app.use('/api/admin/queues', restrictAdmin, adminQueuesRoutes);
        app.use('/api/admin/push', restrictAdmin, adminPushRoutes);
        app.use('/api/admin/users', restrictAdmin, adminUsersRoutes);
        app.use('/api/admin/moderators', restrictAdmin, adminModeratorsRoutes);
        app.use('/api/admin/audit', restrictAdmin, adminAuditRoutes);
        app.use('/api/admin/reports', restrictAdmin, adminReportsRoutes);
        app.use('/api/admin/community', restrictAdmin, adminCommunityRoutes);
        app.use('/api/admin/moderation', restrictAdmin, adminModerationRoutes);
        app.use('/api/admin/trust', restrictAdmin, adminTrustRoutes);
        app.use('/api/admin/notifications', restrictAdmin, adminNotificationsRoutes);
        app.use('/api/admin/rooms', restrictAdmin, adminRoomsRoutes);
        app.use('/api/admin/government-jobs', restrictAdmin, adminGovernmentJobsRoutes);
        app.use('/api/admin/resources', restrictAdmin, adminResourcesRoutes);
        app.use('/api/admin/targets', restrictAdmin, adminTargetsRoutes);
        app.use('/api/admin/profiles', restrictAdmin, adminProfilesRoutes);
        app.use('/api/admin/ingestion', restrictAdmin, adminIngestionRoutes);
    }
}
