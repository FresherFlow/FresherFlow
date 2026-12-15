import { Queue, ConnectionOptions, JobsOptions, Job, UnrecoverableError } from 'bullmq';
import type { RedisOptions } from 'ioredis';
import { prisma, redis } from '@fresherflow/database';
import { env, getR2CdnBaseUrl } from '@fresherflow/utils';
import { logger } from '@fresherflow/utils';
import { buildLinkedInCard } from '@fresherflow/utils';
import { processEmailJob } from './processors/email.processor';
import { processCronJob } from './processors/cron.processor';
import { processPushJob } from './processors/push.processor';
import { processTelegramJob } from './processors/telegram.processor';
import { processSocialJob, postToX, postToLinkedIn } from './processors/social.processor';
import { processIngestionJob } from './processors/ingestion.processor';
import { processCacheRevalidateJob } from './processors/revalidate.processor';
import { processOgRenderJob } from './processors/og.processor';
import { logJobFailure } from './observability';

// Reduced queue surfaces to save Redis connections (Redis Connection Fix Plan #5)
export const QUEUE_NAMES = {
    notifications: 'notifications', // combines email, push
    broadcast: 'broadcast',       // combines telegram, social
    internal: 'internal',         // combines cron, ingestion
    scraper: 'scraper',
    media: 'media',               // CPU-bound image work (OG cards)
    feed: 'feed',                 // static JSON feed + shard rebuilds
} as const;

export type QueueName = typeof QUEUE_NAMES[keyof typeof QUEUE_NAMES];

export const WORKER_QUEUE_NAMES: QueueName[] = [
    QUEUE_NAMES.notifications,
    QUEUE_NAMES.broadcast,
    QUEUE_NAMES.internal,
    QUEUE_NAMES.media,
    QUEUE_NAMES.feed,
];

const connection: RedisOptions = {
    host: redis.options.host,
    port: redis.options.port,
    password: redis.options.password,
    username: redis.options.username,
    tls: redis.options.tls as RedisOptions['tls'],
};

export function getQueueConnection(): ConnectionOptions {
    return { ...connection } as ConnectionOptions;
}

type MinimalQueue = {
    add: (name: string, data: unknown, opts?: unknown) => Promise<{ id: string }>;
    close: () => Promise<void>;
};

/**
 * PHASE 19b — retry policy.
 *
 * WHY: previously every queue set `removeOnComplete`/`removeOnFail` but no
 * `attempts` and no `backoff`, so BullMQ's default of a single attempt meant one
 * transient SMTP rejection or one socket timeout killed the job permanently and
 * silently. Five attempts with exponential backoff (5s -> 10s -> 20s -> 40s,
 * plus BullMQ's automatic jitter) rides out a provider blip or a rolling
 * restart while still giving up in well under the `removeOnFail: 1000`
 * retention window's worth of wall clock (~75s worst case), so alerting still
 * sees the job fail in a reasonable timeframe.
 *
 * WHY these values: 5 attempts is enough to cover a 1-2 minute provider
 * incident without meaningfully increasing load on a genuinely broken job. The
 * 5s base keeps the first retry inside the 15s HTTP timeouts used by the
 * processors, so a retry never overlaps the previous socket teardown.
 * `removeOnComplete: true` and `removeOnFail: 1000` are preserved unchanged so
 * the existing Redis memory budget and failure-retention behaviour do not
 * change.
 */
export const QUEUE_DEFAULT_JOB_OPTIONS = {
    removeOnComplete: true,
    removeOnFail: 1000,
    attempts: 5,
    backoff: { type: 'exponential' as const, delay: 5000 },
};

function createNoopQueue(queueName: string): MinimalQueue {
    return {
        async add() {
            return { id: `test-${queueName}` };
        },
        async close() {
            return;
        },
    };
}

const queueCache: Partial<Record<QueueName, Queue | MinimalQueue>> = {};

export function getQueue(queueName: QueueName): Queue {
    if (queueCache[queueName]) {
        return queueCache[queueName] as Queue;
    }

    const instance = (env.NODE_ENV === 'test' || env.REDIS_ENABLED === false)
        ? createNoopQueue(queueName)
        : new Queue(queueName, {
            connection,
            defaultJobOptions: QUEUE_DEFAULT_JOB_OPTIONS,
        });

    queueCache[queueName] = instance;
    return instance as Queue;
}

/**
 * The only way a producer enqueues work.
 *
 * There used to be eight `*Queue` proxy objects here (emailQueue, pushQueue,
 * telegramQueue, socialQueue, cronQueue, ingestionQueue, cacheRevalidateQueue,
 * scraperQueue). Each re-routed a legacy queue name onto a consolidated one,
 * so reading a producer told you nothing about which queue a job actually landed
 * on. One helper, one job name, same six queues.
 *
 * The job name must match a branch in WORKER_DEFINITIONS below; an unknown name
 * throws "Unknown job name" on the worker after the job is already in Redis.
 */
