import { z } from 'zod';

function parseBooleanEnv(value: unknown, defaultValue: boolean): boolean {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
        const normalized = value.toLowerCase().trim();
        if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
        if (['false', '0', 'no', 'off'].includes(normalized)) return false;
    }
    return defaultValue;
}

// `staging` is a real deployment value (`apps/api/src/lib/firebase.ts` picks a
// project from it). A strict enum here would make the whole proxy throw on the
// first read rather than defaulting, so it is part of the accepted set.
const nodeEnvSchema = z.enum(['development', 'test', 'staging', 'production']).default('development');

/**
 * Optional string that treats an empty/whitespace value as absent.
 *
 * Same policy as OpenSEO's runtime env accessor: a variable that is set but
 * empty must behave like an unset one, otherwise `R2_CDN_BASE_URL=` silently
 * becomes the base URL instead of falling through to `CDN_URL`.
 */
const optionalEnvString = z.preprocess(
    (value) => {
        if (typeof value !== 'string') return value;
        const trimmed = value.trim();
        return trimmed === '' ? undefined : trimmed;
    },
    z.string().optional()
);
const appModeSchema = z.preprocess((value) => {
    if (typeof value !== 'string') return value;

    const normalized = value.trim().toLowerCase();
    if (!normalized) return 'all';
    if (normalized === 'user' || normalized === 'admin' || normalized === 'all') return normalized;
    if (['both', 'full', 'combined'].includes(normalized)) return 'all';

    const collapsed = normalized.replace(/[\s,_-]+/g, '');
    if (collapsed === 'useradmin' || collapsed === 'adminuser') return 'all';

    const tokens = normalized
        .split(/[\s,|+/]+/)
        .map((token) => token.trim())
        .filter(Boolean);

    if (tokens.includes('user') && tokens.includes('admin')) return 'all';

    return normalized;
}, z.enum(['user', 'admin', 'all']).default('all'));

