/**
 * Token issuance, refresh, verification and revocation for the MCP OAuth
 * service, extracted from mcpOAuth.service.ts.
 *
 * `issueTokens` is exported for the authorization-code exchange in
 * ./mcpOAuthAuthorization.service only; it was private to the original
 * module and the facade does not re-export it.
 */

import prisma from '../../database/prisma';
import {
    ACCESS_TOKEN_TTL_MS,
    LAST_USED_WRITE_INTERVAL_MS,
    MCP_OAUTH_SCOPE,
    OAuthError,
    REFRESH_TOKEN_TTL_MS,
    randomToken,
    sha256,
} from './mcpOAuthShared';

export interface TokenResponse {
    access_token: string;
    token_type: 'Bearer';
    expires_in: number;
    refresh_token: string;
    scope: string;
}

function toTokenResponse(accessToken: string, refreshToken: string, scope: string): TokenResponse {
    return {
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
        refresh_token: refreshToken,
        scope,
    };
}

export async function issueTokens(clientId: string, userId: string, scope: string, resource: string): Promise<TokenResponse> {
    const accessToken = randomToken(32);
    const refreshToken = randomToken(32);
    await prisma.$transaction(async (tx) => {
        await tx.oAuthAccessToken.create({
            data: {
                tokenHash: sha256(accessToken),
                clientId,
                userId,
                scope,
                resource,
                expiresAt: new Date(Date.now() + ACCESS_TOKEN_TTL_MS),
            },
        });
        await tx.oAuthRefreshToken.create({
            data: {
                tokenHash: sha256(refreshToken),
                clientId,
                userId,
                scope,
                resource,
                expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
            },
        });
        await tx.oAuthClient.update({ where: { clientId }, data: { lastUsedAt: new Date() } });
    });
    return toTokenResponse(accessToken, refreshToken, scope);
}

/**
 * Refresh grant. The presented refresh token is revoked as part of the exchange
 * (rotation), so a leaked refresh token is usable at most once.
 */
export async function refreshAccessToken(refreshToken: string, clientId: string | undefined): Promise<TokenResponse> {
    const row = await prisma.oAuthRefreshToken.findUnique({
        where: { tokenHash: sha256(refreshToken) },
        select: { id: true, clientId: true, userId: true, scope: true, resource: true, expiresAt: true, revokedAt: true },
    });

    if (!row || row.revokedAt || row.expiresAt.getTime() < Date.now()) {
        throw new OAuthError(400, 'invalid_grant', 'Refresh token is invalid or expired');
    }
    // OpenSEO derives the client from the grant; a client that omits client_id
    // on the refresh grant is not an error. Only a *different* explicit id is.
    if (clientId && row.clientId !== clientId) {
        throw new OAuthError(400, 'invalid_grant', 'Refresh token was issued to another client');
    }

    if (row.scope !== MCP_OAUTH_SCOPE || !row.resource) {
        throw new OAuthError(400, 'invalid_grant', 'Refresh token is missing a supported scope or resource');
    }
    const consumed = await prisma.oAuthRefreshToken.updateMany({
        where: { id: row.id, revokedAt: null, expiresAt: { gt: new Date() } },
        data: { revokedAt: new Date() },
    });
    if (consumed.count !== 1) {
        throw new OAuthError(400, 'invalid_grant', 'Refresh token is invalid or expired');
    }
    return issueTokens(row.clientId, row.userId, row.scope, row.resource);
}

export interface McpAccessIdentity {
    userId: string;
    clientId: string;
    scope: string;
    resource: string;
}

/**
 * Verify a bearer token presented to the MCP surface.
 *
 * Returns null for anything unusable (unknown, revoked, expired) so the caller
 * answers with a 401 challenge rather than leaking which case it was.
 */
export async function verifyAccessToken(token: string, expectedResource: string): Promise<McpAccessIdentity | null> {
    if (!token) return null;
    const row = await prisma.oAuthAccessToken.findUnique({
        where: { tokenHash: sha256(token) },
        select: { id: true, userId: true, clientId: true, scope: true, resource: true, expiresAt: true, revokedAt: true, lastUsedAt: true },
    });
    if (!row || row.revokedAt || row.expiresAt.getTime() < Date.now()
        || row.scope !== MCP_OAUTH_SCOPE || row.resource !== expectedResource) return null;

    // Best-effort usage stamp; a failure here must not fail the tool call.
    const stale = !row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > LAST_USED_WRITE_INTERVAL_MS;
    if (stale) {
        try {
            await prisma.oAuthAccessToken.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } });
        } catch {
            // Ignored on purpose: telemetry must never break authentication.
        }
    }

    return { userId: row.userId, clientId: row.clientId, scope: row.scope, resource: row.resource };
}

/** RFC 7009 revocation. Unknown tokens are reported as success, per the spec. */
export async function revokeToken(token: string): Promise<void> {
    const hash = sha256(token);
    const now = new Date();
    await prisma.$transaction(async (tx) => {
        await tx.oAuthAccessToken.updateMany({ where: { tokenHash: hash, revokedAt: null }, data: { revokedAt: now } });
        await tx.oAuthRefreshToken.updateMany({ where: { tokenHash: hash, revokedAt: null }, data: { revokedAt: now } });
    });
}