export async function enqueue(
    queueName: QueueName,
    jobName: string,
    data: unknown,
    opts?: JobsOptions,
) {
    return getQueue(queueName).add(jobName, data, opts);
}

/**
 * Coalescing contract for feed rebuilds (Slice A).
 *
 * A rebuild is a full O(N) snapshot + one R2 PUT per shard, so a burst of
 * publishes must collapse into ONE rebuild, not one per listing. BullMQ
 * 5.x deduplication (see DeduplicationOptions in the installed bullmq
 * types) gives exactly that, per target:
 *
 *   - `delay` (default 5s, FEED_REFRESH_DEBOUNCE_MS — the same window the
 *     old in-process debounce in @fresherflow/feed used): enqueues landing
 *     while the job is delayed/waiting are deduplicated away, so the single
 *     rebuild starts AFTER the burst and its DB read sees every commit.
 *   - `keepLastIfActive`: an enqueue landing while the rebuild is running
 *     stores only its (latest) data and creates exactly one follow-up job
 *     when the active one finishes — at most 2 jobs per dedup id exist at
 *     any time, and a publish committed mid-rebuild is never lost. The dedup
 *     key is cleaned up on completion/failure, so the next publish after a
 *     finished rebuild always enqueues a fresh job. (`ttl` is ignored in
 *     this mode, per the installed type docs.)
 *
 * Per-target ids: 'bootstrap' (every publish path) and 'resources' (admin
 * resources route) coalesce independently — a resources refresh can never
 * be swallowed by a pending bootstrap rebuild or vice versa.
 *
 * The worker-side Redis lock in apps/worker/src/feed.handler.ts stays as a
 * second guard for the cross-target/multi-process case; it is no longer
 * the coalescing mechanism.
 */
export const FEED_REFRESH_DEDUPLICATION_PREFIX = 'feed-refresh:';

export function feedRefreshDeduplicationId(target: string): string {
    return `${FEED_REFRESH_DEDUPLICATION_PREFIX}${target || 'bootstrap'}`;
}

