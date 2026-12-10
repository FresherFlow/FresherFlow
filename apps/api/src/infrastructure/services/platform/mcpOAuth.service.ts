/**
 * OAuth 2.1 authorization server state for the FresherFlow MCP server.
 *
 * ChatGPT and Codex will not accept a static API key or a custom header for an
 * MCP connector (developers.openai.com/plugins/build/auth), so caller identity on
 * that surface can only come from an authorization-code + PKCE flow. This module
 * owns the state that flow needs; the routes in `routes/oauth.ts` own the HTTP
 * shape and the discovery documents.
 *
 * Design rules, each one deliberate:
 * - Access and refresh tokens are opaque and stored as SHA-256 hashes. A JWT
 *   could not be withdrawn before its expiry, and "revoke this connection now"
 *   is a product requirement.
 * - Authorization codes are single-use (`usedAt`) and PKCE-bound (S256 only).
 * - Redirect URIs are matched exactly, never by prefix or wildcard. The one
 *   exception is the port on an http loopback URI: Claude Code binds its
 *   callback to an arbitrary free port, so localhost/127.0.0.1 callbacks match
 *   without it. Scheme, host, path, query and fragment still match exactly.
 * - MCP tokens live in their own tables. Revoking a connection must not sign the
 *   user out of the website, which shares the same cookie-based session.
 *
 * Each concern lives in its own sibling module; this facade re-exports
 * them so existing imports from './mcpOAuth.service' keep working.
 * Shared constants/helpers live in ./mcpOAuthShared (public names
 * re-exported below, internals not).
 */

export { MCP_OAUTH_SCOPE, OAuthError, verifyPkceChallenge } from './mcpOAuthShared';
export { registerClient, getClient, verifyRedirectUri, assertRedirectUriAllowed } from './mcpOAuthClients.service';
export type { RegisterClientInput } from './mcpOAuthClients.service';
export { createAuthorizationCode, exchangeAuthorizationCode } from './mcpOAuthAuthorization.service';
export type { CreateAuthorizationCodeInput, ExchangeCodeInput } from './mcpOAuthAuthorization.service';
export { refreshAccessToken, verifyAccessToken, revokeToken } from './mcpOAuthTokens.service';
export type { TokenResponse, McpAccessIdentity } from './mcpOAuthTokens.service';
export { listConnections, revokeConnection } from './mcpOAuthConnections.service';
export type { ConnectionSummary } from './mcpOAuthConnections.service';
