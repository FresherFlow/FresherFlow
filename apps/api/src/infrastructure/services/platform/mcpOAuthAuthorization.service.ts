/**
 * Authorization-code minting and exchange for the MCP OAuth service,
 * extracted from mcpOAuth.service.ts.
 */

import prisma from '../../database/prisma';
import {
    CODE_TTL_MS,
    MCP_OAUTH_SCOPE,
    OAuthError,
    randomToken,
    sha256,
    verifyPkceChallenge,
} from './mcpOAuthShared';
import { issueTokens, type TokenResponse } from './mcpOAuthTokens.service';

export interface CreateAuthorizationCodeInput {
    clientId: string;
    userId: string;
    redirectUri: string;
    codeChallenge: string;
    scope?: string;
    resource?: string | null;
}

/** Mint a single-use authorization code. The raw code is returned, never stored. */
export async function createAuthorizationCode(input: CreateAuthorizationCodeInput): Promise<string> {
    const code = randomToken(32);
    await prisma.oAuthAuthorizationCode.create({
        data: {
            codeHash: sha256(code),
            clientId: input.clientId,
            userId: input.userId,
            redirectUri: input.redirectUri,
            codeChallenge: input.codeChallenge,
            scope: input.scope ?? MCP_OAUTH_SCOPE,
            resource: input.resource ?? null,
            expiresAt: new Date(Date.now() + CODE_TTL_MS),
        },
    });
    return code;
}

export interface ExchangeCodeInput {
    code: string;
    clientId: string;
    redirectUri: string;
    codeVerifier: string;
    /** Optional at exchange: RFC 8707 clients may send it only on /authorize. */
    resource?: string;
}

/**
 * Exchange an authorization code for tokens.
 *
 * Every failure mode is a distinct rejection: unknown code, expired code, reused
 * code, wrong client, mismatched redirect_uri, bad PKCE verifier. A code that
 * fails PKCE is consumed anyway — otherwise a stolen code stays valid for a
 * second guess at the verifier.
 */
export async function exchangeAuthorizationCode(input: ExchangeCodeInput): Promise<TokenResponse> {
    const row = await prisma.oAuthAuthorizationCode.findUnique({
        where: { codeHash: sha256(input.code) },
        select: {
            id: true, clientId: true, userId: true, redirectUri: true,
            codeChallenge: true, scope: true, resource: true, expiresAt: true, usedAt: true,
        },
    });

    if (!row) {
        throw new OAuthError(400, 'invalid_grant', 'Authorization code is invalid');
    }
    if (row.usedAt) {
        // OpenSEO rejects a replayed code but leaves the existing connection
        // alone. Revoking every token here turned a double-submitted consent
        // form into a forced reconnect for a user who did nothing wrong.
        throw new OAuthError(400, 'invalid_grant', 'Authorization code has already been used');
    }
    if (row.expiresAt.getTime() < Date.now()) {
        throw new OAuthError(400, 'invalid_grant', 'Authorization code has expired');
    }
    if (row.clientId !== input.clientId) {
        throw new OAuthError(400, 'invalid_grant', 'Authorization code was issued to another client');
    }
    if (row.redirectUri !== input.redirectUri) {
        throw new OAuthError(400, 'invalid_grant', 'redirect_uri does not match the authorization request');
    }
    // When the client omits `resource` at the token endpoint, bind the tokens
    // to the resource already recorded on the authorization code. Only a
    // *different* explicit value is a mismatch.
    if (!row.resource || (input.resource && row.resource !== input.resource)) {
        throw new OAuthError(400, 'invalid_target', 'resource does not match the authorization request');
    }

    const pkceOk = verifyPkceChallenge(input.codeVerifier, row.codeChallenge);
    if (!pkceOk) {
        // Consume a bad-PKCE code too, but do so with compare-and-set so
        // concurrent exchanges cannot both proceed from the same read.
        await prisma.oAuthAuthorizationCode.updateMany({
            where: { id: row.id, usedAt: null },
            data: { usedAt: new Date() },
        });
        throw new OAuthError(400, 'invalid_grant', 'PKCE verification failed');
    }

    const consumed = await prisma.oAuthAuthorizationCode.updateMany({
        where: { id: row.id, usedAt: null },
        data: { usedAt: new Date() },
    });
    if (consumed.count !== 1) {
        // Lost the compare-and-set race: a sibling request already exchanged
        // this code. Reject this one; do not kill the tokens it just issued.
        throw new OAuthError(400, 'invalid_grant', 'Authorization code has already been used');
    }

    if (row.scope !== MCP_OAUTH_SCOPE || !row.resource) {
        throw new OAuthError(400, 'invalid_grant', 'Authorization code is missing a supported scope or resource');
    }
    return issueTokens(row.clientId, row.userId, row.scope, row.resource);
}
