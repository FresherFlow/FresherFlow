import './bootstrap';


import fs from 'fs';
import path from 'path';

import express, { Application } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import cookieParser from 'cookie-parser';
import * as Sentry from '@sentry/node';
import { requestIdMiddleware } from './middleware/requestId';
import { errorHandler } from './middleware/errorHandler';
import { env } from '@fresherflow/utils';
import { logger, setupCleanLogging } from '@fresherflow/utils';
import { getPublicSiteUrl, getRootDomainHost } from './utils/runtimeConfig';
// redis not used here
import { observabilityMiddleware } from './middleware/observability';
import httpLogger from './middleware/httpLogger';

setupCleanLogging();

import { csrfGate } from './middleware/csrf';

import { mountEarlyRoutes, mountPreCsrfRoutes, mountRoutes } from './routes/index';

import { StaticFeedService } from './infrastructure/services/opportunity/staticFeed.service';
import { initializeQueueListeners } from './infrastructure/services/alerts/push-notification.service';
import { installShutdownHandlers, markReady } from './utils/readiness';
import {
    FEED_ARTIFACT_CACHE_CONTROL,
    sendFeedArtifactFile,
    sendStoredJsonArtifact,
} from './utils/feedArtifacts';


const app: Application = express();
let isAppReady = false;
const PORT = env.PORT || 5000;
const APP_MODE = env.APP_MODE;
const isUserMode = APP_MODE === 'all' || APP_MODE === 'user';
const isAdminMode = APP_MODE === 'all' || APP_MODE === 'admin';
const rootDomainHost = getRootDomainHost();

function extractClientIp(req: express.Request): string {
    // `req.ip` is resolved through Express's explicitly configured trusted-proxy
    // chain. Reading forwarding headers directly lets callers forge a fresh
    // rate-limit key on every request. Bucket IPv6 clients by subnet to prevent
    // trivial address rotation from bypassing per-IP limits.
    const raw = (req.ip || req.socket.remoteAddress || 'unknown').trim().replace(/^::ffff:/, '');
    return raw === 'unknown' ? raw : ipKeyGenerator(raw);
}

// Trust proxy for Render/Vercel/Load Balancers
if (env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
}

// Request ID (must be first for logging)
app.use(requestIdMiddleware);

// HTTP Request Logging (colorful!)
app.use(httpLogger);

// Security
app.use(helmet());

// Cookies

// codeql[js/missing-csrf-middleware]
// lgtm[js/missing-csrf-middleware]
app.use(cookieParser());

function normalizeOrigin(value: string): string | null {
    const trimmed = value.split(',')[0].trim();
    if (!trimmed) return null;
    try {
        return new URL(trimmed).origin;
    } catch {
        try {
            return new URL(`https://${trimmed}`).origin;
        } catch {
            return null;
        }
    }
}

// CORS allowlist:
// - explicit entries from env
// - safe defaults for local dev
// - optional wildcard for fresherflow subdomains in production
const configuredOrigins = [
    ...(env.FRONTEND_URLS || '').split(','),
    ...(env.FRONTEND_URL || '').split(','),
    'http://localhost:3000',
    'http://localhost:3001'
]
    .flatMap((value) => (value || '').split(','))
    .map(normalizeOrigin)
    .filter((origin): origin is string => Boolean(origin));

const allowedOrigins = new Set(configuredOrigins);
const allowManagedSubdomains = Boolean(rootDomainHost);

function isAllowedOrigin(origin: string): boolean {
    const normalized = normalizeOrigin(origin);
    if (!normalized) return false;
    if (allowedOrigins.has(normalized)) return true;

    try {
        const parsed = new URL(normalized);
        const host = parsed.hostname.toLowerCase();

        // Strictly allow localhost / 127.0.0.1 on ports 3000, 3001, or default ports for local development
        if (host === 'localhost' || host === '127.0.0.1') {
            const port = parsed.port;
            return port === '3000' || port === '3001' || port === '';
        }

        if (!allowManagedSubdomains || !rootDomainHost) return false;
        return parsed.protocol === 'https:' && (host === rootDomainHost || host.endsWith(`.${rootDomainHost}`));
    } catch {
        return false;
    }
}

