/**
 * New-job alert dispatch: loads the published opportunity and candidate
 * users, then per user runs eligibility, dedupe, and channel delivery.
 * Extracted verbatim from notification.service.ts; eligibility lives in
 * ./notificationEligibility, email/push in ./notificationChannels.service,
 * and shared helpers (Asia/Kolkata date bucket, never-caught logDispatch,
 * AlertKind resolution) in ./notificationShared. This is intentionally
 * separate from alertDispatch.service.ts.
 */

import prisma from '../../database/prisma';
import { AlertChannel, AlertDispatchReason, AlertDispatchStatus, AlertKind } from '@fresherflow/database';
import { OpportunityStatus, Opportunity } from '@fresherflow/types';
import { logger } from '@fresherflow/utils';
import { getAdminDeliveryControls } from '../platform/adminDeliveryControl.service';
import { getPublicSiteUrl } from '../../../utils/runtimeConfig';
import { getDispatchDateBucket, logDispatch, resolveNewJobKind } from './notificationShared';
import type { NewJobAlertPreference, NewJobNotificationResult } from './notificationShared';
import { evaluateNewJobEligibility } from './notificationEligibility';
import { sendNewJobEmailAlert, sendNewJobPushAlert } from './notificationChannels.service';
import type { NewJobDeliveryInput } from './notificationChannels.service';