const envSchema = z.object({
    NODE_ENV: nodeEnvSchema,
    PORT: z.string().optional(),
    DATABASE_URL: z.string().optional(),
    DIRECT_DATABASE_URL: z.string().optional(),
    REDIS_URL: z.string().optional(),
    // Raw values only. Precedence lives in the accessors below
    // (`getAccessTokenSecret` and friends), which is the one place that decides
    // which alias wins — a preprocess here would be a second answer.
    JWT_SECRET: optionalEnvString,
    JWT_ACCESS_SECRET: optionalEnvString,
    JWT_REFRESH_SECRET: optionalEnvString,
    JWT_ADMIN_SECRET: optionalEnvString,
    INGESTION_SECRET: z.string().optional(),
    INGESTION_URL: z.string().optional(),
    FRONTEND_URL: z.string().optional(),
    FRONTEND_URLS: z.string().optional(),
    PUBLIC_SITE_URL: optionalEnvString,
    PUBLIC_WEB_URL: optionalEnvString,
    CDN_URL: optionalEnvString,
    R2_ENDPOINT: optionalEnvString,
    R2_ACCESS_KEY_ID: optionalEnvString,
    R2_SECRET_ACCESS_KEY: optionalEnvString,
    R2_BUCKET_NAME: optionalEnvString,
    R2_CDN_BASE_URL: optionalEnvString,
    SENTRY_DSN: z.string().optional(),
    APP_MODE: appModeSchema,
    RESEND_API_KEY: z.string().optional(),
    EMAIL_FROM: z.string().optional(),
    ENABLE_EMAIL_SENDING: z.preprocess((val) => parseBooleanEnv(val, true), z.boolean().default(true)),
    ENABLE_PUSH_NOTIFICATIONS: z.preprocess((val) => parseBooleanEnv(val, true), z.boolean().default(true)),
    ENABLE_TELEGRAM_BROADCAST: z.preprocess((val) => parseBooleanEnv(val, true), z.boolean().default(true)),
    ENABLE_SOCIAL_POSTING: z.preprocess((val) => parseBooleanEnv(val, true), z.boolean().default(true)),
    ENABLE_CRON_TASKS: z.preprocess((val) => parseBooleanEnv(val, true), z.boolean().default(true)),
    ENABLE_INGESTION: z.preprocess((val) => parseBooleanEnv(val, true), z.boolean().default(true)),
    REDIS_ENABLED: z.preprocess(
        (val) => parseBooleanEnv(val, true),
        z.boolean().default(true)
    ),
    ENABLE_WORKER_QUEUE_HEALTH: z.preprocess((val) => parseBooleanEnv(val, true), z.boolean().default(true)),
    ENABLE_WORKER_DEEP_HEALTH: z.preprocess((val) => parseBooleanEnv(val, false), z.boolean().default(false)),
    // ── Names read by the API, validated through the same proxy ──────────
    ACCESS_TOKEN_EXPIRY: optionalEnvString,
    ADMIN_ACCESS_COOKIE_DAYS: optionalEnvString,
    ADMIN_ACCESS_TOKEN_EXPIRY: optionalEnvString,
    ADMIN_BOOTSTRAP_SECRET: optionalEnvString,
    ADMIN_EMAIL: optionalEnvString,
    ADMIN_FRONTEND_URL: optionalEnvString,
    ALERTS_MAX_EVENTS: optionalEnvString,
    ALERTS_MAX_OPPORTUNITIES: optionalEnvString,
    ALERTS_MAX_USERS: optionalEnvString,
    ALLOWED_ORIGINS: optionalEnvString,
    API_URL: optionalEnvString,
    APP_FRONTEND_URL: optionalEnvString,
    AUTH_COOKIE_DOMAIN: optionalEnvString,
    CRON_SECRET: optionalEnvString,
    DEBUG: optionalEnvString,
    ENABLE_HEALTH_CHECK: optionalEnvString,
    FEED_SOURCE: optionalEnvString,
    FIREBASE_CLIENT_EMAIL: optionalEnvString,
    FIREBASE_PRIVATE_KEY: optionalEnvString,
    FIREBASE_PROJECT_ID: optionalEnvString,
    GCLOUD_PROJECT: optionalEnvString,
    GOOGLE_CLIENT_ID: optionalEnvString,
    GUEST_FEED_LIMIT: optionalEnvString,
    HOSTNAME: optionalEnvString,
    INGESTION_WORKER_TOKEN: optionalEnvString,
    INTERNAL_API_SECRET: optionalEnvString,
    INTRO_REQUEST_RATE_LIMIT_MAX: optionalEnvString,
    INTRO_REQUEST_WEBHOOK_URL: optionalEnvString,
    IS_API: optionalEnvString,
    LIVE_DB_TESTS: optionalEnvString,
    LIVE_SMOKE: optionalEnvString,
    MAX_NEW_JOB_ALERTS_PER_USER_PER_DAY: optionalEnvString,
    MCP_PUBLIC_URL: optionalEnvString,
    METRICS_SCRAPE_TOKEN: optionalEnvString,
    OAUTH_CONSENT_SECRET: optionalEnvString,
    PROMOTE_MAX_AGE_DAYS: optionalEnvString,
    PUBLIC_DETAIL_CACHE_TTL_SECONDS: optionalEnvString,
    PUBLIC_FEED_CACHE_TTL_SECONDS: optionalEnvString,
    PUBLIC_FEED_MAX_LIMIT: optionalEnvString,
    PUBLIC_FEED_MAX_PAGE: optionalEnvString,
    PUBLIC_FRONTEND_URL: optionalEnvString,
    READINESS_PROBE_TIMEOUT_MS: optionalEnvString,
    RENDER_EXTERNAL_URL: optionalEnvString,
    RENDER_SERVICE_NAME: optionalEnvString,
    REVALIDATE_SECRET_TOKEN: optionalEnvString,
    RP_ID: optionalEnvString,
    SHUTDOWN_TIMEOUT_MS: optionalEnvString,
    SOCIAL_AUTO_POST_ENABLED: optionalEnvString,
    TELEGRAM_ADMIN_CHAT_ID: optionalEnvString,
    TELEGRAM_ALLOW_DEV: optionalEnvString,
    TELEGRAM_BOT_TOKEN: optionalEnvString,
    TELEGRAM_ERROR_COOLDOWN_MINUTES: optionalEnvString,
    TELEGRAM_PUBLIC_CHANNEL: optionalEnvString,
    USERNAME_COOLDOWN_DAYS: optionalEnvString,
    VERIFICATION_BATCH_SIZE: optionalEnvString,
    VERIFICATION_LOOKBACK_HOURS: optionalEnvString,

    // ── Names read by the web server ─────────────────────────────────────
    ATS_CDN_BASE: optionalEnvString,
    NEXT_PHASE: optionalEnvString,
    NEXT_RUNTIME: optionalEnvString,

    // ── Names read by packages, worker and ingestion ─────────────────────
    ADMIN_COOKIE_DOMAIN: optionalEnvString,
    ADMIN_WEB_HOST: optionalEnvString,
    ADMIN_WEB_URL: optionalEnvString,
    APP_WEB_URL: optionalEnvString,
    ATS_PARTITION_COUNT: optionalEnvString,
    ATS_PARTITION_ENABLED: optionalEnvString,
    ATS_PARTITION_INDEX: optionalEnvString,
    ATS_PROVIDER: optionalEnvString,
    ATS_PROVIDER_TIMEOUT_MS: optionalEnvString,
    ATS_REQUEST_TIMEOUT_SECONDS: optionalEnvString,
    BOARD_JOBS_JSON: optionalEnvString,
    BOARD_PUBLISH_DELAY_MS: optionalEnvString,
    BOARD_PUBLISH_MAX_PER_RUN: optionalEnvString,
    BUFFER_API_KEY: optionalEnvString,
    BUFFER_LINKEDIN_CHANNEL_ID: optionalEnvString,
    BUFFER_X_CHANNEL_ID: optionalEnvString,
    CDN_PUBLISH_ENABLED: optionalEnvString,
    CDN_SIGNATURE_SECRET: optionalEnvString,
    CI: optionalEnvString,
    CLOSING_SOON_WINDOW_HOURS: optionalEnvString,
    COOKIE_DOMAIN: optionalEnvString,
    DISCOVERY_STATE_STORAGE: optionalEnvString,
    DORKER_ENABLED: optionalEnvString,
    DORKER_PAGES_PER_QUERY: optionalEnvString,
    DORK_ENGINE: optionalEnvString,
    ENABLE_LINK_VERIFICATION: optionalEnvString,
    FACEBOOK_PAGE_ACCESS_TOKEN: optionalEnvString,
    FACEBOOK_PAGE_ID: optionalEnvString,
    FEED_REFRESH_DEBOUNCE_MS: optionalEnvString,
    GITHUB_STEP_SUMMARY: optionalEnvString,
    GITHUB_TOKEN: optionalEnvString,
    HOURS_OLD: optionalEnvString,
    INGESTION_DATABASE_URL: optionalEnvString,
    INTERNAL_API_URL: optionalEnvString,
    JOBS_REPO: optionalEnvString,
    JOBS_REPO_TOKEN: optionalEnvString,
    LOG_DATABASE_QUERIES: optionalEnvString,
    LOG_ELIGIBILITY_CHECKS: optionalEnvString,
    MAINTENANCE_MODE: optionalEnvString,
    NEXT_PUBLIC_ADMIN_WEB_HOST: optionalEnvString,
    NEXT_PUBLIC_APP_WEB_URL: optionalEnvString,
    NEXT_PUBLIC_CDN_URL: optionalEnvString,
    PGPOOL_CONNECTION_TIMEOUT_MS: optionalEnvString,
    PGPOOL_IDLE_TIMEOUT_MS: optionalEnvString,
    PGPOOL_MAX: optionalEnvString,
    PGPOOL_MIN: optionalEnvString,
    PG_SSL_REJECT_UNAUTHORIZED: optionalEnvString,
    PG_STATEMENT_TIMEOUT_MS: optionalEnvString,
    PROXY_LIST: optionalEnvString,
    PUBLIC_API_URL: optionalEnvString,
    SCRAPER_CONCURRENCY: optionalEnvString,
    SOCIAL_DRY_RUN: optionalEnvString,
    SOCIAL_FRONTEND_URL: optionalEnvString,
    STAGING_DATABASE_URL: optionalEnvString,
    SUPPORT_EMAIL: optionalEnvString,
    TELEGRAM_CHAT_ID: optionalEnvString,
    WEB_PUSH_SUBJECT: optionalEnvString,
    WEB_PUSH_VAPID_PRIVATE_KEY: optionalEnvString,
    WEB_PUSH_VAPID_PUBLIC_KEY: optionalEnvString,
    WORKER_SECRET: optionalEnvString,
    WORKER_URL: optionalEnvString,

    // ── Names read by scripts ────────────────────────────────────────────
    API_BASE_URL: optionalEnvString,
    CHANNEL_CONCURRENCY: optionalEnvString,
    DISCOVERY_MODE: optionalEnvString,
    EXTERNAL_JOBS_JSON: optionalEnvString,
    GOOGLE_SHEET_SCRIPT_URL: optionalEnvString,
    GOOGLE_SHEET_SECRET: optionalEnvString,
    SKIP_AGGREGATORS: optionalEnvString,
    SKIP_CHANNELS: optionalEnvString,

    // ── Remaining names read by services and scripts ─────────────────────
    ADMIN_STORAGE_STATE: optionalEnvString,
    APP_ENV: optionalEnvString,
    BASIC_AUTH_PASSWORD: optionalEnvString,
    BASIC_AUTH_USER: optionalEnvString,
    BOOK_LANG: optionalEnvString,
    EXPO_PUBLIC_API_URL: optionalEnvString,
    EXPO_PUBLIC_APP_ENV: optionalEnvString,
    EXPO_PUBLIC_CDN_URL: optionalEnvString,
    EXPO_PUBLIC_FIREBASE_RTDB_URL: optionalEnvString,
    EXPO_PUBLIC_LINKING_PREFIXES: optionalEnvString,
    EXPO_PUBLIC_SITE_URL: optionalEnvString,
    EXPO_PUBLIC_USE_LOCAL_CDN: optionalEnvString,
    GRPC_DEFAULT_SSL_ROOTS_FILE_PATH: optionalEnvString,
    GRPC_EXPERIMENTAL_ENABLE_OUTLIER_DETECTION: optionalEnvString,
    GRPC_NODE_TRACE: optionalEnvString,
    GRPC_NODE_VERBOSITY: optionalEnvString,
    GRPC_SSL_CIPHER_SUITES: optionalEnvString,
    GRPC_TRACE: optionalEnvString,
    GRPC_VERBOSITY: optionalEnvString,
    HOST: optionalEnvString,
    INGESTION_SERVICE_URL: optionalEnvString,
    JOIN_WEB_HOST: optionalEnvString,
    NEXT_PUBLIC_ADMIN_API_URL: optionalEnvString,
    NEXT_PUBLIC_ADMIN_EMAIL: optionalEnvString,
    NEXT_PUBLIC_ADMIN_SESSION_REVALIDATE_MS: optionalEnvString,
    NEXT_PUBLIC_ADMIN_VISIBILITY_REFRESH_COOLDOWN_MS: optionalEnvString,
    NEXT_PUBLIC_ALERTS_CACHE_TTL_MS: optionalEnvString,
    NEXT_PUBLIC_ALERTS_FOCUS_COOLDOWN_MS: optionalEnvString,
    NEXT_PUBLIC_API_URL: optionalEnvString,
    NEXT_PUBLIC_APP_ENV: optionalEnvString,
    NEXT_PUBLIC_AUTH_VISIBILITY_REFRESH_COOLDOWN_MS: optionalEnvString,
    NEXT_PUBLIC_CF_BEACON_TOKEN: optionalEnvString,
    NEXT_PUBLIC_ENABLE_SPEED_INSIGHTS: optionalEnvString,
    NEXT_PUBLIC_ENABLE_VERCEL_ANALYTICS: optionalEnvString,
    NEXT_PUBLIC_FEED_CACHE_TTL_MS: optionalEnvString,
    NEXT_PUBLIC_FIREBASE_API_KEY: optionalEnvString,
    NEXT_PUBLIC_FIREBASE_APP_ID: optionalEnvString,
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: optionalEnvString,
    NEXT_PUBLIC_FIREBASE_DATABASE_URL: optionalEnvString,
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: optionalEnvString,
    NEXT_PUBLIC_GA_ID: optionalEnvString,
    NEXT_PUBLIC_INGESTION_URL: optionalEnvString,
    NEXT_PUBLIC_JOIN_WEB_HOST: optionalEnvString,
    NEXT_PUBLIC_MAINTENANCE_MODE: optionalEnvString,
    NEXT_PUBLIC_SENTRY_DSN: optionalEnvString,
    NEXT_PUBLIC_SESSION_HINT_COOKIE_MAX_AGE_SECONDS: optionalEnvString,
    NEXT_PUBLIC_SESSION_REVALIDATE_MS: optionalEnvString,
    NEXT_PUBLIC_SHARE_BASE_URL: optionalEnvString,
    NEXT_PUBLIC_SITE_URL: optionalEnvString,
    NEXT_PUBLIC_USER_API_URL: optionalEnvString,
    NEXT_PUBLIC_USE_SEPARATE_ADMIN_API: optionalEnvString,
    NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY: optionalEnvString,
    NODE_COMPILE_CACHE: optionalEnvString,
    NODE_UNIQUE_ID: optionalEnvString,
    PATH: optionalEnvString,
    PUBLIC_WEB_HOST: optionalEnvString,
    SHADOW_DATABASE_URL: optionalEnvString,
    SMOKE_BASE_URL: optionalEnvString,
    SMOKE_PORT: optionalEnvString,
    USER_LOGIN_HOST: optionalEnvString,
    VERCEL_PROJECT_PRODUCTION_URL: optionalEnvString,
    VERCEL_URL: optionalEnvString,

    // ── Names reached through the accessor in service code ───────────────
    ASHBY_API_KEY: optionalEnvString,
    BAMBOOHR_API_KEY: optionalEnvString,
    BATCH_DELAY: optionalEnvString,
    BATCH_SIZE: optionalEnvString,
    BULLHORN_CORP_TOKEN: optionalEnvString,
    CHUNK: optionalEnvString,
    DISABLE_TLS_VERIFY: optionalEnvString,
    DISCOVERY_TIMEOUT_MINUTES: optionalEnvString,
    ENABLE_API_UPLOAD: optionalEnvString,
    FF_DEMO_WALKINS: optionalEnvString,
    FRESHERFLOW_API_URL: optionalEnvString,
    FRESHTEAM_API_KEY: optionalEnvString,
    GREENHOUSE_API_KEY: optionalEnvString,
    JOBVITE_API_KEY: optionalEnvString,
    JOBVITE_API_SECRET: optionalEnvString,
    LEVER_API_KEY: optionalEnvString,
    LIMIT: optionalEnvString,
    OPENAI_APPS_CHALLENGE_TOKEN: optionalEnvString,
    PERSONIO_CLIENT_ID: optionalEnvString,
    PERSONIO_CLIENT_SECRET: optionalEnvString,
    PLAYWRIGHT_HEADLESS: optionalEnvString,
    PROCESSOR_JOB_DELAY_MS: optionalEnvString,
    PROCESSOR_STATE_FLUSH_EVERY: optionalEnvString,
    PROXY_URLS: optionalEnvString,
    PUBLIC_FEED_BASE_URL: optionalEnvString,
    RECRUITEE_API_TOKEN: optionalEnvString,
    SMARTRECRUITERS_API_KEY: optionalEnvString,
    SOURCE_INTEL_OUT: optionalEnvString,
    SOURCE_INTEL_UPLOAD: optionalEnvString,
    WORKABLE_API_TOKEN: optionalEnvString,
    WORKABLE_SUBDOMAIN: optionalEnvString,

});

