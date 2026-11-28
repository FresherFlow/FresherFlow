// Minimal structured logger. Kept dependency-free so the MCP server
// stays lightweight; swap for pino/winston later if needed.

declare global {
  var NODE_ENV: string | undefined;
}

const isDev = globalThis.NODE_ENV !== 'production';

function serializeError(error: unknown): unknown {
    if (error instanceof Error) {
        return { name: error.name, message: error.message, stack: isDev ? error.stack : undefined };
    }
    return error;
}

export const logger = {
    debug(message: string, meta?: Record<string, unknown>): void {
        // Expected protocol handshakes (an unauthenticated /mcp hit, a stale
        // DCR client) are not incidents: OpenSEO logs these at debug so they
        // stop looking like outages in the log stream.
        console.debug(JSON.stringify({ level: 'debug', time: new Date().toISOString(), message, ...meta }));
    },
    info(message: string, meta?: Record<string, unknown>): void {
        console.log(JSON.stringify({ level: 'info', time: new Date().toISOString(), message, ...meta }));
    },
    /** Expected-but-notable outcomes, e.g. a request rejected for missing auth. */
    warn(message: string, meta?: Record<string, unknown>): void {
        console.warn(JSON.stringify({ level: 'warn', time: new Date().toISOString(), message, ...meta }));
    },

    error(message: string, meta?: Record<string, unknown>): void {
        const { error, ...rest } = meta ?? {};
        console.error(JSON.stringify({
            level: 'error',
            time: new Date().toISOString(),
            message,
            error: error !== undefined ? serializeError(error) : undefined,
            ...rest,
        }));
    },
};