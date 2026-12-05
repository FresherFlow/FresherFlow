import { enqueue, EmailJobData, QUEUE_NAMES } from '../index';

export async function enqueueEmail(data: EmailJobData): Promise<void> {
    await enqueue(QUEUE_NAMES.notifications, 'send-email', data);
}
