import { bearerFromHeaders } from './http/token.js';
import { setApiBaseUrl } from './http/client.js';
import type { WorkerEnv } from './worker/env.js';
import { getUrls } from './worker/env.js';
import { MCP_CORS_HEADERS, configurationError, jsonResponse } from './worker/responses.js';
import {
  landingPage,
  oauthAsDiscoveryRedirect,
  oauthProtectedResourceResponse,
  openaiAppsChallenge,
} from './worker/discovery.js';
import { rateLimitExceededResponse, unauthorized, workerErrorResponse } from './worker/errors.js';
import { checkRateLimit } from './worker/rateLimit.js';
import { dispatchMcpRequest } from './worker/dispatch.js';
import { decideWorkerRoute } from './worker/routing.js';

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

const handler: ExportedHandler<WorkerEnv> = {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    // Pure path/method routing (worker/routing.ts) decides the response kind;
    // this handler produces the responses and owns everything with I/O or
    // auth consequences (rate limiting, bearer checks, config, dispatch).
    const route = decideWorkerRoute({ method: request.method, pathname: url.pathname });
    const isPublicMcpPath = route.isPublicMcpPath;

    switch (route.kind) {
      case 'options':
        return new Response(null, { status: 204, headers: MCP_CORS_HEADERS });
      case 'landing':
        // A browser opening the bare host gets the connect instructions instead of
        // a 405. MCP clients POST here, so they never hit this branch.
        return landingPage(env);
      case 'mcp-get-sse-probe': {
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
      case 'method-not-allowed':
        return new Response(null, {
          status: 405,
          headers: { ...MCP_CORS_HEADERS, Allow: 'POST, OPTIONS' },
        });
      case 'oauth-protected-resource':
        return oauthProtectedResourceResponse(env);
      case 'oauth-as-discovery-redirect':
        return oauthAsDiscoveryRedirect(env, url.pathname);
      case 'openai-apps-challenge':
        return openaiAppsChallenge(env);
      case 'health':
        return jsonResponse({ ok: true, service: 'fresherflow-mcp' });
      case 'not-found':
        return jsonResponse({ error: 'Not Found' }, 404);
      case 'mcp-dispatch':
        break;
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
      return await rateLimitExceededResponse(errorRequestBody);
    }

    const token = bearerFromHeaders(request.headers);
    if (!token && !isPublicMcpPath) {
      return unauthorized(
        env,
        'Sign in to FresherFlow to access account tools. Connect the server again and approve access.',
      );
    }

    try {
      return await dispatchMcpRequest({
        request,
        env,
        token,
        isPublicMcpPath,
        siteUrl,
        mcpPublicUrl,
      });
    } catch (error) {
      return await workerErrorResponse(error, { env, mcpPublicUrl, errorRequestBody });
    }
  },
};

export default handler;
