import { enqueue, TelegramJobData, QUEUE_NAMES } from '../index';

export async function enqueueTelegramBroadcast(data: TelegramJobData, delayMs = 0): Promise<void> {
    await enqueue(QUEUE_NAMES.broadcast, 'send-telegram', data, delayMs > 0 ? { delay: delayMs } : undefined);
}
