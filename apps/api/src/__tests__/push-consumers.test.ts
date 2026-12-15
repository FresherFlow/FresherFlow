import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Consumer platform-mapping pins for the two PushSubscription readers:
 * sendNewJobPush (push.service.ts) and pushNotificationService.sendToAdmins
 * (push-notification.service.ts).
 *
 * Both consumers used to map every non-EXPO row to platform 'web', so a
 * native token row written by profilePush.registerPushToken (p256dh
 * 'NATIVE', auth 'NONE', endpoint = the FCM/APNS device token) was fed to
 * webpush.sendNotification in the queue worker — a send that can never
 * succeed. There is no FCM/APNS sender for PushSubscription rows anywhere
 * in the repo (the admin broadcast route sends only to DeviceToken rows,
 * registered separately by mobile via /api/device-token), so unsupported
 * rows must be skipped at this mapping layer. The writer contract itself
 * is pinned by profile-push.test.ts and is unchanged here.
 *
 * Seam: the public consumer exports observed at their module boundaries —
 * Prisma (pushSubscription/user lookups), @fresherflow/queue
 * (enqueuePushNotification), @fresherflow/utils (logger) and the
 * public-site URL resolver — following alerts-cycle.test.ts.
 *
 * Expected payload literals (titles, urls, kind) are written out in full
 * from the services' public behaviour, not recomputed from their code.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        pushSubscription: {
            findUnique: vi.fn(),
        },
        user: {
            findMany: vi.fn(),
        },
    };
    const utilsMock = {
        env: {},
        logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    };
    const queueMock = {
        enqueuePushNotification: vi.fn(),
        getQueueConnection: vi.fn(),
        QUEUE_NAMES: { internal: 'internal' },
    };
    const runtimeMock = { getPublicSiteUrl: vi.fn() };
    const bullmqMock = {
        instances: [] as Array<{ name: string; connection: unknown }>,
        handlers: {} as Record<string, (arg: { jobId: string; failedReason?: string }) => Promise<void>>,
    };
    return { prismaMock, utilsMock, queueMock, runtimeMock, bullmqMock };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
    prisma: h.prismaMock,
}));

vi.mock('@fresherflow/utils', () => h.utilsMock);

vi.mock('@fresherflow/queue', () => h.queueMock);

vi.mock('bullmq', () => ({
    QueueEvents: class {
        constructor(name: string, opts: { connection: unknown }) {
            h.bullmqMock.instances.push({ name, connection: opts.connection });
        }
        on(event: string, cb: (arg: { jobId: string; failedReason?: string }) => Promise<void>) {
            h.bullmqMock.handlers[event] = cb;
            return this;
        }
    },
}));

vi.mock('../utils/runtimeConfig', () => ({
    getPublicSiteUrl: h.runtimeMock.getPublicSiteUrl,
}));

import { sendNewJobPush } from '../infrastructure/services/alerts/push.service';
import { initializeQueueListeners, pushNotificationService } from '../infrastructure/services/alerts/push-notification.service';

const { prismaMock, utilsMock, queueMock, runtimeMock, bullmqMock } = h;

const USER_ID = 'user-1';
const EXPO_TOKEN = 'ExponentPushToken[AbCdEfGhIjKlMnOpQrStUv]';
const FCM_TOKEN = 'fcm-device-token:APA91bExampleTokenValue1234567890';
const WEB_ENDPOINT = 'https://fcm.googleapis.com/fcm/send/cExampleEndpoint123';
const WEB_P256DH = 'BExampleWebPushP256dhKeyMaterialForTestsOnly1234567890abc';
const WEB_AUTH = 'exampleAuthSecretForTests';

const NEW_JOB_PAYLOAD = {
    title: 'Backend Intern',
    company: 'Acme',
    opportunityId: 'opp-1',
    opportunitySlug: 'backend-intern-acme',
    category: 'EMPLOYMENT',
};

const NEW_JOB_URL =
    'https://fresherflow.example.test/jobs/backend-intern-acme?source=push_notification&ref=push';

