/**
 * Dynamic client registration and redirect-URI validation for the MCP
 * OAuth service, extracted from mcpOAuth.service.ts.
 */

import prisma from '../../database/prisma';
import { logger } from '@fresherflow/utils';
import { OAuthError, randomToken } from './mcpOAuthShared';

export interface RegisterClientInput {
    clientName?: string | null;
    redirectUris: string[];
}

/**
 * Register a client through dynamic client registration.
 *
 * Public clients only: ChatGPT exchanges its code without a client secret and
 * proves possession with PKCE instead, so no secret is minted here.
 */
export async function registerClient(input: RegisterClientInput) {
    const redirectUris = [...new Set(input.redirectUris.map((uri) => uri.trim()).filter(Boolean))];
    if (redirectUris.length === 0) {
        throw new OAuthError(400, 'invalid_redirect_uri', 'At least one redirect_uri is required');
    }

    const clientId = `ffc_${randomToken(16)}`;
    const client = await prisma.oAuthClient.create({
        data: {
            clientId,
            clientName: input.clientName?.trim().slice(0, 120) || null,
            redirectUris,
        },
        select: { clientId: true, clientName: true, redirectUris: true },
    });

    logger.info('[mcp-oauth] Registered client', { clientId, redirectUris });
    return client;
}

export async function getClient(clientId: string) {
    return prisma.oAuthClient.findUnique({
        where: { clientId },
        select: { clientId: true, clientName: true, redirectUris: true },
    });
}

/**
 * Parse a redirect URI for comparison. Absolute http(s) URLs only: a relative
 * value, a custom scheme or a userinfo-bearing URL must never reach the
 * loopback relaxation below.
 */
function parseRedirectUri(value: string): URL | null {
    try {
        const url = new URL(value);
        if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) return null;
        return url;
    } catch {
        return null;
    }
}

function isHttpLoopback(url: URL): boolean {
    return url.protocol === 'http:'
        && (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]');
}

/**
 * Exact match, except that the port is ignored when **both** URIs are http
 * loopback URLs. Claude Code starts its callback listener on a random free
 * port, so a registered `http://localhost/callback` must accept
 * `http://localhost:54321/callback`. Everything else — scheme, host, path,
 * query, fragment — is compared literally, so no prefix or wildcard widening
 * is possible: `http://localhost/callback/extra`, an https callback and a
 * non-loopback host with a different port are all rejected.
 */
export function verifyRedirectUri(registeredUri: string, presentedUri: string): boolean {
    if (registeredUri === presentedUri) return true;
    const registered = parseRedirectUri(registeredUri);
    const presented = parseRedirectUri(presentedUri);
    if (!registered || !presented) return false;
    if (!isHttpLoopback(registered) || !isHttpLoopback(presented)) return false;
    return registered.hostname === presented.hostname
        && registered.pathname === presented.pathname
        && registered.search === presented.search
        && registered.hash === presented.hash;
}

/**
 * A redirect URI is only accepted if it is registered, with the narrow http
 * loopback port exception above. An attacker holding a stolen code cannot
 * redirect it anywhere else; no wildcard or prefix match widens the target.
 */
export function assertRedirectUriAllowed(client: { redirectUris: string[] }, redirectUri: string): void {
    if (!client.redirectUris.some((registered) => verifyRedirectUri(registered, redirectUri))) {
        throw new OAuthError(400, 'invalid_request', 'redirect_uri is not registered for this client');
    }
}
