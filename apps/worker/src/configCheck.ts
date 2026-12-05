import { logger, env } from '@fresherflow/utils';

/**
 * Worker configuration gate.
 *
 * The worker registers every queue, so a missing credential does not crash it:
 * the affected job logs one warning and returns, and the queue looks healthy
 * while email / push / feed rebuilds do nothing. That is the worst failure
 * shape — a deploy reports success and a customer never receives the alert.
 *
 * This module makes the configuration state explicit at boot:
 *   - a capability the worker cannot run without aborts the process in
 *     production, with every missing key named in one message;
 *   - an optional capability that is not configured is logged once as
 *     disabled, so the log states what this instance actually does.
 *
 * In development nothing aborts: a laptop can run a partial worker.
 */

type Requirement = {
    /** Shown in the log line and the health payload. */
    label: string;
    /** Every one of these must be non-empty. */
    required?: string[];
    /** At least one of these must be non-empty (alias chains). */
    anyOf?: string[];
    /** What stops working when this capability is unconfigured. */
    consequence: string;
    /** Without it the worker cannot do its primary job in production. */
    fatal: boolean;
    /** Set when the capability is controlled by an explicit flag. */
    enabled?: () => boolean;
};

const isProduction = (env.NODE_ENV || '').trim().toLowerCase() === 'production';

function isSet(key: string): boolean {
    const value = process.env[key];
    return typeof value === 'string' && value.trim() !== '';
}

function redisEnabled(): boolean {
    return env.REDIS_ENABLED !== false;
}

const REQUIREMENTS: Requirement[] = [
    {
        label: 'database',
        required: ['DATABASE_URL'],
        consequence: 'every queue handler reads or writes Prisma rows',
        fatal: true,
    },
    {
        label: 'queue transport',
        required: ['REDIS_URL'],
        consequence: 'BullMQ cannot connect, so no job is consumed at all',
        fatal: true,
        enabled: redisEnabled,
    },
    {
        label: 'public artifacts (OG cards, feed JSON, sitemaps)',
        required: ['R2_ENDPOINT', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET_NAME'],
        consequence: 'OG renders are skipped and every feed rebuild fails with R2_NOT_CONFIGURED',
        fatal: true,
    },
    {
        label: 'site origin',
        anyOf: ['PUBLIC_WEB_URL', 'PUBLIC_FRONTEND_URL', 'FRONTEND_URL'],
        consequence: 'sitemap generation refuses to run (it must never publish localhost locs)',
        fatal: true,
    },
    {
        label: 'web revalidation',
        required: ['REVALIDATE_SECRET_TOKEN'],
        consequence: 'R2 moves but the web app keeps serving the previous feed version',
        fatal: true,
    },
    {
        label: 'email notifications',
        required: ['RESEND_API_KEY', 'EMAIL_FROM'],
        consequence: 'send-email jobs log "skipping" and are dropped',
        fatal: false,
    },
    {
        label: 'web push',
        required: ['WEB_PUSH_VAPID_PUBLIC_KEY', 'WEB_PUSH_VAPID_PRIVATE_KEY'],
        consequence: 'send-push jobs log "skipping" and are dropped',
        fatal: false,
    },
    {
        label: 'cron dispatch',
        required: ['CRON_SECRET'],
        anyOf: ['INTERNAL_API_URL', 'API_URL'],
        consequence: 'cron jobs throw and retry until dead-lettered',
        fatal: false,
    },
];

export type WorkerConfigReport = {
    /** True when every fatal capability is configured. */
    ok: boolean;
    /** Keys missing for a fatal capability. */
    missingRequired: string[];
    /** Capabilities that will be logged as disabled but do not stop boot. */
    disabled: string[];
};

const lastReport: WorkerConfigReport = { ok: true, missingRequired: [], disabled: [] };

/**
 * Inspect the process environment once, at boot.
 *
 * Returns the report and, in production, throws when a fatal capability is
 * unconfigured. The throw is deliberate: Render shows the message and keeps
 * the previous deploy, which is better than a healthy-looking worker that
 * silently drops every email.
 */
export function checkWorkerConfiguration(): WorkerConfigReport {
    const missingRequired: string[] = [];
    const disabled: string[] = [];

    for (const requirement of REQUIREMENTS) {
        if (requirement.enabled && !requirement.enabled()) {
            disabled.push(`${requirement.label} (disabled by REDIS_ENABLED)`);
            continue;
        }

        const missingKeys = (requirement.required ?? []).filter((key) => !isSet(key));
        const anyOf = requirement.anyOf ?? [];
        const anyOfSatisfied = anyOf.length === 0 || anyOf.some(isSet);
        if (missingKeys.length === 0 && anyOfSatisfied) continue;

        const detail = [
            ...missingKeys,
            ...(anyOfSatisfied ? [] : [`one of ${anyOf.join(' | ')}`]),
        ];

        if (requirement.fatal) {
            missingRequired.push(...detail);
            logger.error(`[worker] ${requirement.label}: missing ${detail.join(', ')} — ${requirement.consequence}`);
        } else {
            disabled.push(requirement.label);
            logger.warn(`[worker] ${requirement.label} disabled: missing ${detail.join(', ')} — ${requirement.consequence}`);
        }
    }

    lastReport.ok = missingRequired.length === 0;
    lastReport.missingRequired = missingRequired;
    lastReport.disabled = disabled;

    if (!lastReport.ok) {
        const message =
            `[worker] Refusing to start: ${missingRequired.join(', ')} missing. ` +
            'Set these on the worker service (they are separate from the API service) and redeploy.';
        if (isProduction) throw new Error(message);
        logger.warn(message);
    }

    return lastReport;
}

/** The boot report, for the health payload. */
export function getWorkerConfigReport(): WorkerConfigReport {
    return lastReport;
}