app.use(cors({
    origin: (origin, callback) => {
        // Allow requests with no origin (like mobile apps or curl)
        if (!origin) return callback(null, true);

        if (isAllowedOrigin(origin)) {
            return callback(null, true);
        }

        logger.warn('CORS blocked request origin', { origin, mode: APP_MODE });
        return callback(null, false); // Return false instead of error to avoid crashing req
    },
    credentials: true,
    allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Refresh-Token',
        'X-Requested-With',
        'X-Requested-From',
        'X-Request-Id',
        'sentry-trace',
        'baggage',
        'Cache-Control',
        'Pragma'
    ],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'],
    exposedHeaders: ['Content-Range', 'X-Content-Range', 'WWW-Authenticate'],
    maxAge: 3600 // Cache preflight for 1 hour
}));

// Body parsing
app.use(express.json());
app.use(express.urlencoded({ extended: true }));


// observabilityMiddleware
app.use(observabilityMiddleware);

// Health/readiness probes, mounted before the readiness gate below (see mountEarlyRoutes).
mountEarlyRoutes(app);

// Readiness Middleware for all other routes
app.use((req, res, next) => {
    if (req.path === '/health' || req.path === '/api/health') return next();
    if (req.path === '/ready' || req.path === '/api/ready') return next();
    if (!isAppReady) {
        return res.status(503).json({ error: { message: 'Service initializing...' } });
    }
    next();
});

// Rate Limiting
const defaultLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 200, // 200 requests per minute
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => extractClientIp(req),
    skip: (req) =>
        req.path === '/api/auth/me'
        || req.path === '/api/admin/auth/me'
        // MCP and OAuth already have dedicated per-user / per-route limiters
        // downstream. Counting them in this shared per-IP bucket lets retries
        // from one connection exhaust the budget of every other connection
        // behind the same egress IP, which surfaces as an unexplained 429.
        || req.path.startsWith('/api/internal/mcp/')
        || req.path.startsWith('/oauth/')
        || req.path === '/api/auth/refresh',
    handler: (req, res) => {
        logger.warn('Rate limit exceeded', {
            ip: extractClientIp(req),
            path: req.path,
            requestId: req.requestId
        });
        res.status(429).json({
            error: {
                message: 'Too many requests, please try again later',
                requestId: req.requestId
            }
        });
    }
});

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 500, // 500 login attempts (Relaxed for dev)
    keyGenerator: (req) => extractClientIp(req),
    skipSuccessfulRequests: true
});

const registerLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, // 1 hour
    max: 100, // 100 registrations (Relaxed for dev)
    keyGenerator: (req) => extractClientIp(req)
});

// Session-check endpoints are called frequently by edge middleware and app bootstrap.
const sessionCheckLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5000,
    keyGenerator: (req) => extractClientIp(req),
    standardHeaders: true,
    legacyHeaders: false
});

// Apply default rate limiting
app.use(defaultLimiter);
mountPreCsrfRoutes(app, { isUserMode });

// ============================================================================
// ============================================================================
// Middleware Setup
// ============================================================================

// CSRF Protection (Gate)
app.use(csrfGate);

// Rate Limiting moved up
if (isUserMode) {
    app.use('/api/auth/me', sessionCheckLimiter);
}
if (isAdminMode) {
    app.use('/api/admin/auth/me', sessionCheckLimiter);
}

// ============================================================================
// Routes
// ============================================================================

