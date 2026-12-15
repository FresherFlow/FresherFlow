/**
 * Per-user channel delivery for new-job alerts (email and push).
 * Extracted verbatim from notification.service.ts.
 *
 * Each sender returns how many messages it counted as sent, incremented
 * at the same point the original inline counters were incremented (after
 * the channel send succeeds, before the SENT dispatch log), so a throwing
 * log still counts the send exactly as before.
 */

import prisma from '../../database/prisma';
import { AlertChannel, AlertDispatchReason, AlertDispatchStatus, AlertKind } from '@fresherflow/database';
import { Opportunity } from '@fresherflow/types';
import { buildOpportunityUrl, logger } from '@fresherflow/utils';
import { EmailService } from './email.service';
import { sendNewJobPush } from './push.service';
import { logDispatch } from './notificationShared';

export interface NewJobDeliveryInput {
    userId: string;
    opportunityId: string;
    kind: AlertKind;
    channel: 'APP' | 'EMAIL' | 'PUSH';
    dedupeKey: string;
    metadata: string;
}

export async function sendNewJobEmailAlert(params: {
    correlationId: string;
    user: { id: string; email: string | null; fullName: string | null };
    opportunity: Opportunity;
    opportunityId: string;
    alertKind: AlertKind;
    frontendUrl: string;
    dedupeKeyBase: string;
    relevanceScore: number;
    relevanceReason: string;
    userAttemptedAt: Date;
    enabled: boolean;
    deliveriesToCreate: NewJobDeliveryInput[];
}): Promise<number> {
    const { correlationId, user, opportunity, opportunityId, alertKind, frontendUrl, dedupeKeyBase, relevanceScore, relevanceReason, userAttemptedAt, enabled, deliveriesToCreate } = params;

    let emailsSent = 0;
    if (!enabled || !user.email) {
        return emailsSent;
    }

    try {
        await EmailService.sendNewJobAlert(user.email, user.fullName || 'User', {
            title: opportunity.title,
            company: opportunity.company,
            location: opportunity.locations?.[0] || null,
            applyUrl: buildOpportunityUrl(frontendUrl, opportunity.slug, opportunity.category),
        });
        emailsSent++;
        deliveriesToCreate.push({
            userId: user.id,
            opportunityId: opportunity.id,
            kind: alertKind,
            channel: 'EMAIL',
            dedupeKey: `${dedupeKeyBase}:EMAIL`,
            metadata: JSON.stringify({ relevanceScore, relevanceReason }),
        });
        await logDispatch({
            correlationId,
            userId: user.id,
            opportunityId: opportunity.id,
            kind: alertKind,
            channel: AlertChannel.EMAIL,
            status: AlertDispatchStatus.SENT,
            reason: AlertDispatchReason.SENT_OK,
            dedupeKey: `${dedupeKeyBase}:EMAIL`,
            metadata: { relevanceScore, relevanceReason },
            attemptedAt: userAttemptedAt,
            deliveredAt: new Date(),
        });
    } catch (err: unknown) {
        logger.error('Failed to send new job email', { userId: user.id, opportunityId, error: err });
        await logDispatch({
            correlationId,
            userId: user.id,
            opportunityId: opportunity.id,
            kind: alertKind,
            channel: AlertChannel.EMAIL,
            status: AlertDispatchStatus.FAILED,
            reason: AlertDispatchReason.CHANNEL_ERROR,
            dedupeKey: `${dedupeKeyBase}:EMAIL`,
            errorMessage: err instanceof Error ? err.message : String(err),
            metadata: { relevanceScore, relevanceReason },
            attemptedAt: userAttemptedAt,
        });
    }

    return emailsSent;
}

export async function sendNewJobPushAlert(params: {
    correlationId: string;
    user: { id: string };
    opportunity: Opportunity;
    alertKind: AlertKind;
    dedupeKeyBase: string;
    relevanceScore: number;
    relevanceReason: string;
    userAttemptedAt: Date;
}): Promise<number> {
    const { correlationId, user, opportunity, alertKind, dedupeKeyBase, relevanceScore, relevanceReason, userAttemptedAt } = params;

    let pushSentCount = 0;
    try {
        const queued = await sendNewJobPush(user.id, {
            title: opportunity.title,
            company: opportunity.company,
            opportunityId: opportunity.id,
            opportunitySlug: opportunity.slug,
            category: opportunity.category,
        });
        // Fix: sendNewJobPush resolves false when nothing was queued (no
        // subscription / unsupported platform) — no delivery row, no SENT
        // log, and no count for a push that never happened.
        if (!queued) return pushSentCount;
        pushSentCount += 1;
        await prisma.alertDelivery.create({
            data: {
                userId: user.id,
                opportunityId: opportunity.id,
                kind: alertKind,
                channel: 'PUSH',
                dedupeKey: `${dedupeKeyBase}:PUSH`,
                metadata: JSON.stringify({ relevanceScore, relevanceReason }),
            },
        }).catch(() => { });
        await logDispatch({
            correlationId,
            userId: user.id,
            opportunityId: opportunity.id,
            kind: alertKind,
            channel: AlertChannel.PUSH,
            status: AlertDispatchStatus.SENT,
            reason: AlertDispatchReason.SENT_OK,
            dedupeKey: `${dedupeKeyBase}:PUSH`,
            metadata: { relevanceScore, relevanceReason, queued: true },
            attemptedAt: userAttemptedAt,
            deliveredAt: new Date(),
        });
    } catch (err: unknown) {
        await logDispatch({
            correlationId,
            userId: user.id,
            opportunityId: opportunity.id,
            kind: alertKind,
            channel: AlertChannel.PUSH,
            status: AlertDispatchStatus.FAILED,
            reason: AlertDispatchReason.CHANNEL_ERROR,
            dedupeKey: `${dedupeKeyBase}:PUSH`,
            errorMessage: err instanceof Error ? err.message : 'Failed to queue push',
            metadata: { relevanceScore, relevanceReason },
            attemptedAt: userAttemptedAt,
        });
    }

    return pushSentCount;
}