export type Env = z.infer<typeof envSchema>;

let _env: Env | null = null;

export function validateEnv(customEnv?: Record<string, unknown>): Env {
    const result = envSchema.safeParse(customEnv || process.env);
    if (!result.success) {
        console.error('Invalid environment variables:', result.error.format());
        throw new Error('Invalid environment variables');
    }
    _env = result.data;
    return _env;
}

/**
 * A real deployment parses the environment once: it cannot change underneath a
 * running process, and re-parsing on every read would tax every request.
 *
 * Everywhere else (tests, local dev) each read reflects the current
 * `process.env`, because code does change it at runtime there — a test that
 * deletes `INTERNAL_API_SECRET` to assert a 503 must not keep seeing the value
 * an earlier test set.
 */
const CACHE_ENV = process.env.NODE_ENV === 'production';

export const env = new Proxy({} as Env, {
    get(_target, prop: string) {
        if (!CACHE_ENV) {
            return validateEnv()[prop as keyof Env];
        }
        if (!_env) {
            _env = validateEnv();
        }
        return _env[prop as keyof Env];
    }
});

/**
 * Canonical public base URL for objects served from R2/CDN, without a trailing
 * slash. One accessor so a card URL and the upload key cannot disagree.
 */
export function getR2CdnBaseUrl(): string {
    // `NEXT_PUBLIC_CDN_URL` is the same fact under a name the web client can see.
    // Including it keeps server-side consumers (queue, parser, pipeline) on one
    // chain instead of each repeating the three-way fallback.
    return (env.R2_CDN_BASE_URL || env.CDN_URL || env.NEXT_PUBLIC_CDN_URL || '').replace(/\/+$/, '');
}

