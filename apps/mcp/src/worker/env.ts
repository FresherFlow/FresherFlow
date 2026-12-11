import { validatePlainOrigin } from '../http/origin.js';

/**
 * Worker bindings and public origins (module: env).
 * Seam: callers pass the raw Worker env in; the origin normalisation and
 * the blank-means-unconfigured rule stay behind this interface.
 */

export interface WorkerEnv {
  FRESHERFLOW_API_URL: string;
  PUBLIC_SITE_URL: string;
  MCP_PUBLIC_URL: string;
  PUBLIC_FEED_BASE_URL?: string;
  // Local-only demo switch. Never set in a deployed Worker.
  FF_DEMO_WALKINS?: string;
  // OpenAI Apps domain-verification token, issued per submission in the portal.
  OPENAI_APPS_CHALLENGE_TOKEN?: string;
}

/**
 * An origin, never a path.
 *
 * OAuth clients compare the issuer and the advertised endpoints exactly. A
 * trailing slash or a stray path here makes the discovery documents disagree
 * with the API's, and the connector re-authorizes in a loop instead of failing
 * once with a clear reason.
 */
export function originOf(value: string | undefined): string {
  const raw = (value ?? '').trim();
  if (!raw) return '';
  const result = validatePlainOrigin(raw);
  return result.ok ? result.url.origin : '';
}

export function getUrls(env: WorkerEnv) {
  return {
    apiBaseUrl: originOf(env.FRESHERFLOW_API_URL),
    mcpPublicUrl: originOf(env.MCP_PUBLIC_URL),
    siteUrl: originOf(env.PUBLIC_SITE_URL),
  };
}
