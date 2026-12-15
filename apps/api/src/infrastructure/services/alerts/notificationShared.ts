/**
 * Helpers shared by the notification modules extracted from
 * notification.service.ts.
 *
 * Nothing here may import from notification.service.ts: that module is a
 * facade re-exporting sendNewJobAlerts, so an import back would be a cycle.
 *
 * The dispatch-date bucket (Asia/Kolkata) and the logDispatch behaviour
 * (no try/catch, so a logging failure propagates) are intentionally
 * different from alertDispatch.service.ts / alertsShared.ts and must not
 * be merged with them.
 */

import prisma, { Prisma } from '../../database/prisma';
import { AlertChannel, AlertDispatchReason, AlertDispatchStatus, AlertKind } from '@fresherflow/database';
import { env } from '@fresherflow/utils';

export interface NewJobNotificationResult {
    usersSent: number;
    emailsSent: number;
    appAlertsSent: number;
    pushSent: number;
}

export interface NewJobAlertPreference {
    enabled: boolean;
    emailEnabled: boolean;
    minRelevanceScore: number;
}

export const MAX_NEW_JOB_ALERTS_PER_USER_PER_DAY = Number(env.MAX_NEW_JOB_ALERTS_PER_USER_PER_DAY || 8);
const NEW_JOB_DISPATCH_DATE_FORMAT = 'en-CA';

let cachedNewJobKind: AlertKind | null = null;

export function getDispatchDateBucket(date = new Date()): string {
    return date.toLocaleDateString(NEW_JOB_DISPATCH_DATE_FORMAT, { timeZone: 'Asia/Kolkata' });
}

export async function logDispatch(params: {
    correlationId: string;
    userId?: string | null;
    opportunityId?: string | null;
    kind: AlertKind;
    channel?: AlertChannel | null;
    status: AlertDispatchStatus;
    reason?: AlertDispatchReason | null;
    dedupeKey?: string | null;
    errorMessage?: string | null;
    metadata?: Record<string, unknown> | null;
    attemptedAt?: Date;
    deliveredAt?: Date;
}) {
    await prisma.alertDispatchLog.create({
        data: {
            correlationId: params.correlationId,
            userId: params.userId ?? null,
            opportunityId: params.opportunityId ?? null,
            kind: params.kind,
            channel: params.channel ?? null,
            status: params.status,
            reason: params.reason ?? null,
            dedupeKey: params.dedupeKey ?? null,
            errorMessage: params.errorMessage ?? null,
            metadata: (params.metadata ?? undefined) as Prisma.InputJsonValue,
            attemptedAt: params.attemptedAt,
            deliveredAt: params.deliveredAt,
        },
    });
}

export async function resolveNewJobKind(): Promise<AlertKind> {
    if (cachedNewJobKind) return cachedNewJobKind;

    try {
        const labels = await prisma.$queryRaw<Array<{ enumlabel: string }>>`
            SELECT e.enumlabel
            FROM pg_enum e
            JOIN pg_type t ON t.oid = e.enumtypid
            WHERE t.typname = 'AlertKind'
        `;

        const supportedKinds = new Set(labels.map((row: { enumlabel: string; }) => row.enumlabel));
        cachedNewJobKind = supportedKinds.has('NEW_JOB') ? AlertKind.NEW_JOB : AlertKind.HIGHLIGHT;
    } catch {
        // Fix: return the NEW_JOB guess for this call WITHOUT caching it —
        // caching a transient DB failure poisoned kind resolution for the
        // whole process lifetime (a legacy DB without NEW_JOB would then
        // fail every dispatch until restart).
        return AlertKind.NEW_JOB;
    }

    return cachedNewJobKind;
}