export async function sendNewJobAlerts(opportunityId: string): Promise<NewJobNotificationResult> {
    const correlationId = typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? (crypto as { randomUUID: () => string }).randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const frontendUrl = getPublicSiteUrl();
    const alertKind = await resolveNewJobKind();
    const deliveryControls = await getAdminDeliveryControls();

    if (!deliveryControls.userAlertsEnabled) {
        logger.info('Skipping user job alerts because admin delivery controls disabled them', { opportunityId });
        return { usersSent: 0, emailsSent: 0, appAlertsSent: 0, pushSent: 0 };
    }

    if (alertKind !== AlertKind.NEW_JOB) {
        logger.warn('AlertKind.NEW_JOB not present in DB enum, falling back to HIGHLIGHT', { alertKind });
        await logDispatch({
            correlationId,
            opportunityId,
            kind: alertKind,
            status: AlertDispatchStatus.SKIPPED,
            reason: AlertDispatchReason.ENUM_FALLBACK,
            errorMessage: 'AlertKind.NEW_JOB not present in DB enum; used fallback kind.',
            metadata: { fallbackKind: alertKind },
        });
    }

    const rawOpportunity = await prisma.opportunity.findFirst({
        // A soft-deleted listing must not generate alerts: pushing notifications
        // for content the platform has already removed is both user-visible noise
        // and a way to keep a removed posting alive.
        where: { id: opportunityId, deletedAt: null },
        include: { driveDetails: true }
    });

    if (!rawOpportunity || rawOpportunity.status !== OpportunityStatus.PUBLISHED) {
        logger.info('Skipping alerts for non-published opportunity', { opportunityId });
        return { usersSent: 0, emailsSent: 0, appAlertsSent: 0, pushSent: 0 };
    }

    const opportunity = rawOpportunity as unknown as Opportunity;

    // Get all candidate users. Preferences are optional (defaults apply when missing).
    const users = await prisma.user.findMany({
        where: {
            role: { in: ['USER', 'ADMIN'] },
        },
        select: {
            id: true,
            email: true,
            fullName: true,
            profile: true,
            alertPreference: true,
            follows: true,
        },
    });

    let emailsSent = 0;
    let appAlertsSent = 0;
    const usersSentCount = new Set<string>();
    let skippedDisabled = 0;
    let skippedDailyCap = 0;
    let skippedNotEligible = 0;
    let pushSentCount = 0;
    const dayStart = new Date();
    dayStart.setHours(0, 0, 0, 0);
    const sentTodayRows = await prisma.alertDelivery.groupBy({
        by: ['userId'],
        where: {
            kind: alertKind,
            channel: 'APP',
            sentAt: { gte: dayStart },
        },
        _count: {
            _all: true,
        },
    });
    const sentTodayByUser = new Map<string, number>(
        sentTodayRows.map((row: { userId: string; _count: { _all: number; }; }) => [row.userId, row._count._all])
    );

    for (const user of users) {
        const userAttemptedAt = new Date();
        await logDispatch({
            correlationId,
            userId: user.id,
            opportunityId: opportunity.id,
            kind: alertKind,
            status: AlertDispatchStatus.INITIATED,
            reason: null,
            metadata: { stage: 'user_dispatch_started' },
            attemptedAt: userAttemptedAt,
        });

        const preference = (user.alertPreference as unknown as NewJobAlertPreference) ?? {
            enabled: true,
            emailEnabled: false,
            minRelevanceScore: 35,
        };
        const alreadySentToday = sentTodayByUser.get(user.id) || 0;
        const eligibility = await evaluateNewJobEligibility({
            correlationId,
            user,
            opportunity,
            alertKind,
            preference,
            alreadySentToday,
            userAttemptedAt,
        });
        if (!eligibility.eligible) {
            if (eligibility.reason === 'disabled') {
                skippedDisabled += 1;
            } else if (eligibility.reason === 'daily-cap') {
                skippedDailyCap += 1;
            } else {
                skippedNotEligible += 1;
            }
            continue;
        }
        const { relevanceScore, relevanceReason } = eligibility;

        // Create dedupe key
        const dedupeDateBucket = getDispatchDateBucket(userAttemptedAt);
        const dedupeKeyBase = `${user.id}:NEW_JOB:${opportunityId}:${dedupeDateBucket}`;
        const existing = await prisma.alertDelivery.findFirst({
            where: {
                OR: [
                    { dedupeKey: `${dedupeKeyBase}:APP` },
                    { dedupeKey: `${dedupeKeyBase}:EMAIL` },
                    { dedupeKey: `${dedupeKeyBase}:PUSH` },
                ],
            },
            select: { id: true },
        });
        if (existing) {
            await logDispatch({
                correlationId,
                userId: user.id,
                opportunityId: opportunity.id,
                kind: alertKind,
                status: AlertDispatchStatus.SKIPPED,
                reason: AlertDispatchReason.DEDUPE_HIT,
                dedupeKey: dedupeKeyBase,
                metadata: { stage: 'pre_delivery_dedupe' },
                attemptedAt: userAttemptedAt,
            });
            continue;
        }

        const deliveriesToCreate: Array<NewJobDeliveryInput> = [
                {
                    userId: user.id,
                    opportunityId: opportunity.id,
                    kind: alertKind,
                    channel: 'APP',
                    dedupeKey: `${dedupeKeyBase}:APP`,
                    metadata: JSON.stringify({ relevanceScore, relevanceReason }),
                },
            ];

        // Send email if enabled and user has an email address
        emailsSent += await sendNewJobEmailAlert({
            correlationId,
            user,
            opportunity,
            opportunityId,
            alertKind,
            frontendUrl,
            dedupeKeyBase,
            relevanceScore,
            relevanceReason,
            userAttemptedAt,
            enabled: deliveryControls.userEmailNotificationsEnabled && preference.emailEnabled && !!user.email,
            deliveriesToCreate,
        });

        // Create alert delivery records
        await prisma.alertDelivery.createMany({
            data: deliveriesToCreate,
            skipDuplicates: true,
        });
        await logDispatch({
            correlationId,
            userId: user.id,
            opportunityId: opportunity.id,
            kind: alertKind,
            channel: AlertChannel.APP,
            status: AlertDispatchStatus.SENT,
            reason: AlertDispatchReason.SENT_OK,
            dedupeKey: `${dedupeKeyBase}:APP`,
            metadata: { relevanceScore, relevanceReason },
            attemptedAt: userAttemptedAt,
            deliveredAt: new Date(),
        });

        pushSentCount += await sendNewJobPushAlert({
            correlationId,
            user,
            opportunity,
            alertKind,
            dedupeKeyBase,
            relevanceScore,
            relevanceReason,
            userAttemptedAt,
        });

        appAlertsSent++;
        usersSentCount.add(user.id);
        sentTodayByUser.set(user.id, alreadySentToday + 1);
    }

    logger.info('New job alerts sent', {
        opportunityId,
        usersSent: usersSentCount.size,
        emailsSent,
        appAlertsSent,
        skippedDisabled,
        skippedDailyCap,
        skippedNotEligible,
        pushSent: pushSentCount,
    });

    return {
        usersSent: usersSentCount.size,
        emailsSent,
        appAlertsSent,
        pushSent: pushSentCount,
    };
}