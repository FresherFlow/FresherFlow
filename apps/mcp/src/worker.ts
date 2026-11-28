import { createMcpHandler } from "@modelcontextprotocol/server";
import { createFresherFlowMcpServer } from './server.js';
import { resolveConnectionIdentity } from './identity.js';
import { bearerFromHeaders, runWithAccessToken } from './http/token.js';
import { ApiHttpError, ApiUnavailableError, setApiBaseUrl } from './http/client.js';
import { logger } from './logger.js';
import { insufficientScopeChallenge } from './oauthMetadata.js';
import { supportsMcpApps } from './ui-capabilities.js';
// Local demo data only; bundled but never used unless FF_DEMO_WALKINS=true.
import { DEMO_WALKINS } from '../../../fixtures/walkins.demo.js';

/**
 * Cloudflare Workers entry point for the FresherFlow MCP server.
 *
 * Stateless: one transport and one `McpServer` per request. Nothing has to
 * survive between requests, because the tool list is built from the caller's
 * role on each request. That is also why this needs no Durable Object.
 *
 * Public discovery tools are available without a bearer. A supplied bearer is
 * always validated and resolved before protected tools are registered.
 *
 */

interface Env {
  FRESHERFLOW_API_URL: string;
  PUBLIC_SITE_URL: string;
  MCP_PUBLIC_URL: string;
  PUBLIC_FEED_BASE_URL?: string;
  // Local-only demo switch. Never set in a deployed Worker.
  FF_DEMO_WALKINS?: string;
  // OpenAI Apps domain-verification token, issued per submission in the portal.
  OPENAI_APPS_CHALLENGE_TOKEN?: string;
}

const MCP_CORS_HEADERS = {
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization, mcp-session-id, MCP-Protocol-Version, Mcp-Method, Mcp-Name',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': 'mcp-session-id, WWW-Authenticate',
  'Access-Control-Max-Age': '86400',
} as const;

// Best-effort per-isolate guard. Authoritative quotas live in the API, where
// they can be enforced across Worker isolates and key writes by user identity.
const RATE_LIMIT = { windowMs: 60_000, max: 600 };
const RATE_LIMIT_MAX_KEYS = 2_000;
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
let nextRateLimitCleanupAt = 0;

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  if (now >= nextRateLimitCleanupAt) {
    for (const [key, entry] of rateLimitMap) {
      if (entry.resetAt <= now) rateLimitMap.delete(key);
    }
    nextRateLimitCleanupAt = now + RATE_LIMIT.windowMs;
  }

  const entry = rateLimitMap.get(ip);
  if (!entry || entry.resetAt <= now) {
    // Bound memory use if a high-cardinality source rotates addresses. This is
    // only a local guard; API rate limits remain the protection at scale.
    while (rateLimitMap.size >= RATE_LIMIT_MAX_KEYS) {
      const oldest = rateLimitMap.keys().next().value;
      if (oldest === undefined) break;
      rateLimitMap.delete(oldest);
    }
    rateLimitMap.set(ip, { count: 1, resetAt: now + RATE_LIMIT.windowMs });
    return true;
  }
  if (entry.count >= RATE_LIMIT.max) return false;
  entry.count++;
  return true;
}

function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...MCP_CORS_HEADERS, 'Content-Type': 'application/json', ...extraHeaders },
  });
}

/** Read the JSON-RPC id from a cloned request so an error can echo it. */
async function jsonRpcId(request: Request): Promise<string | number | null> {
  try {
    const body = await request.json() as { id?: unknown };
    return typeof body?.id === 'string' || typeof body?.id === 'number' ? body.id : null;
  } catch {
    return null;
  }
}

/** The SDK owns the transport response; add the CORS headers browsers need. */
function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(MCP_CORS_HEADERS)) headers.set(key, value);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * An origin, never a path.
 *
 * OAuth clients compare the issuer and the advertised endpoints exactly. A
 * trailing slash or a stray path here makes the discovery documents disagree
 * with the API's, and the connector re-authorizes in a loop instead of failing
 * once with a clear reason.
 */
function originOf(value: string | undefined): string {
  const raw = (value ?? '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    const localHttp = parsed.protocol === 'http:'
      && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]');
    if ((parsed.protocol !== 'https:' && !localHttp)
      || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) {
      return '';
    }
    return parsed.origin;
  } catch {
    return '';
  }
}

function getUrls(env: Env) {
  return {
    apiBaseUrl: originOf(env.FRESHERFLOW_API_URL),
    mcpPublicUrl: originOf(env.MCP_PUBLIC_URL),
    siteUrl: originOf(env.PUBLIC_SITE_URL),
  };
}

function configurationError(): Response {
  logger.error('MCP public origins are missing or invalid');
  return jsonResponse({ error: 'MCP is not configured' }, 500);
}

