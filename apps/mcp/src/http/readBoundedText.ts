/**
 * Read a response body as text without allowing an upstream body to consume
 * unbounded memory. Shared by the authenticated API client (`http/client.ts`)
 * and the public catalog transport (`cdn/client.ts`): both run the same
 * reader/decoder/chunk loop, and differ only in the byte limit they pass and
 * the error raised when that limit is exceeded.
 *
 * The limit is checked before the chunk is decoded, the reader is cancelled
 * before the limit error is thrown, and the lock is always released —
 * exactly as both original loops behaved.
 */
export async function readBoundedText(
    res: Response,
    maxBytes: number,
    createLimitExceededError: () => Error = () => new Error(
        'FresherFlow API response exceeded the configured size limit',
    ),
): Promise<string> {
    if (!res.body) return '';
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let totalBytes = 0;
    const chunks: string[] = [];
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            totalBytes += value.byteLength;
            if (totalBytes > maxBytes) {
                await reader.cancel();
                throw createLimitExceededError();
            }
            chunks.push(decoder.decode(value, { stream: true }));
        }
        chunks.push(decoder.decode());
        return chunks.join('');
    } finally {
        reader.releaseLock();
    }
}