// ── JWT secrets ──────────────────────────────────────────────────────────────
// One resolver for every token secret. Signing, verification, the OAuth consent
// HMAC and the ingestion bearer all consult these, so there is exactly one
// precedence chain and one production guard per secret. Reading `JWT_*` inline
// somewhere else re-introduces the drift this replaced: `auth.ts` used to
// require `JWT_REFRESH_SECRET` while the schema fell back to `JWT_SECRET`, so a
// deployment that set one secret signed refresh tokens with a different key
// than it verified with.

export const DEV_ACCESS_SECRET = 'your-super-secret-access-key-change-this-in-production-min-32-chars';
export const DEV_REFRESH_SECRET = 'your-super-secret-refresh-key-change-this-in-production-min-32-chars';
export const DEV_ADMIN_SECRET = 'your-super-secret-admin-key-change-this-in-production-min-32-chars';

function cleanSecret(value: string | undefined): string {
    return (value || '').trim();
}

/**
 * First non-empty candidate. Empty must behave like unset: `JWT_ADMIN_SECRET=`
 * in a dashboard is a common way to mean "not configured", and treating it as
 * a secret would accept signatures made with the empty key.
 */
function firstSecret(candidates: Array<string | undefined>): { name: string; value: string } {
    const names = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'JWT_ADMIN_SECRET', 'JWT_SECRET'];
    for (let i = 0; i < candidates.length; i += 1) {
        const value = cleanSecret(candidates[i]);
        if (value) return { name: names[i] ?? 'JWT secret', value };
    }
    return { name: names[0] ?? 'JWT secret', value: '' };
}

