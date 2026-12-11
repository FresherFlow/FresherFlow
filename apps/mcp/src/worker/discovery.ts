import { logger } from '../logger.js';
import type { WorkerEnv } from './env.js';
import { getUrls } from './env.js';
import { MCP_CORS_HEADERS, configurationError, jsonResponse } from './responses.js';

/**
 * Pre-MCP HTTP surface (module: discovery): landing page, protected-
 * resource metadata, authorization-server discovery redirect, and the
 * OpenAI Apps domain challenge. None of these dispatch an MCP request.
 */

/**
 * OpenAI Apps domain verification. ChatGPT fetches this exact token from the
 * MCP host during submission. The portal issues a new token per submission, so
 * it is deploy-configurable rather than hardcoded. 404 when unset so the route
 * is simply absent until the secret is added.
 */
export function openaiAppsChallenge(env: WorkerEnv): Response {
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
export function landingPage(env: WorkerEnv): Response {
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

// Protected-resource metadata, served on the MCP host so a client that starts
// here finds it. Only the resource document is ours: an authorization-server
// document served from this origin would have to declare `issuer` as this host,
// and RFC 8414 §3.3 makes any other value a hard failure (opencode rejects the
// connection with "Issuer mismatch"). The API publishes that document at its
// own origin, `authorization_servers` below points clients there, and a client
// that asks this origin for it anyway is redirected there
// (`oauthAsDiscoveryRedirect`).
export function oauthProtectedResourceResponse(env: WorkerEnv): Response {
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
export function oauthAsDiscoveryRedirect(env: WorkerEnv, pathname: string): Response {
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
