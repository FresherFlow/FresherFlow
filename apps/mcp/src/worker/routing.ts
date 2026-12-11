/**
 * Pure routing decisions for the Worker entry (module: routing).
 * decideWorkerRoute maps a request's method + pathname to the response kind
 * worker.ts should produce, reproducing the inline chain that lived in
 * handler.fetch exactly (same order, same exact/prefix matches). It performs
 * no I/O and reads no headers: the bearer checks that guard the SSE probe
 * and MCP dispatch stay in the handler, which reads the isPublicMcpPath
 * exemption flag off the decision. Query strings never reach this module —
 * the handler passes new URL(request.url).pathname, which excludes them.
 * Method and pathname comparisons are exact and case-sensitive, as before.
 */

export interface DecideWorkerRouteInput {
  method: string;
  pathname: string;
}

/** The response the handler produces for a request, in chain order below. */
export type WorkerRouteKind =
  | 'options'
  | 'landing'
  | 'mcp-get-sse-probe'
  | 'method-not-allowed'
  | 'oauth-protected-resource'
  | 'oauth-as-discovery-redirect'
  | 'openai-apps-challenge'
  | 'health'
  | 'not-found'
  | 'mcp-dispatch';

export interface WorkerRouteDecision {
  kind: WorkerRouteKind;
  /** '/mcp', '/mcp/', '/mcp/public' or the bare root '/' (an MCP alias). */
  isMcpPath: boolean;
  /** Exactly '/mcp/public': the only path exempt from the bearer requirement. */
  isPublicMcpPath: boolean;
  /** Exactly '/'. */
  isRootPath: boolean;
}

/** The public MCP endpoint: exact match, so '/mcp/public/' is not public. */
export function isPublicMcpPathname(pathname: string): boolean {
  return pathname === '/mcp/public';
}

/**
 * Any pathname the MCP transport accepts: '/mcp', '/mcp/', '/mcp/public',
 * plus the bare root — clients given the bare origin POST there, and before
 * this alias they got a 404 even though /mcp worked.
 */
export function isMcpPathname(pathname: string): boolean {
  return pathname === '/mcp' || pathname === '/mcp/' || isPublicMcpPathname(pathname) || pathname === '/';
}

/**
 * Decide the route for a request, in the exact order the inline chain in
 * worker.ts applied the gates:
 *
 * 1. OPTIONS short-circuits any path.
 * 2. GET '/' serves the landing page (a browser on the bare host); other
 *    methods on '/' continue down the chain as an MCP path.
 * 3. GET on an MCP path is the SSE probe ChatGPT sends before choosing a
 *    transport; the handler still requires a bearer unless public.
 * 4. Any other non-POST method on an MCP path is a 405. Non-MCP paths are
 *    never 405s — they fall through to their own routes or the 404 below.
 * 5. Protected-resource metadata: prefix match, any method.
 * 6. Authorization-server discovery (bare or /mcp-prefixed): prefix match,
 *    any method, redirected to the API by the discovery module.
 * 7. The OpenAI Apps challenge: exact path, GET only.
 * 8. '/health': exact path, any method.
 * 9. Anything that is not an MCP path is a 404.
 * 10. What remains is a POST to an MCP path: MCP dispatch (the handler still
 *     requires a bearer unless public).
 */
export function decideWorkerRoute(input: DecideWorkerRouteInput): WorkerRouteDecision {
  const { method, pathname } = input;
  const isPublicMcpPath = isPublicMcpPathname(pathname);
  const isRootPath = pathname === '/';
  const isMcpPath = isMcpPathname(pathname);
  const flags = { isMcpPath, isPublicMcpPath, isRootPath };

  if (method === 'OPTIONS') {
    return { kind: 'options', ...flags };
  }

  // A browser opening the bare host gets the connect instructions instead of
  // a 405. MCP clients POST here, so they never hit this branch.
  if (isRootPath && method === 'GET') {
    return { kind: 'landing', ...flags };
  }

  if (isMcpPath && method === 'GET') {
    return { kind: 'mcp-get-sse-probe', ...flags };
  }

  if (isMcpPath && method !== 'POST') {
    return { kind: 'method-not-allowed', ...flags };
  }

  // Both the bare and the path-suffixed metadata URLs are valid for a resource
  // served at /mcp.
  if (pathname.startsWith('/.well-known/oauth-protected-resource')) {
    return { kind: 'oauth-protected-resource', ...flags };
  }
  // OAuth discovery endpoints: ChatGPT may request these under /mcp/ or at the bare origin. Redirect both to the API so the issuer and metadata URL agree by construction.
  // ChatGPT may request discovery endpoints at /mcp/.well-known/* (server root)
  // or /.well-known/* (bare origin). Check both before the 405 gate in the
  // original chain — preserved here by the chain order above (only exact MCP
  // paths reach the 405 gate, and discovery paths are never exact MCP paths).
  if (pathname.startsWith('/.well-known/oauth-authorization-server')
      || pathname.startsWith('/mcp/.well-known/oauth-authorization-server')
      || pathname.startsWith('/.well-known/openid-configuration')
      || pathname.startsWith('/mcp/.well-known/openid-configuration')) {
    return { kind: 'oauth-as-discovery-redirect', ...flags };
  }
  if (pathname === '/.well-known/openai-apps-challenge' && method === 'GET') {
    return { kind: 'openai-apps-challenge', ...flags };
  }
  if (pathname === '/health') {
    return { kind: 'health', ...flags };
  }
  if (!isMcpPath) {
    return { kind: 'not-found', ...flags };
  }

  return { kind: 'mcp-dispatch', ...flags };
}