beforeEach(() => {
    vi.clearAllMocks();
    queueMock.enqueuePushNotification.mockResolvedValue(undefined);
    queueMock.getQueueConnection.mockReturnValue({ host: 'redis-test' });
    runtimeMock.getPublicSiteUrl.mockReturnValue('https://fresherflow.example.test');
    bullmqMock.instances.length = 0;
    bullmqMock.handlers = {};
    Object.assign(utilsMock.env as Record<string, unknown>, {
        NODE_ENV: 'production',
        REDIS_ENABLED: true,
        ENABLE_PUSH_NOTIFICATIONS: true,
    });
});

describe('sendNewJobPush platform mapping', () => {
    it('enqueues an EXPO-marker row through the expo path, verbatim', async () => {
        prismaMock.pushSubscription.findUnique.mockResolvedValue({
            endpoint: EXPO_TOKEN,
            p256dh: 'EXPO',
            auth: 'NONE',
        });

        await sendNewJobPush(USER_ID, NEW_JOB_PAYLOAD);

        expect(queueMock.enqueuePushNotification).toHaveBeenCalledTimes(1);
        expect(queueMock.enqueuePushNotification).toHaveBeenCalledWith({
            endpoint: EXPO_TOKEN,
            p256dh: 'EXPO',
            auth: 'NONE',
            userId: USER_ID,
            title: 'New job: Backend Intern',
            body: 'Acme posted a new opening for freshers.',
            url: NEW_JOB_URL,
            kind: 'NEW_JOB',
            opportunityId: 'opp-1',
            platform: 'expo',
        });
    });

    it('keeps the expo path when an EXPO row still carries a stale web auth secret', async () => {
        // profilePush update rewrites p256dh but not auth, so a web row
        // overwritten by an expo token keeps its old auth value. The expo
        // worker path ignores auth; this must stay byte-identical.
        prismaMock.pushSubscription.findUnique.mockResolvedValue({
            endpoint: EXPO_TOKEN,
            p256dh: 'EXPO',
            auth: WEB_AUTH,
        });

        await sendNewJobPush(USER_ID, NEW_JOB_PAYLOAD);

        expect(queueMock.enqueuePushNotification).toHaveBeenCalledTimes(1);
        expect(queueMock.enqueuePushNotification).toHaveBeenCalledWith(
            expect.objectContaining({
                endpoint: EXPO_TOKEN,
                p256dh: 'EXPO',
                auth: WEB_AUTH,
                platform: 'expo',
            }),
        );
    });

    it('enqueues a genuine web subscription through the web path, verbatim', async () => {
        prismaMock.pushSubscription.findUnique.mockResolvedValue({
            endpoint: WEB_ENDPOINT,
            p256dh: WEB_P256DH,
            auth: WEB_AUTH,
        });

        await sendNewJobPush(USER_ID, NEW_JOB_PAYLOAD);

        expect(queueMock.enqueuePushNotification).toHaveBeenCalledTimes(1);
        expect(queueMock.enqueuePushNotification).toHaveBeenCalledWith({
            endpoint: WEB_ENDPOINT,
            p256dh: WEB_P256DH,
            auth: WEB_AUTH,
            userId: USER_ID,
            title: 'New job: Backend Intern',
            body: 'Acme posted a new opening for freshers.',
            url: NEW_JOB_URL,
            kind: 'NEW_JOB',
            opportunityId: 'opp-1',
            platform: 'web',
        });
    });

    it('skips a NATIVE-marker row instead of feeding it to webpush, and logs the skip', async () => {
        prismaMock.pushSubscription.findUnique.mockResolvedValue({
            endpoint: FCM_TOKEN,
            p256dh: 'NATIVE',
            auth: 'NONE',
        });

        // Fix: skip paths resolve false (nothing queued) instead of undefined.
        await expect(sendNewJobPush(USER_ID, NEW_JOB_PAYLOAD)).resolves.toBe(false);

        expect(queueMock.enqueuePushNotification).not.toHaveBeenCalled();
        expect(utilsMock.logger.debug).toHaveBeenCalledWith(
            'Skipping push notification for unsupported subscription platform',
            { userId: USER_ID },
        );
    });

    it('skips a NATIVE-marker row even when a stale web auth secret survives the overwrite', async () => {
        prismaMock.pushSubscription.findUnique.mockResolvedValue({
            endpoint: FCM_TOKEN,
            p256dh: 'NATIVE',
            auth: WEB_AUTH,
        });

        await sendNewJobPush(USER_ID, NEW_JOB_PAYLOAD);

        expect(queueMock.enqueuePushNotification).not.toHaveBeenCalled();
        expect(utilsMock.logger.debug).toHaveBeenCalledWith(
            'Skipping push notification for unsupported subscription platform',
            { userId: USER_ID },
        );
    });

    it.each([
        ['empty fields', { endpoint: '', p256dh: '', auth: '' }],
        ['nullish fields', { endpoint: undefined, p256dh: undefined, auth: undefined }],
        ['real key with the NONE auth marker', { endpoint: WEB_ENDPOINT, p256dh: WEB_P256DH, auth: 'NONE' }],
        ['non-URL endpoint token with web keys', { endpoint: FCM_TOKEN, p256dh: WEB_P256DH, auth: WEB_AUTH }],
        ['non-http(s) endpoint', { endpoint: 'ftp://push.example.test/endpoint', p256dh: WEB_P256DH, auth: WEB_AUTH }],
    ])('skips an odd subscription row (%s) safely', async (_label, row) => {
        prismaMock.pushSubscription.findUnique.mockResolvedValue(row);

        // Fix: skip paths resolve false (nothing queued) instead of undefined.
        await expect(sendNewJobPush(USER_ID, NEW_JOB_PAYLOAD)).resolves.toBe(false);

        expect(queueMock.enqueuePushNotification).not.toHaveBeenCalled();
        expect(utilsMock.logger.debug).toHaveBeenCalledWith(
            'Skipping push notification for unsupported subscription platform',
            { userId: USER_ID },
        );
    });

    it('keeps the no-subscription path: no enqueue, existing debug log', async () => {
        prismaMock.pushSubscription.findUnique.mockResolvedValue(null);

        await sendNewJobPush(USER_ID, NEW_JOB_PAYLOAD);

        expect(queueMock.enqueuePushNotification).not.toHaveBeenCalled();
        expect(utilsMock.logger.debug).toHaveBeenCalledWith(
            'No push subscription found for user',
            { userId: USER_ID },
        );
    });
});