// Health check
app.get(['/health', '/api/health'], (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Quiet fallback endpoints for bot hits that commonly target the API domain
app.get('/', (_req, res) => {
    res.status(200).send('FresherFlow API');
});

app.get('/favicon.ico', (_req, res) => {
    res.status(204).end();
});

app.get('/robots.txt', (_req, res) => {
    res.type('text/plain').send('User-agent: *\nDisallow: /');
});

app.get('/feeds/bootstrap-feed.min.json', async (req, res) => {
    try {
        // FEED_SOURCE=db forces generation from Postgres on every request,
        // bypassing any cached static file. Postgres is the source of truth.
        const serveFromDb = env.FEED_SOURCE === 'db';
        const filePath = path.join(process.cwd(), 'public', 'feeds', 'bootstrap-feed.min.json');
        if (!serveFromDb && sendFeedArtifactFile(res, filePath)) return;

        // Generated live from Postgres
        const results = await StaticFeedService.generateBootstrapFeed();
        res.setHeader('Cache-Control', FEED_ARTIFACT_CACHE_CONTROL);
        res.json(results);

        // Background refresh to (re)create the static file (CDN path only)
        if (!serveFromDb) {
            const { scheduleDiscoveryFeedRefresh } = await import(
                './infrastructure/services/opportunity/feedRefresh'
            );
            void scheduleDiscoveryFeedRefresh('bootstrap');
        }
    } catch (error) {
        logger.error('Failed to serve bootstrap feed', error);
        res.status(500).json({ error: { message: 'Internal server error' } });
    }
});

app.get('/feeds/government-feed.json', async (_req, res) => {
    try {
        const serveFromDb = env.FEED_SOURCE === 'db';
        const filePath = path.join(process.cwd(), 'public', 'feeds', 'government-feed.json');
        if (!serveFromDb && sendFeedArtifactFile(res, filePath)) return;
        const results = await StaticFeedService.generateGovernmentFeed();
        res.setHeader('Cache-Control', FEED_ARTIFACT_CACHE_CONTROL);
        res.json(results);
    } catch (error) {
        logger.error('Failed to serve government feed', error);
        res.status(500).json({ error: { message: 'Internal server error' } });
    }
});

// FEED_SOURCE=db read path: the same feeds the CDN serves, generated live
// from Postgres instead of a prebuilt snapshot.
app.get('/feeds/feed-index.json', async (_req, res) => {
    try {
        // Serve the snapshot when one exists. This route used to regenerate on
        // every request even in CDN mode, so the single most-requested feed was
        // also the most expensive one to answer.
        const serveFromDb = env.FEED_SOURCE === 'db';
        const filePath = path.join(process.cwd(), 'public', 'feeds', 'feed-index.json');
        if (!serveFromDb && sendFeedArtifactFile(res, filePath)) return;

        const results = await StaticFeedService.generateFeedIndex();
        res.setHeader('Cache-Control', FEED_ARTIFACT_CACHE_CONTROL);
        res.json(results);
    } catch (error) {
        logger.error('Failed to serve feed index', error);
        res.status(500).json({ error: { message: 'Internal server error' } });
    }
});

app.get('/feeds/expired-feed.min.json', async (_req, res) => {
    try {
        const serveFromDb = env.FEED_SOURCE === 'db';
        const filePath = path.join(process.cwd(), 'public', 'feeds', 'expired-feed.min.json');
        if (!serveFromDb && sendFeedArtifactFile(res, filePath)) return;

        const results = await StaticFeedService.generateExpiredFeed();
        res.setHeader('Cache-Control', FEED_ARTIFACT_CACHE_CONTROL);
        res.json(results);
    } catch (error) {
        logger.error('Failed to serve expired feed', error);
        res.status(500).json({ error: { message: 'Internal server error' } });
    }
});

app.get('/meta/feed-version.json', async (_req, res) => {
    // The web reader uses this sentinel in DB mode to skip version lookup. Keep
    // the route contract complete for other consumers and prevent intermediaries
    // from pinning the sentinel if the source mode changes during a rollout.
    if (env.FEED_SOURCE === 'db') {
        res.setHeader('Cache-Control', 'no-store');
        return res.json({ version: 'db', stable: true });
    }

    try {
        const filePath = path.join(process.cwd(), 'public', 'meta', 'feed-version.json');
        if (await sendStoredJsonArtifact(res, 'meta/feed-version.json', filePath)) return;
        return res.status(503).json({ error: { message: 'Feed version unavailable' } });
    } catch (error) {
        logger.error('Failed to serve feed version', error);
        return res.status(500).json({ error: { message: 'Internal server error' } });
    }
});

app.get('/jobs/:id.json', async (req, res) => {
    try {
        const { id } = req.params;
        // id is a uuid or slug; reject anything else before it reaches the DB.
        if (!/^[a-zA-Z0-9-_]+$/.test(id)) {
            return res.status(400).json({ error: { message: 'Invalid opportunity id' } });
        }

        const detail = await StaticFeedService.generateOpportunityDetail(id);
        if (!detail) {
            return res.status(404).json({ error: { message: 'Opportunity not found' } });
        }
        res.setHeader('Cache-Control', FEED_ARTIFACT_CACHE_CONTROL);
        res.json(detail);
    } catch (error) {
        logger.error('Failed to serve opportunity detail', error);
        res.status(500).json({ error: { message: 'Internal server error' } });
    }
});

app.get('/companies.json', async (_req, res) => {
    try {
        const results = await StaticFeedService.generateCompaniesMetadata();
        res.setHeader('Cache-Control', FEED_ARTIFACT_CACHE_CONTROL);
        res.json(results);
    } catch (error) {
        logger.error('Failed to serve companies metadata', error);
        res.status(500).json({ error: { message: 'Internal server error' } });
    }
});

app.get('/skills.json', async (_req, res) => {
    try {
        const results = await StaticFeedService.generateSkillsMetadata();
        res.setHeader('Cache-Control', FEED_ARTIFACT_CACHE_CONTROL);
        res.json(results);
    } catch (error) {
        logger.error('Failed to serve skills metadata', error);
        res.status(500).json({ error: { message: 'Internal server error' } });
    }
});

// These catalog files are maintained by ingestion metadata sync rather than
// derived from the Opportunity tables. Serve the canonical R2 artifact in
// FEED_SOURCE=db mode, with the checked-out copy available for local development.
app.get('/education.json', async (_req, res) => {
    try {
        const filePath = path.join(process.cwd(), 'public', 'education.json');
        if (await sendStoredJsonArtifact(res, 'education.json', filePath)) return;
        return res.status(503).json({ error: { message: 'Education metadata unavailable' } });
    } catch (error) {
        logger.error('Failed to serve education metadata', error);
        return res.status(500).json({ error: { message: 'Internal server error' } });
    }
});

app.get('/cities.json', async (_req, res) => {
    try {
        const filePath = path.join(process.cwd(), 'public', 'cities.json');
        if (await sendStoredJsonArtifact(res, 'cities.json', filePath)) return;
        return res.status(503).json({ error: { message: 'Cities metadata unavailable' } });
    } catch (error) {
        logger.error('Failed to serve cities metadata', error);
        return res.status(500).json({ error: { message: 'Internal server error' } });
    }
});

app.get('/meta/company-slug-history.json', async (_req, res) => {
    try {
        const filePath = path.join(process.cwd(), 'public', 'meta', 'company-slug-history.json');
        if (await sendStoredJsonArtifact(res, 'meta/company-slug-history.json', filePath)) return;
        // Slug history is durable state: an empty default could turn previously
        // indexed company URLs into 404s, so surface a missing artifact clearly.
        return res.status(503).json({ error: { message: 'Company history unavailable' } });
    } catch (error) {
        logger.error('Failed to serve company slug history', error);
        return res.status(500).json({ error: { message: 'Internal server error' } });
    }
});

app.get('/meta/stats.json', async (_req, res) => {
    try {
        const results = await StaticFeedService.getCachedStats();
        res.setHeader('Cache-Control', FEED_ARTIFACT_CACHE_CONTROL);
        res.json(results);
    } catch (error) {
        logger.error('Failed to serve feed stats', error);
        res.status(500).json({ error: { message: 'Internal server error' } });
    }
});

// ---------------------------------------------------------------------------
// Remaining db-mode artifacts.
//
// The CDN is served from R2, so in cdn mode these routes only ever read the
// local snapshot (or 404 on a stateless deploy). FEED_SOURCE=db generates them
// from Postgres instead, which is what makes local development and a
// pre-CDN deployment work without any CDN dependency.
// ---------------------------------------------------------------------------

app.get('/feeds/links.min.json', async (_req, res) => {
    try {
        const serveFromDb = env.FEED_SOURCE === 'db';
        const filePath = path.join(process.cwd(), 'public', 'feeds', 'links.min.json');
        if (!serveFromDb && sendFeedArtifactFile(res, filePath)) return;
        const results = await StaticFeedService.generateLinksFeed();
        res.setHeader('Cache-Control', FEED_ARTIFACT_CACHE_CONTROL);
        res.json(results);
    } catch (error) {
        logger.error('Failed to serve links feed', error);
        res.status(500).json({ error: { message: 'Internal server error' } });
    }
});

app.get('/feeds/walkins-feed.json', async (_req, res) => {
    try {
        const serveFromDb = env.FEED_SOURCE === 'db';
        const filePath = path.join(process.cwd(), 'public', 'feeds', 'walkins-feed.json');
        if (!serveFromDb && sendFeedArtifactFile(res, filePath)) return;
        const results = await StaticFeedService.generateWalkinFeed();
        res.setHeader('Cache-Control', FEED_ARTIFACT_CACHE_CONTROL);
        res.json(results);
    } catch (error) {
        logger.error('Failed to serve walk-ins feed', error);
        res.status(500).json({ error: { message: 'Internal server error' } });
    }
});

app.get('/sitemaps/sitemap-data.json', async (_req, res) => {
    try {
        const serveFromDb = env.FEED_SOURCE === 'db';
        const filePath = path.join(process.cwd(), 'public', 'sitemaps', 'sitemap-data.json');
        if (!serveFromDb && sendFeedArtifactFile(res, filePath)) return;
        if (!serveFromDb) {
            return res.status(404).json({ error: { message: 'Sitemap data not found' } });
        }
        const results = await StaticFeedService.generateSitemapData();
        res.setHeader('Cache-Control', FEED_ARTIFACT_CACHE_CONTROL);
        res.json(results);
    } catch (error) {
        logger.error('Failed to serve sitemap data', error);
        res.status(500).json({ error: { message: 'Internal server error' } });
    }
});

app.get('/companies/:slug.json', async (req, res) => {
    try {
        const { slug } = req.params;
        if (!/^[a-zA-Z0-9-_]+$/.test(slug)) {
            return res.status(400).json({ error: { message: 'Invalid company slug' } });
        }

        const serveFromDb = env.FEED_SOURCE === 'db';
        const filePath = path.join(process.cwd(), 'public', 'companies', `${path.basename(slug)}.json`);
        if (!serveFromDb && sendFeedArtifactFile(res, filePath)) return;

        // Generating every company shard is a full catalogue grouping; only db
        // mode should ever pay for it on a request.
        if (!serveFromDb) {
            return res.status(404).json({ error: { message: 'Company shard not found' } });
        }

        const shards = await StaticFeedService.generateCompanyShards();
        const shard = shards.find((entry) => entry.slug === slug);
        if (!shard) {
            return res.status(404).json({ error: { message: 'Company shard not found' } });
        }
        res.setHeader('Cache-Control', FEED_ARTIFACT_CACHE_CONTROL);
        res.json(shard.data);
    } catch (error) {
        logger.error('Failed to serve company shard', error);
        res.status(500).json({ error: { message: 'Internal server error' } });
    }
});

app.get('/companies-directory.min.json', async (_req, res) => {
    try {
        const serveFromDb = env.FEED_SOURCE === 'db';
        const filePath = path.join(process.cwd(), 'public', 'companies-directory.min.json');
        if (!serveFromDb && sendFeedArtifactFile(res, filePath)) return;

        // Generate the directory itself. This used to fall back to
        // generateBootstrapFeed(), which returns a feed object where every
        // consumer expects a company array — a wrong-shape 200 that parses.
        const results = await StaticFeedService.generateCompaniesMetadata();
        res.setHeader('Cache-Control', FEED_ARTIFACT_CACHE_CONTROL);
        res.json(results);
    } catch (error) {
        logger.error('Failed to serve companies directory', error);
        res.status(500).json({ error: { message: 'Internal server error' } });
    }
});

app.get('/categories/:id.json', async (req, res) => {
    try {
        const { id } = req.params;
        // Prevent path traversal using a strict alphanumeric check
        if (!/^[a-zA-Z0-9-_]+$/.test(id)) {
            return res.status(400).json({ error: { message: 'Invalid category ID' } });
        }

        const serveFromDb = env.FEED_SOURCE === 'db';
        const filePath = path.join(process.cwd(), 'public', 'categories', `${path.basename(id)}.json`);
        if (!serveFromDb && sendFeedArtifactFile(res, filePath)) return;

        if (serveFromDb) {
            const shards = await StaticFeedService.generateCategoryShards();
            const shard = shards.find((entry) => entry.id === id);
            if (shard) {
                res.setHeader('Cache-Control', FEED_ARTIFACT_CACHE_CONTROL);
                return res.json(shard.data);
            }
        }

        res.status(404).json({ error: { message: 'Category shard not found' } });
    } catch (error) {
        logger.error('Failed to serve category shard', error);
        res.status(500).json({ error: { message: 'Internal server error' } });
    }
});

app.get(/^\/(sitemaps\/)?sitemap.*\.xml$/, async (req, res) => {
    try {
        const sitemapName = path.basename(req.path) || 'sitemap.xml';
        // Prevent path traversal with a strict filename check
        if (!/^sitemap[a-zA-Z0-9-_]*\.xml$/.test(sitemapName)) {
            res.status(400).send('Invalid sitemap name');
            return;
        }

        const filePath = path.join(process.cwd(), 'public', 'sitemaps', path.basename(sitemapName));
        if (fs.existsSync(filePath)) {
            res.type('application/xml').send(fs.readFileSync(filePath, 'utf-8'));
            return;
        }

        // Fallback for primary sitemaps
        if (sitemapName === 'sitemap.xml' || sitemapName === 'sitemap-index.xml') {
            const xml = await StaticFeedService.generateSitemap();
            res.type('application/xml').send(xml);
            return;
        }

        res.status(404).send('Sitemap not found');
    } catch (error) {
        logger.error('Failed to serve sitemap', error);
        res.status(500).json({ error: { message: 'Internal server error' } });
    }
});

mountRoutes(app, { isUserMode, isAdminMode, registerLimiter, authLimiter });

// ============================================================================
// Error Handling
// ============================================================================

// Explicit API and feed routes must win over static files. A checked-out feed
// snapshot must not shadow FEED_SOURCE=db and return stale bytes before the
// source-aware handlers above can run.
app.use(express.static('public'));

// 404 handler
app.use((req, res) => {
    res.status(404).json({
        error: {
            code: 'NOT_FOUND',
            message: 'Route not found',
            requestId: req.requestId
        }
    });
});

// Sentry error handler (must be BEFORE other error handlers)
if (env.SENTRY_DSN) {
    Sentry.setupExpressErrorHandler(app);
}

// Central error handler (must be last)
app.use(errorHandler);

// ============================================================================
// Server Start
// ============================================================================

const server = app.listen(PORT, () => {
    logger.info(`Server running on port ${PORT}`);
    logger.info(`Environment: ${env.NODE_ENV || 'development'}`);
    logger.info(`API mode: ${APP_MODE}`);
    logger.info(`Frontend URL: ${getPublicSiteUrl()}`);
    logger.info(`Sentry: ${env.SENTRY_DSN ? 'Enabled' : 'Disabled'}`);

    // A missing cookie domain is not fatal to the API, but it silently splits
    // the session between the web host and this API host: the web proxy never
    // sees the API's cookies, so protected routes bounce to /login and the MCP
    // handoff loops between /login and /oauth/authorize. Say it once at boot
    // instead of letting users discover it.
    if (env.NODE_ENV === 'production') {
        void import('./utils/runtimeConfig').then(({ getCookieDomain }) => {
            if (!getCookieDomain()) {
                logger.error(
                    '[auth] No cookie domain resolved. Set AUTH_COOKIE_DOMAIN to your registrable domain, '
                    + 'dot-prefixed, or set PUBLIC_FRONTEND_URL. Without it the web app and the API do not share the session '
                    + 'cookie, so MCP sign-in loops between /login and /oauth/authorize and every protected '
                    + 'web route bounces back to /login.',
                );
            }
        });
    }

    // Start background services asynchronously
    initializeBackgroundServices().catch((err) => {
        logger.error('Failed to initialize background services', err);
    });
});

server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
        logger.error(
            `Port ${PORT} is already in use. Another API process is still running and holding the port. ` +
            `Stop it first (pnpm kill:port), then restart. Exiting.`
        );
    } else {
        logger.error('HTTP server error', err);
    }
    process.exit(1);
});