/**
 * Resolve a signing secret, refusing to run production on a known placeholder.
 *
 * The guard is what makes a missing variable loud: without it a deployment that
 * forgot `JWT_ACCESS_SECRET` silently signs every session with a key published
 * in this repository, so anyone can mint an admin token.
 */
function requireSecret(name: string, candidates: Array<string | undefined>, devFallback: string): string {
    const { value } = firstSecret(candidates);
    const isProduction = env.NODE_ENV === 'production';

    if (!value) {
        if (isProduction) {
            throw new Error(
                `[auth] ${name} is required in production. Refusing to start with a ` +
                    'well-known development secret.'
            );
        }
        return devFallback;
    }

    if (isProduction && value === devFallback) {
        throw new Error(
            `[auth] ${name} is still set to the development placeholder. ` +
                'Generate a real secret before deploying.'
        );
    }

    if (isProduction && value.length < 32) {
        throw new Error(`[auth] ${name} must be at least 32 characters.`);
    }

    return value;
}

/** Secret used to sign and verify user access tokens. */
export function getAccessTokenSecret(): string {
    return requireSecret('JWT_ACCESS_SECRET', [env.JWT_ACCESS_SECRET, env.JWT_SECRET], DEV_ACCESS_SECRET);
}

/** Secret used to sign and verify refresh tokens. */
export function getRefreshTokenSecret(): string {
    return requireSecret('JWT_REFRESH_SECRET', [env.JWT_REFRESH_SECRET, env.JWT_SECRET], DEV_REFRESH_SECRET);
}

/** Secret used to sign and verify admin tokens. */
export function getAdminTokenSecret(): string {
    return requireSecret(
        'JWT_ADMIN_SECRET',
        [env.JWT_ADMIN_SECRET, env.JWT_ACCESS_SECRET, env.JWT_SECRET],
        DEV_ADMIN_SECRET
    );
}

/**
 * The access secret if one is configured, without the production guard.
 *
 * For callers that treat the secret as optional — a service-to-service bearer
 * that already has its own primary variable, or a presence check that must not
 * throw while rendering a page. Anything that actually signs or verifies a
 * token uses `getAccessTokenSecret()`.
 */
export function getAccessTokenSecretIfConfigured(): string | null {
    return cleanSecret(env.JWT_ACCESS_SECRET) || cleanSecret(env.JWT_SECRET) || null;
}

/** Whether any secret `getAdminTokenSecret()` would accept is configured. */
export function hasAdminTokenSecret(): boolean {
    return Boolean(
        cleanSecret(env.JWT_ADMIN_SECRET) ||
            cleanSecret(env.JWT_ACCESS_SECRET) ||
            cleanSecret(env.JWT_SECRET)
    );
}