export function parseFeedRefreshDebounceMs(raw: string | undefined): number {
    const parsed = parseInt(raw || '', 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 5000;
}

export function buildFeedRefreshJobOptions(target: string, debounceMs: number): JobsOptions {
    return {
        delay: debounceMs,
        deduplication: {
            id: feedRefreshDeduplicationId(target),
            keepLastIfActive: true,
        },
    };
}

/**
 * Queue a static feed rebuild. The API must never run one in the request
 * process: it reads the whole live set and uploads the bootstrap feed, shards,
 * sitemaps and hub lists, which under a bulk publish stalls or OOMs the web
 * service. The worker owns that work. Bursts coalesce via the dedup/delay
 * contract above; this still never throws into the publish path (callers in
 * apps/api catch and log, as before).
 */
export async function enqueueFeedRefresh(reason: string, target: string = 'bootstrap') {
    await enqueue(
        QUEUE_NAMES.feed,
        'refresh',
        { reason, target },
        buildFeedRefreshJobOptions(target, parseFeedRefreshDebounceMs(env.FEED_REFRESH_DEBOUNCE_MS)),
    );
}

/**
 * Queue the per-listing JSON artifacts: the job shard, and (on publish) the
 * metadata append. Both are R2 writes the API process must not do inline, and
 * the worker reads the row itself so the artifacts always describe the committed
 * listing rather than a payload captured before a concurrent edit.
 */
export async function enqueueListingJson(id: string, appendMetadata = false) {
    await enqueue(QUEUE_NAMES.feed, 'listing', { id, appendMetadata });
}

// Export Processors
export * from './observability';
export * from './processors/email.processor';
export * from './processors/cron.processor';
export * from './processors/push.processor';
export * from './processors/telegram.processor';
export * from './processors/ingestion.processor';
export * from './processors/social.processor';
export * from './processors/revalidate.processor';
export * from './processors/og.processor';
export * from './processors/scraper.processor';

/**
 * CONSOLIDATED WORKER DISPATCHERS
 * One worker per connection surface.
 */
export const WORKER_DEFINITIONS_BASE = [
    {
        name: QUEUE_NAMES.notifications,
        handler: async (job: Job) => {
            if (job.name === 'send-email') return processEmailJob(job);
            if (job.name === 'send-push') {
                if (!env.ENABLE_PUSH_NOTIFICATIONS) {
                    logger.info('[notifications] Push notifications disabled. Skipping...');
                    return;
                }
                return processPushJob(job);
            }
            throw new Error(`[notifications] Unknown job name: ${job.name}`);
        },
    },
    {
        name: QUEUE_NAMES.broadcast,
        handler: async (job: Job) => {
            if (job.name === 'send-telegram') {
                if (!env.ENABLE_TELEGRAM_BROADCAST) {
                    logger.info('[broadcast] Telegram broadcast disabled. Skipping...');
                    return;
                }
                return processTelegramJob(job);
            }
            if (job.name === 'process-social-post') {
                if (!env.ENABLE_SOCIAL_POSTING) {
                    logger.info('[broadcast] Social posting disabled. Skipping...');
                    return;
                }
                return processSocialJob(job);
            }
            if (job.name === 'scheduled-social') {
                const { platform, text } = job.data as ScheduledSocialJobData;
                logger.info('[broadcast] Firing scheduled social post', { platform });
                return processScheduledSocialJob(platform, text);
            }
            throw new Error(`[broadcast] Unknown job name: ${job.name}`);
        },
    },
    {
        name: QUEUE_NAMES.media,
        handler: async (job: Job) => {
            if (job.name === 'og-render') return processOgRenderJob(job);
            throw new Error(`[media] Unknown job name: ${job.name}`);
        },
    },
    {
        name: QUEUE_NAMES.internal,
        handler: async (job: Job) => {
            if (job.name === 'cron-task') {
                if (!env.ENABLE_CRON_TASKS) {
                    logger.info('[internal] Cron tasks disabled. Skipping...');
                    return;
                }
                return processCronJob(job);
            }
            if (job.name === 'ingestion-payload' || job.name === 'process-user-share') {
                if (!env.ENABLE_INGESTION) {
                    logger.info('[internal] Ingestion disabled. Skipping...');
                    return;
                }
                return processIngestionJob(job);
            }
            if (job.name === 'cache-revalidate') {
                return processCacheRevalidateJob(job);
            }
            throw new Error(`[internal] Unknown job name: ${job.name}`);
        },
    },
] as const;

/**
 * PHASE 19b — failure visibility wrapper.
 *
 * WHY wrap here rather than in each processor: the processors are owned by other
 * agents and must not be edited. Wrapping at the single dispatch boundary
 * guarantees every job, including a new one added later, gets the same redacted
 * failure log without anyone remembering to add it.
 */
export const WORKER_DEFINITIONS = WORKER_DEFINITIONS_BASE.map((definition) => ({
    name: definition.name,
    handler: async (job: Job) => {
        try {
            return await definition.handler(job);
        } catch (error) {
            const descriptor = logJobFailure({ queue: definition.name, job, error });
            if (descriptor.category === 'permanent') {
                // A permanent failure will never succeed on retry, so fail fast
                // instead of burning four more attempts on a known-bad job.
                // The message is a fixed string: the original error text may
                // contain PII and must never be copied into a job record.
                throw new UnrecoverableError(`Permanent failure in queue ${definition.name}`);
            }
            throw error;
        }
    },
}));

// Export Producers
export * from './producers/email.producer';
export * from './producers/cron.producer';
export * from './producers/push.producer';
export * from './producers/telegram.producer';
export * from './producers/ingestion.producer';
export * from './producers/social.producer';
export * from './producers/revalidate.producer';

// Job Data Types
export interface EmailJobData {
    to: string;
    subject: string;
    html: string;
    text?: string;
}

export interface CronJobData {
    /**
     * `INGESTION` dispatches `POST /api/cron/ingestion`, which runs every
     * enabled ingestion source that is due. It was missing from this union
     * even though the API route existed, so the ingestion cron could never be
     * enqueued on the `internal` queue.
     */
    task: 'EXPIRY_CHECK' | 'LINK_VERIFICATION' | 'ALERTS_CYCLE' | 'INGESTION';
}

export interface CacheRevalidateJobData {
    paths: string[];
}

export interface OgRenderJobData {
    kind: 'job' | 'company';
    /** Opportunity id for `job`, company name for `company`. */
    id: string;
}

export interface FeedRefreshJobData {
    reason: string;
    target: string;
}

export interface ListingJsonJobData {
    id: string;
    appendMetadata?: boolean;
}

export interface PushJobData {
    endpoint: string;
    p256dh: string;
    auth: string;
    userId: string;
    title: string;
    body: string;
    url: string;
    kind: string;
    opportunityId: string;
    platform?: 'expo' | 'web';
}

export interface TelegramJobData {
    botToken: string;
    channelId: string;
    message: string;
    opportunityId: string;
    dedupeKey: string;
    publicChannel: string;
}

export interface SocialJobData {
    socialPostId: string;
}

export interface ScheduledSocialJobData {
    platform: 'telegram' | 'x' | 'linkedin';
    text: string;
}

async function fetchOgMetadata(url: string): Promise<{ title?: string; description?: string; image?: string }> {
    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        const response = await fetch(url, {
            headers: {
                'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
                'Accept': 'text/html,application/xhtml+xml'
            },
            signal: controller.signal,
        });
        clearTimeout(timeout);
        if (!response.ok) return {};
        const html = await response.text();

        const getMetaTag = (html: string, property: string) => {
            const patterns = [
                new RegExp(`<meta[^>]+(?:property|name)=["']${property.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]+content=["']([^"']+)["']`, 'i'),
                new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${property.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`, 'i'),
            ];
            for (const re of patterns) {
                const m = html.match(re);
                if (m) return m[1];
            }
            return null;
        };

        const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
        let title = getMetaTag(html, 'og:title') || getMetaTag(html, 'twitter:title') || (titleMatch ? titleMatch[1] : null);
        let description = getMetaTag(html, 'og:description') || getMetaTag(html, 'twitter:description') || getMetaTag(html, 'description');
        let image = getMetaTag(html, 'og:image') || getMetaTag(html, 'twitter:image') || getMetaTag(html, 'image');

        if (title) title = title.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
        if (description) description = description.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
        if (image && image.startsWith('/')) {
            try {
                const urlObj = new URL(url);
                image = `${urlObj.protocol}//${urlObj.host}${image}`;
            } catch {
                // Malformed page URL; leave the relative image path as-is.
            }
        }
        return { title: title || undefined, description: description || undefined, image: image || undefined };
    } catch {
        return {};
    }
}

// ─── Scheduled social post processor ─────────────────────────────────────────
async function processScheduledSocialJob(platform: string, text: string): Promise<void> {
    if (platform === 'telegram') {
        const botToken = env.TELEGRAM_BOT_TOKEN;
        const channel = env.TELEGRAM_PUBLIC_CHANNEL;
        if (!botToken || !channel) throw new Error('Telegram not configured');
        const axios = (await import('axios')).default;
        await axios.post(`https://api.telegram.org/bot${botToken}/sendMessage`, {
            chat_id: channel, text, parse_mode: 'HTML', disable_web_page_preview: false,
        }, { timeout: 15000 });
    } else if (platform === 'x') {
        await postToX(text);
    } else if (platform === 'linkedin') {
        const urlMatch = text.match(/(https?:\/\/[^\s]+|fresherflow\.in[^\s]+)/);
        let extractedUrl: string | undefined;
        if (urlMatch) {
            extractedUrl = urlMatch[0];
            if (!extractedUrl.startsWith('http')) {
                extractedUrl = `https://${extractedUrl}`;
            }
        }
        let card;
        if (extractedUrl) {
            try {
                const opp = await prisma.opportunity.findFirst({
                    where: {
                        OR: [
                            { applyLink: extractedUrl },
                            { sourceLink: extractedUrl },
                        ],
                    },
                    select: { id: true, title: true, company: true, locations: true },
                });
                if (opp) {
                    card = buildLinkedInCard(opp, getR2CdnBaseUrl());
                }
            } catch (e) {
                // Prisma puts the actionable reason (unknown argument, P2022
                // missing column, ...) after the "Invalid invocation" header
                // and blank lines, and the raw multi-line message is truncated
                // to that header in the log store. Log the error code/name plus
                // the meaningful lines compacted to one line instead, so the
                // next occurrence is diagnosable from the log line alone.
                const err = e as Error & { code?: string };
                const reason = err.message
                    .split('\n')
                    .map((line) => line.trim())
                    .filter((line) => line.length > 0 && !line.startsWith('Invalid `prisma.'))
                    .join(' ')
                    .slice(0, 300);
                logger.warn('[social] Failed to build LinkedIn card for scheduled post', {
                    err: reason || err.name,
                    errorName: err.name,
                    errorCode: typeof err.code === 'string' ? err.code : undefined,
                });
            }
            if (!card) {
                // No matching opportunity row, or the lookup above failed:
                // fall back to the page's own OG tags so the post still
                // carries a card instead of a bare link attachment.
                const meta = await fetchOgMetadata(extractedUrl);
                if (meta.title || meta.description || meta.image) {
                    card = {
                        title: meta.title?.slice(0, 200),
                        description: meta.description?.slice(0, 300),
                        thumbnailUrl: meta.image,
                    };
                }
            }
        }
        await postToLinkedIn(text, true, card);
    } else {
        throw new Error(`Unknown platform: ${platform}`);
    }
}
