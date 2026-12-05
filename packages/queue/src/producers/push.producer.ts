import { enqueue, PushJobData, QUEUE_NAMES } from '../index';

export async function enqueuePushNotification(data: PushJobData): Promise<void> {
    await enqueue(QUEUE_NAMES.notifications, 'send-push', data);
}
