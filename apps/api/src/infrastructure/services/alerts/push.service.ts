import prisma from '../../../infrastructure/database/prisma';
import { logger } from '@fresherflow/utils';
import { enqueuePushNotification } from '@fresherflow/queue';
import { getPublicSiteUrl } from '../../../utils/runtimeConfig';
import { resolvePushSubscriptionPlatform } from './pushSubscriptionPlatform';

export type NewJobPushPayload = {
    title: string;
    company: string;
    opportunityId: string;
    opportunitySlug: string;
    /** The independent category dimension, e.g. EMPLOYMENT. */
    category?: string;
};

function getFrontendOrigin() {
    // One resolver: PUBLIC_FRONTEND_URL -> PUBLIC_WEB_URL -> FRONTEND_URL, with
    // the local-development fallback handled inside it.
    return getPublicSiteUrl();
}

function buildOpportunityUrl(opportunitySlug: string, type?: string) {
    const prefix = type === 'GOVERNMENT' ? 'govt' : 'jobs';
    const url = new URL(`/${prefix}/${opportunitySlug}`, getFrontendOrigin());
    url.searchParams.set('source', 'push_notification');
    url.searchParams.set('ref', 'push');
    return url.toString();
}

/**
 * Enqueues a push notification job to the worker.
 * The subscription lookup stays here; the actual sendNotification I/O runs in the worker.
 * Returns true only when a job was actually enqueued; false when the user
 * has no subscription or an unsupported platform row.
 */
export async function sendNewJobPush(userId: string, payload: NewJobPushPayload): Promise<boolean> {
    const subscription = await prisma.pushSubscription.findUnique({ where: { userId } });

    if (!subscription) {
        logger.debug('No push subscription found for user', { userId });
        return false;
    }

    const platform = resolvePushSubscriptionPlatform(subscription);

    if (!platform) {
        logger.debug('Skipping push notification for unsupported subscription platform', { userId });
        return false;
    }

    await enqueuePushNotification({
        endpoint: subscription.endpoint as string,
        p256dh: subscription.p256dh as string,
        auth: subscription.auth as string,
        userId,
        title: `New job: ${payload.title}`,
        body: `${payload.company} posted a new opening for freshers.`,
        url: buildOpportunityUrl(payload.opportunitySlug, payload.category),
        kind: 'NEW_JOB',
        opportunityId: payload.opportunityId,
        platform,
    });

    logger.debug('Push notification queued', { userId });
    return true;
}