describe('pushNotificationService.sendToAdmins platform mapping', () => {
    const ADMIN_PAYLOAD = { title: 'Admin alert', body: 'Something happened' };

    function mockAdmins(ids: string[]) {
        prismaMock.user.findMany.mockResolvedValue(ids.map((id) => ({ id })));
    }

    it('enqueues an EXPO admin through the expo path, verbatim', async () => {
        mockAdmins(['admin-1']);
        prismaMock.pushSubscription.findUnique.mockResolvedValue({
            endpoint: EXPO_TOKEN,
            p256dh: 'EXPO',
            auth: 'NONE',
        });

        await pushNotificationService.sendToAdmins(ADMIN_PAYLOAD);

        expect(queueMock.enqueuePushNotification).toHaveBeenCalledTimes(1);
        expect(queueMock.enqueuePushNotification).toHaveBeenCalledWith({
            endpoint: EXPO_TOKEN,
            p256dh: 'EXPO',
            auth: 'NONE',
            userId: 'admin-1',
            title: 'Admin alert',
            body: 'Something happened',
            url: '/admin/submissions',
            kind: 'ADMIN_ALERT',
            opportunityId: '',
            platform: 'expo',
        });
    });

    it('enqueues a genuine web admin subscription through the web path, verbatim', async () => {
        mockAdmins(['admin-1']);
        prismaMock.pushSubscription.findUnique.mockResolvedValue({
            endpoint: WEB_ENDPOINT,
            p256dh: WEB_P256DH,
            auth: WEB_AUTH,
        });

        await pushNotificationService.sendToAdmins(ADMIN_PAYLOAD);

        expect(queueMock.enqueuePushNotification).toHaveBeenCalledTimes(1);
        expect(queueMock.enqueuePushNotification).toHaveBeenCalledWith({
            endpoint: WEB_ENDPOINT,
            p256dh: WEB_P256DH,
            auth: WEB_AUTH,
            userId: 'admin-1',
            title: 'Admin alert',
            body: 'Something happened',
            url: '/admin/submissions',
            kind: 'ADMIN_ALERT',
            opportunityId: '',
            platform: 'web',
        });
    });

    it('skips a NATIVE-marker admin, logs the skip, and still delivers to the web admin', async () => {
        mockAdmins(['admin-native', 'admin-web']);
        prismaMock.pushSubscription.findUnique.mockImplementation(
            async ({ where }: { where: { userId: string } }) =>
                where.userId === 'admin-native'
                    ? { endpoint: FCM_TOKEN, p256dh: 'NATIVE', auth: 'NONE' }
                    : { endpoint: WEB_ENDPOINT, p256dh: WEB_P256DH, auth: WEB_AUTH },
        );

        await pushNotificationService.sendToAdmins(ADMIN_PAYLOAD);

        expect(queueMock.enqueuePushNotification).toHaveBeenCalledTimes(1);
        expect(queueMock.enqueuePushNotification).toHaveBeenCalledWith(
            expect.objectContaining({ userId: 'admin-web', platform: 'web' }),
        );
        expect(utilsMock.logger.warn).toHaveBeenCalledWith(
            'Skipping admin push notification for unsupported subscription platform',
            { userId: 'admin-native' },
        );
    });

    it('keeps the missing-subscription admin skipped silently while still delivering to others', async () => {
        mockAdmins(['admin-none', 'admin-expo']);
        prismaMock.pushSubscription.findUnique.mockImplementation(
            async ({ where }: { where: { userId: string } }) =>
                where.userId === 'admin-none'
                    ? null
                    : { endpoint: EXPO_TOKEN, p256dh: 'EXPO', auth: 'NONE' },
        );

        await pushNotificationService.sendToAdmins(ADMIN_PAYLOAD);

        expect(queueMock.enqueuePushNotification).toHaveBeenCalledTimes(1);
        expect(queueMock.enqueuePushNotification).toHaveBeenCalledWith(
            expect.objectContaining({ userId: 'admin-expo', platform: 'expo' }),
        );
        expect(utilsMock.logger.warn).not.toHaveBeenCalled();
    });

    it('routes a named screen to /admin/<lowercased-screen> instead of the submissions default', async () => {
        mockAdmins(['admin-1']);
        prismaMock.pushSubscription.findUnique.mockResolvedValue({
            endpoint: WEB_ENDPOINT,
            p256dh: WEB_P256DH,
            auth: WEB_AUTH,
        });

        await pushNotificationService.sendToAdmins({
            title: 'Admin alert',
            body: 'Something happened',
            data: { screen: 'Dashboard' },
        });

        expect(queueMock.enqueuePushNotification).toHaveBeenCalledWith(
            expect.objectContaining({ url: '/admin/dashboard' }),
        );
    });

    it('swallows a lookup failure into the error log and resolves void', async () => {
        const boom = new Error('db down');
        prismaMock.user.findMany.mockRejectedValue(boom);

        await expect(pushNotificationService.sendToAdmins(ADMIN_PAYLOAD)).resolves.toBeUndefined();

        expect(utilsMock.logger.error).toHaveBeenCalledWith('Failed to send admin push notification', { error: boom });
        expect(queueMock.enqueuePushNotification).not.toHaveBeenCalled();
    });
});

