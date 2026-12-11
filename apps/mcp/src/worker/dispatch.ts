import { createMcpHandler } from "@modelcontextprotocol/server";
import { createFresherFlowMcpServer } from '../server.js';
import { resolveConnectionIdentity } from '../identity.js';
import { runWithAccessTokenIfPresent } from '../http/token.js';
import { supportsMcpApps } from '../ui-capabilities.js';
import type { WorkerEnv } from './env.js';
import { originOf } from './env.js';
import { withCors } from './responses.js';

/**
 * MCP transport dispatch (module: dispatch).
 * Seam: worker.ts has already routed, rate-limited, and checked for a
 * token; this module resolves identity inside the request-scoped token
 * (identityCache in identity.ts keeps its own isolate-global lifetime),
 * builds the per-request role-filtered server, and runs the SDK handler.
 */

/** Local demo fixture, loaded only when FF_DEMO_WALKINS=true so the module is never evaluated in production. */
export async function loadDemoWalkinsIfEnabled(
  env: WorkerEnv,
): Promise<readonly Record<string, unknown>[] | undefined> {
  if (env.FF_DEMO_WALKINS !== 'true') return undefined;
  const { DEMO_WALKINS } = await import('../demo-walkins.js');
  return DEMO_WALKINS;
}

export interface McpDispatchContext {
  request: Request;
  env: WorkerEnv;
  token: string | null;
  isPublicMcpPath: boolean;
  siteUrl: string;
  mcpPublicUrl: string;
}

export async function dispatchMcpRequest(context: McpDispatchContext): Promise<Response> {
  const { request, env, token, isPublicMcpPath, siteUrl, mcpPublicUrl } = context;
  const run = async () => {
    // Resolving identity inside the request scope means every API call a
    // tool makes is authenticated as this caller and cannot observe another
    // request's token.
    const verifiedIdentity = token ? await resolveConnectionIdentity() : null;
    // The public endpoint remains read-only even if a client happens to
    // send a valid account token to it.
    const identity = isPublicMcpPath ? null : verifiedIdentity;
    const feedBaseUrl = originOf(env.PUBLIC_FEED_BASE_URL) || '';
    // Per-request, not per-connection: this stateless Worker sees no later
    // initialize request, so only this call can advertise MCP Apps support.
    const supportsApps = await supportsMcpApps(request);
    const demoWalkins = await loadDemoWalkinsIfEnabled(env);
    // v2 owns the Streamable HTTP transport: the handler runs this factory
    // once per request, which is what keeps the surface role-filtered with
    // no session state and no Durable Object.
    const handler = createMcpHandler(() => createFresherFlowMcpServer(
      identity,
      siteUrl,
      feedBaseUrl,
      // Same document `unauthorized()` advertises below, so a tool-level
      // challenge and the transport challenge point at one URL.
      `${mcpPublicUrl}/.well-known/oauth-protected-resource/mcp`,
      supportsApps,
      demoWalkins,
    ), {
      responseMode: 'json',
      // Stateless like OpenSEO: no subscriptions to pin an isolate, no
      // legacy SSE lane that would hold the per-request server open.
      maxSubscriptions: 0,
      legacy: 'reject',
    });
    return withCors(await handler.fetch(request));
  };
  // A supplied but invalid credential must never silently downgrade to anonymous.
  return await runWithAccessTokenIfPresent(token, run);
}
