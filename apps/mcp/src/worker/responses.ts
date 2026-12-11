import { logger } from '../logger.js';

/**
 * Shared HTTP response shapes (module: responses).
 * Seam: the CORS header set, JSON body shape, JSON-RPC id echo, and the
 * SDK-response CORS pass-through live here so worker.ts, discovery.ts and
 * errors.ts cannot drift on any of them.
 */

export const MCP_CORS_HEADERS = {
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization, mcp-session-id, MCP-Protocol-Version, Mcp-Method, Mcp-Name',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': 'mcp-session-id, WWW-Authenticate',
  'Access-Control-Max-Age': '86400',
} as const;

export function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...MCP_CORS_HEADERS, 'Content-Type': 'application/json', ...extraHeaders },
  });
}

/** Read the JSON-RPC id from a cloned request so an error can echo it. */
export async function jsonRpcId(request: Request): Promise<string | number | null> {
  try {
    const body = await request.json() as { id?: unknown };
    return typeof body?.id === 'string' || typeof body?.id === 'number' ? body.id : null;
  } catch {
    return null;
  }
}

/** The SDK owns the transport response; add the CORS headers browsers need. */
export function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(MCP_CORS_HEADERS)) headers.set(key, value);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function configurationError(): Response {
  logger.error('MCP public origins are missing or invalid');
  return jsonResponse({ error: 'MCP is not configured' }, 500);
}