describe('initializeQueueListeners', () => {
    function setEnv(overrides: Record<string, unknown>) {
        Object.assign(utilsMock.env as Record<string, unknown>, overrides);
    }

    it('skips initialization in the test environment', () => {
        setEnv({ NODE_ENV: 'test' });

        initializeQueueListeners();

        expect(bullmqMock.instances).toHaveLength(0);
        expect(utilsMock.logger.info).toHaveBeenCalledWith(
            'Skipping BullMQ event listener initialization in test environment',
        );
    });

    it('skips initialization when Redis is disabled', () => {
        setEnv({ REDIS_ENABLED: false });

        initializeQueueListeners();

        expect(bullmqMock.instances).toHaveLength(0);
        expect(utilsMock.logger.info).toHaveBeenCalledWith(
            'Skipping BullMQ event listener initialization since Redis is disabled',
        );
    });

    it('skips initialization when push notifications are disabled', () => {
        setEnv({ ENABLE_PUSH_NOTIFICATIONS: false });

        initializeQueueListeners();

        expect(bullmqMock.instances).toHaveLength(0);
        expect(utilsMock.logger.info).toHaveBeenCalledWith(
            'Skipping BullMQ event listener initialization since push notifications are disabled',
        );
    });

    it('registers completed/failed handlers on the internal queue with the shared connection', () => {
        initializeQueueListeners();

        expect(queueMock.getQueueConnection).toHaveBeenCalledTimes(1);
        expect(bullmqMock.instances).toEqual([{ name: 'internal', connection: { host: 'redis-test' } }]);
        expect(Object.keys(bullmqMock.handlers).sort()).toEqual(['completed', 'failed']);
        expect(utilsMock.logger.info).toHaveBeenCalledWith(
            'Initialized BullMQ event listeners for ingestion push alerts',
        );
    });

    it('completed handler logs and broadcasts the ingestion-success admin push', async () => {
        initializeQueueListeners();
        const sendSpy = vi.spyOn(pushNotificationService, 'sendToAdmins').mockResolvedValue(undefined);
        try {
            await bullmqMock.handlers.completed({ jobId: '42' });

            expect(utilsMock.logger.info).toHaveBeenCalledWith('Ingestion job #42 completed successfully');
            expect(sendSpy).toHaveBeenCalledWith({
                title: 'New Submission Ingested',
                body: 'Submission #42 parsed successfully. Ready for approval.',
                data: { screen: 'Submissions' },
            });
        } finally {
            sendSpy.mockRestore();
        }
    });

    it('failed handler warns with the failure reason and broadcasts the failure admin push', async () => {
        initializeQueueListeners();
        const sendSpy = vi.spyOn(pushNotificationService, 'sendToAdmins').mockResolvedValue(undefined);
        try {
            await bullmqMock.handlers.failed({ jobId: '7', failedReason: 'parse exploded' });

            expect(utilsMock.logger.warn).toHaveBeenCalledWith('Ingestion job #7 failed: parse exploded');
            expect(sendSpy).toHaveBeenCalledWith({
                title: 'Submission Ingest.Failed',
                body: 'Submission #7 failed: parse exploded.',
                data: { screen: 'Submissions' },
            });
        } finally {
            sendSpy.mockRestore();
        }
    });

    it('failed handler falls back to Unknown error when no reason is recorded', async () => {
        initializeQueueListeners();
        const sendSpy = vi.spyOn(pushNotificationService, 'sendToAdmins').mockResolvedValue(undefined);
        try {
            await bullmqMock.handlers.failed({ jobId: '9' });

            expect(utilsMock.logger.warn).toHaveBeenCalledWith('Ingestion job #9 failed: Unknown error');
            expect(sendSpy).toHaveBeenCalledWith(
                expect.objectContaining({ body: 'Submission #9 failed: Unknown error.' }),
            );
        } finally {
            sendSpy.mockRestore();
        }
    });

    it('logs an error and registers nothing when the queue connection fails', () => {
        const boom = new Error('redis unreachable');
        queueMock.getQueueConnection.mockImplementation(() => {
            throw boom;
        });

        initializeQueueListeners();

        expect(bullmqMock.instances).toHaveLength(0);
        expect(utilsMock.logger.error).toHaveBeenCalledWith('Failed to initialize BullMQ event listeners', { error: boom });
    });
});