/**
 * OpenAI Apps domain verification. ChatGPT fetches this exact token from the
 * MCP host during submission. The portal issues a new token per submission, so
 * it is deploy-configurable rather than hardcoded. 404 when unset so the route
 * is simply absent until the secret is added.
 */
function openaiAppsChallenge(env: Env): Response {
  const token = (env.OPENAI_APPS_CHALLENGE_TOKEN ?? '').trim();
  if (!token) return new Response(null, { status: 404 });
  return new Response(token, {
    status: 200,
    headers: {
      ...MCP_CORS_HEADERS,
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * The bare origin, for a human who opened it in a browser.
 *
 * The bare MCP origin is the most common thing to paste into an AI client,
 * and a bare 404 reads as "this server is broken". The transport
 * accepts that origin as an MCP endpoint too (see `isMcpPath`), so the same
 * URL works for a client; this page answers the browser with the exact URL to
 * use and where the setup guide lives.
 */
function landingPage(env: Env): Response {
  const { mcpPublicUrl, siteUrl } = getUrls(env);
  const endpoint = mcpPublicUrl ? `${mcpPublicUrl}/mcp` : '/mcp';
  const docs = siteUrl ? `${siteUrl}/docs/mcp` : '/docs/mcp';
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>FresherFlow MCP server</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; font: 16px/1.6 ui-sans-serif, system-ui, sans-serif; background: Canvas; color: CanvasText; }
  main { width: min(34rem, calc(100% - 3rem)); padding: 2rem 0; }
  h1 { font-size: 1.25rem; margin: 0 0 .25rem; }
  p { margin: 0 0 1rem; }
  code { font: 600 .95rem/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; overflow-wrap: anywhere; }
  pre { margin: 0 0 1rem; padding: .85rem 1rem; border: 1px solid color-mix(in srgb, CanvasText 18%, transparent); border-radius: .5rem; }
  a { color: inherit; }
  .muted { opacity: .7; font-size: .9rem; }
</style>
</head>
<body>
<main>
  <h1>FresherFlow MCP server</h1>
  <p>This address is the MCP endpoint, not a website. Point your AI client at:</p>
  <pre><code>${escapeHtml(endpoint)}</code></pre>
  <p><a href="${escapeHtml(docs)}">Setup guide</a></p>
  <p class="muted">FresherFlow jobs and walk-in opportunities, read and written over MCP with your own account.</p>
</main>
</body>
</html>`;
  return new Response(html, {
    status: 200,
    headers: { ...MCP_CORS_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

/**
 * The 401 that tells an MCP client where to send the user to sign in.
 *
 * The metadata is served by this Worker, not by the API: RFC 9728 puts the
 * protected-resource document on the resource server, and pointing at the API
 * means discovery fails whenever the API's own origin config is incomplete.
 */
function unauthorized(env: Env, message: string): Response {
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

// Protected-resource metadata, served on the MCP host so a client that starts
// here finds it. Only the resource document is ours: an authorization-server
// document served from this origin would have to declare `issuer` as this host,
// and RFC 8414 §3.3 makes any other value a hard failure (opencode rejects the
// connection with "Issuer mismatch"). The API publishes that document at its
// own origin, `authorization_servers` below points clients there, and a client
// that asks this origin for it anyway is redirected there
// (`oauthAsDiscoveryRedirect`).
function oauthProtectedResourceResponse(env: Env): Response {
  const { apiBaseUrl, mcpPublicUrl, siteUrl } = getUrls(env);
  if (!apiBaseUrl || !mcpPublicUrl || !siteUrl) return configurationError();
  return jsonResponse({
    resource: `${mcpPublicUrl}/mcp`,
    authorization_servers: [apiBaseUrl],
    scopes_supported: ['mcp'],
    bearer_methods_supported: ['header'],
    resource_documentation: `${siteUrl}/account?tab=connected`,
  });
}

/**
 * Same-origin authorization-server discovery: 307 to the API's own URL.
 *
 * A client that looks for `/.well-known/oauth-authorization-server` or
 * `/.well-known/openid-configuration` on this origin must not get a 404 —
 * a client stuck on discovery retries the401 forever instead of ever
 * signing in. The document is never copied here: the API owns it and the
 * `issuer` inside it, and a copy served from this origin would have to
 * declare this host as issuer, which RFC 8414 §3.3 rejects. After the
 * redirect the effective URL is the API's well-known URL — exactly where
 * the API serves the document — so issuer and metadata URL agree by
 * construction, and there is no second copy to drift.
 *
 * Runs before the config check, like the resource document. Without an API
 * URL there is nothing to redirect to, so the misconfiguration is reported
 * as 500 — the endpoint exists, the deployment is broken — never 404.
 */
function oauthAsDiscoveryRedirect(env: Env, pathname: string): Response {
  const { apiBaseUrl } = getUrls(env);
  if (!apiBaseUrl) {
    logger.error('FRESHERFLOW_API_URL is not configured');
    return jsonResponse({ error: 'MCP is not configured' }, 500);
  }
  // A client may ask for the document under the resource path
  // (`/mcp/.well-known/…`). The API serves it at its origin root only, so
  // forward the well-known path rather than the prefixed one the API does not
  // have — a 404 there leaves discovery stuck and the client never signs in.
  const apiPath = pathname.startsWith('/mcp/') ? pathname.slice('/mcp'.length) : pathname;
  return new Response(null, {
    status: 307,
    headers: { ...MCP_CORS_HEADERS, Location: `${apiBaseUrl}${apiPath}` },
  });
}

const handler: ExportedHandler<Env> = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    const isPublicMcpPath = url.pathname === '/mcp/public';
    const isRootPath = url.pathname === '/';
    // The bare origin is the same endpoint as /mcp. Clients that are given
    // The bare MCP origin (no path) POSTs here; before this alias they
    // got a 404 and the connection looked broken, even though /mcp worked.
    const isMcpPath = url.pathname === '/mcp' || url.pathname === '/mcp/' || isPublicMcpPath || isRootPath;

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: MCP_CORS_HEADERS });
    }

    // A browser opening the bare host gets the connect instructions instead of
    // a 405. MCP clients POST here, so they never hit this branch.
    if (isRootPath && request.method === 'GET') {
      return landingPage(env);
    }

    if (isMcpPath && request.method === 'GET') {
      // ChatGPT probes the endpoint with GET + Accept: text/event-stream before
      // deciding which transport to use. A 405 here made the connector fail
      // ("MCP SSE probe returned 405"). Answer with a valid, immediately closed
      // SSE stream. This server is stateless and publishes no server-initiated
      // messages, so there is nothing to keep the stream open for. POST still
      // carries every MCP request; see the guard below.
      if (!isPublicMcpPath && !bearerFromHeaders(request.headers)) {
        return unauthorized(
          env,
          'Sign in to FresherFlow to access account tools. Connect the server again and approve access.',
        );
      }
      return new Response(': fresherflow stateless stream\n\n', {
        status: 200,
        headers: {
          ...MCP_CORS_HEADERS,
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
        },
      });
    }

    if (isMcpPath && request.method !== 'POST') {
      return new Response(null, {
        status: 405,
        headers: { ...MCP_CORS_HEADERS, Allow: 'POST, OPTIONS' },
      });
    }

    // Both the bare and the path-suffixed metadata URLs are valid for a resource
    // served at /mcp.
    if (url.pathname.startsWith('/.well-known/oauth-protected-resource')) {
      return oauthProtectedResourceResponse(env);
    }
    // OAuth discovery endpoints: ChatGPT may request these under /mcp/ or at the bare origin. Redirect both to the API so the issuer and metadata URL agree by construction.
    // ChatGPT may request discovery endpoints at /mcp/.well-known/* (server root)
    // or /.well-known/* (bare origin). Check both before the 405 gate.
    if (url.pathname.startsWith('/.well-known/oauth-authorization-server')
        || url.pathname.startsWith('/mcp/.well-known/oauth-authorization-server')
        || url.pathname.startsWith('/.well-known/openid-configuration')
        || url.pathname.startsWith('/mcp/.well-known/openid-configuration')) {
      return oauthAsDiscoveryRedirect(env, url.pathname);
    }
    if (url.pathname === '/.well-known/openai-apps-challenge' && request.method === 'GET') {
      return openaiAppsChallenge(env);
    }
    if (url.pathname === '/health') {
      return jsonResponse({ ok: true, service: 'fresherflow-mcp' });
    }
    if (!isMcpPath) {
      return jsonResponse({ error: 'Not Found' }, 404);
    }

    const { apiBaseUrl, mcpPublicUrl, siteUrl } = getUrls(env);
    if (!apiBaseUrl || !mcpPublicUrl || !siteUrl) return configurationError();
    setApiBaseUrl(apiBaseUrl);

    // The SDK consumes the request body. Keep a clone so rate-limit and upstream
    // failures can echo the real JSON-RPC id; id:null makes clients fail the
    // whole connection instead of just the one call that hit the 429.
    const errorRequestBody = request.clone();

    const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
    if (!checkRateLimit(ip)) {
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

    const token = bearerFromHeaders(request.headers);
    if (!token && !isPublicMcpPath) {
      return unauthorized(
        env,
        'Sign in to FresherFlow to access account tools. Connect the server again and approve access.',
      );
    }

    try {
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
          env.FF_DEMO_WALKINS === 'true' ? DEMO_WALKINS : undefined,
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
      return token ? await runWithAccessToken(token, run) : await run();
    } catch (error) {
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
  },
};

export default handler;

