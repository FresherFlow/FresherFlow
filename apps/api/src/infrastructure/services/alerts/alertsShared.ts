/**
 * Helpers shared by the alert modules extracted from alerts.service.ts.
 *
 * Nothing here may import from alerts.service.ts (or alertsCycle.service.ts):
 * alerts.service.ts is a facade re-exporting the cycle, so an import back
 * would be a cycle.
 */

import crypto from 'crypto';
import prisma from '../../database/prisma';
import { AlertDispatchReason, AlertDispatchStatus, AlertKind } from '@fresherflow/database';
import { logger } from '@fresherflow/utils';
import type { Opportunity } from '@fresherflow/types';

export function newCorrelationId(): string {
    try {
        return crypto.randomUUID();
    } catch {
        return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    }
}

/** Best-effort dispatch logging: a logging failure must never fail the alert. */
export async function logAlertDispatch(params: {
    correlationId: string;
    userId?: string | null;
    opportunityId?: string | null;
    kind: AlertKind;
    channel?: 'APP' | 'EMAIL' | 'PUSH' | null;
    status: AlertDispatchStatus;
    reason?: AlertDispatchReason | null;
    dedupeKey?: string | null;
    errorMessage?: string | null;
}): Promise<void> {
    try {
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
            },
        });
    } catch (error) {
        logger.warn('[alerts] Failed to write dispatch log', {
            error: error instanceof Error ? error.message : String(error),
        });
    }
}

export interface OpportunityEvent {
    id: string;
    opportunityId: string;
    eventType: string;
    title: string;
    eventDate: string | Date;
    sourceLink?: string | null;
    opportunity: Opportunity;
}
