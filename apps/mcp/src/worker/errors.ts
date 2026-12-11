import { ApiHttpError, ApiUnavailableError } from '../http/client.js';
import { logger } from '../logger.js';
import { insufficientScopeChallenge } from '../oauthMetadata.js';
import type { WorkerEnv } from './env.js';
import { getUrls } from './env.js';
import { configurationError, jsonResponse, jsonRpcId } from './responses.js';

/**
 * Auth challenges and request-failure mapping (module: errors).
 * Seam: worker.ts hands over the caught error plus the cloned request
 * body; the logging classification and the 401 / 403 / 429 / 500 mapping
 * stay behind this interface. Identity caching is untouched: it lives in
 * identity.ts and is only consumed by dispatch.ts.
 */

/**
 * The 401 that tells an MCP client where to send the user to sign in.
 *
 * The metadata is served by this Worker, not by the API: RFC 9728 puts the
 * protected-resource document on the resource server, and pointing at the API
 * means discovery fails whenever the API's own origin config is incomplete.
 */
export function unauthorized(env: WorkerEnv, message: string): Response {
  const { mcpPublicUrl } = getUrls(env);
  if (!mcpPublicUrl) return configurationError();
  return jsonResponse(
    {
      jsonrpc: '2.0',
      error: { code: -32001, message },
      id: null,
    },
    401,
    {
      'WWW-Authenticate': `Bearer resource_metadata="${mcpPublicUrl}/.well-known/oauth-protected-resource/mcp", scope="mcp"`,
    },
  );
}

export interface WorkerErrorContext {
  env: WorkerEnv;
  mcpPublicUrl: string;
  errorRequestBody: Request;
}

export async function rateLimitExceededResponse(errorRequestBody: Request): Promise<Response> {
  return jsonResponse(
    {
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Rate limit exceeded, slow down.' },
      id: await jsonRpcId(errorRequestBody),
    },
    429,
    { 'Retry-After': '60' },
  );
}

export async function workerErrorResponse(error: unknown, context: WorkerErrorContext): Promise<Response> {
  const { env, mcpPublicUrl, errorRequestBody } = context;
  const isAuthHandshake = error instanceof ApiHttpError
    && (error.status === 401 || error.status === 403);
  const isOutage = error instanceof ApiUnavailableError
    || (error instanceof ApiHttpError && error.status >= 500);
  if (isAuthHandshake) logger.debug('MCP auth handshake', { error });
  else if (isOutage) logger.error('FresherFlow API unavailable', { error });
  else logger.error('MCP request failed', { error });

  if (error instanceof ApiHttpError && error.status === 401) {
    return unauthorized(
      env,
      'This FresherFlow connection needs re-authorization. Reconnect the server to sign in again.',
    );
  }
  if (error instanceof ApiHttpError && error.status === 403) {
    return jsonResponse(
      { jsonrpc: '2.0', error: { code: -32003, message: error.message }, id: null },
      403,
      {
        'WWW-Authenticate': insufficientScopeChallenge(
          `${mcpPublicUrl}/.well-known/oauth-protected-resource/mcp`,
        ),
      },
    );
  }
  if (error instanceof ApiHttpError && error.status === 429) {
    return jsonResponse(
      { jsonrpc: '2.0', error: { code: -32000, message: 'FresherFlow is rate limiting this request. Please retry shortly.' }, id: await jsonRpcId(errorRequestBody) },
      429,
      { 'Retry-After': '60' },
    );
  }
  // An outage is not a client credential problem: say so, and echo the
  // real JSON-RPC id so the client fails only that call, not the connection.
  return jsonResponse(
    {
      jsonrpc: '2.0',
      error: {
        code: -32603,
        message: isOutage
          ? 'FresherFlow is temporarily unavailable. Your connection is still valid — retry shortly.'
          : 'Internal server error',
      },
      id: await jsonRpcId(errorRequestBody),
    },
    500,
  );
}