async function initializeBackgroundServices() {
    try {
        // 1. Firebase Admin SDK
        const { initializeFirebase } = await import('./lib/firebase');
        await initializeFirebase();
        
        // 2. Sentry Error Monitoring
        if (env.SENTRY_DSN) {
            Sentry.init({
                dsn: env.SENTRY_DSN,
                environment: env.NODE_ENV,
                tracesSampleRate: env.NODE_ENV === 'production' ? 0.1 : 1.0,
            });
        }
        
        // 3. BullMQ Listeners
        try {
            initializeQueueListeners();
        } catch (err) {
            logger.warn('Queue listeners initialization skipped or failed', err);
        }

        isAppReady = true;
        markReady();
        logger.info('Background services initialized successfully. Service is ready.');
    } catch (err) {
        logger.error('Critical failure in background initialization', err);
        // We still set it to true to allow degraded service if needed,
        // or you could leave it false to keep returning 503 depending on requirements.
        // Let's set it to true so the API isn't completely dead.
        isAppReady = true;
        markReady();
    }
}

// Graceful shutdown.
// The drain contract lives in `src/utils/readiness.ts` (shared with the
// `/api/ready` probe): first flip to draining so the load balancer stops
// sending work, then stop accepting new connections while in-flight requests
// finish, then release Redis and the Prisma pool. The watchdog in `shutdown()`
// bounds the whole sequence by SHUTDOWN_TIMEOUT_MS (default 10s).
installShutdownHandlers({
    stopHttp: () =>
        new Promise<void>((resolve, reject) => {
            server.close((err) => {
                if (err) {
                    logger.error('Error closing HTTP server', err);
                    reject(err);
                    return;
                }
                logger.info('HTTP server closed');
                resolve();
            });
        }),
});

// Unhandled promise rejections
process.on('unhandledRejection', (reason, promise) => {
    logger.error('Unhandled Rejection', { reason, promise });
    if (env.SENTRY_DSN) {
        Sentry.captureException(reason);
    }
});

export default app;


