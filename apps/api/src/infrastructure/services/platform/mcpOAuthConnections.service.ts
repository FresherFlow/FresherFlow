/**
 * Connected-client listing and revocation for the MCP OAuth service,
 * extracted from mcpOAuth.service.ts.
 */

import prisma from '../../database/prisma';
import { logger } from '@fresherflow/utils';
import { OAuthError } from './mcpOAuthShared';

async function revokeClientTokensForUser(userId: string, clientId: string): Promise<void> {
    const now = new Date();
    await prisma.$transaction(async (tx) => {
        await tx.oAuthAccessToken.updateMany({ where: { userId, clientId, revokedAt: null }, data: { revokedAt: now } });
        await tx.oAuthRefreshToken.updateMany({ where: { userId, clientId, revokedAt: null }, data: { revokedAt: now } });
    });
}

export interface ConnectionSummary {
    id: string;
    clientId: string;
    clientName: string | null;
    connectedAt: Date;
    lastUsedAt: Date | null;
}

/**
 * The user's connected MCP clients, for the "connected apps" surface.
 *
 * One row per client, keyed by the oldest live access token, so the list reads as
 * connections rather than as tokens. Revoking is per connection, which is what a
 * user means by "disconnect this app".
 */
export async function listConnections(userId: string): Promise<ConnectionSummary[]> {
    const tokens = await prisma.oAuthAccessToken.findMany({
        where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'asc' },
        select: {
            id: true, clientId: true, createdAt: true, lastUsedAt: true,
            client: { select: { clientName: true } },
        },
    });

    const byClient = new Map<string, ConnectionSummary>();
    for (const token of tokens) {
        const existing = byClient.get(token.clientId);
        if (existing) {
            if (token.lastUsedAt && (!existing.lastUsedAt || token.lastUsedAt > existing.lastUsedAt)) {
                existing.lastUsedAt = token.lastUsedAt;
            }
            continue;
        }
        byClient.set(token.clientId, {
            id: token.id,
            clientId: token.clientId,
            clientName: token.client?.clientName ?? null,
            connectedAt: token.createdAt,
            lastUsedAt: token.lastUsedAt,
        });
    }
    return [...byClient.values()];
}

/**
 * Disconnect a client for one user. Scoped by `userId`, so a user can only ever
 * revoke their own connection — the id in the URL is not trusted on its own.
 */
export async function revokeConnection(userId: string, connectionId: string): Promise<void> {
    const token = await prisma.oAuthAccessToken.findFirst({
        where: { id: connectionId, userId },
        select: { clientId: true },
    });
    if (!token) {
        throw new OAuthError(404, 'not_found', 'Connection not found');
    }
    await revokeClientTokensForUser(userId, token.clientId);
    logger.info('[mcp-oauth] Connection revoked', { userId });
}
