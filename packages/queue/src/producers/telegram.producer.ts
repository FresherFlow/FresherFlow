import { enqueue, TelegramJobData, QUEUE_NAMES } from '../index';

export async function enqueueTelegramBroadcast(data: TelegramJobData): Promise<void> {
    await enqueue(QUEUE_NAMES.broadcast, 'send-telegram', data);
}
