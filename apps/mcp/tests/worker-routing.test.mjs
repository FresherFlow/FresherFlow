import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

const {
  decideWorkerRoute,
  isMcpPathname,
  isPublicMcpPathname,
} = await loadModule('worker/routing.ts', 'src');

// Characterization oracle: the inline routing chain in src/worker.ts before
// this extraction, in order:
//   1. method === 'OPTIONS'                    -> 204 short-circuit (any path)
//   2. isRootPath ('/') && method === 'GET'    -> landing page
//   3. isMcpPath && method === 'GET'           -> SSE probe stream
//        isMcpPath = '/mcp' | '/mcp/' | '/mcp/public' | '/'
//        bearer required unless isPublicMcpPath ('/mcp/public') [handler]
//   4. isMcpPath && method !== 'POST'          -> 405 (Allow: POST, OPTIONS)
//   5. pathname startsWith '/.well-known/oauth-protected-resource' -> metadata
//   6. pathname startsWith any AS-discovery prefix (bare or /mcp-prefixed
//      oauth-authorization-server / openid-configuration) -> 307 redirect
//   7. pathname === '/.well-known/openai-apps-challenge' && GET -> challenge
//   8. pathname === '/health'                  -> 200 { ok: true, ... }
//   9. !isMcpPath                              -> 404 { error: 'Not Found' }
//  10. otherwise (POST to an MCP path)         -> MCP dispatch
//        bearer required unless isPublicMcpPath [handler]
// Query strings never reach the decision: the handler passes
// new URL(request.url).pathname, which excludes the query. Method and
// pathname comparisons are exact and case-sensitive, as implemented.
// Expected kinds/flags below are independent literals from that chain.

const decision = (method, pathname) => decideWorkerRoute({ method, pathname });
const kind = (method, pathname) => decision(method, pathname).kind;

// --- Path predicates: exact matches, as implemented -------------------------

test('isPublicMcpPathname: only the exact /mcp/public pathname is public', () => {
  assert.equal(isPublicMcpPathname('/mcp/public'), true);
  assert.equal(isPublicMcpPathname('/mcp/public/'), false);
  assert.equal(isPublicMcpPathname('/mcp'), false);
  assert.equal(isPublicMcpPathname('/'), false);
  assert.equal(isPublicMcpPathname('/MCP/PUBLIC'), false);
  assert.equal(isPublicMcpPathname(''), false);
});

test('isMcpPathname: /mcp, /mcp/, /mcp/public and the bare root are MCP paths', () => {
  assert.equal(isMcpPathname('/mcp'), true);
  assert.equal(isMcpPathname('/mcp/'), true);
  assert.equal(isMcpPathname('/mcp/public'), true);
  assert.equal(isMcpPathname('/'), true);
  assert.equal(isMcpPathname('/mcp/public/'), false);
  assert.equal(isMcpPathname('/mcp//'), false);
  assert.equal(isMcpPathname('/mcp/unknown'), false);
  assert.equal(isMcpPathname('/health'), false);
  assert.equal(isMcpPathname(''), false);
});

// --- 1. OPTIONS short-circuit (any path, before every other gate) -----------

test('OPTIONS: short-circuits every path class, including MCP, root and discovery', () => {
  assert.equal(kind('OPTIONS', '/'), 'options');
  assert.equal(kind('OPTIONS', '/mcp'), 'options');
  assert.equal(kind('OPTIONS', '/mcp/public'), 'options');
  assert.equal(kind('OPTIONS', '/unknown'), 'options');
  assert.equal(kind('OPTIONS', '/health'), 'options');
  assert.equal(kind('OPTIONS', '/.well-known/oauth-protected-resource'), 'options');
  assert.equal(kind('OPTIONS', '/.well-known/openid-configuration'), 'options');
  assert.equal(kind('OPTIONS', '/.well-known/openai-apps-challenge'), 'options');
});

// --- 2. Root landing page (GET / only) --------------------------------------

test('landing: GET on the bare root only; root flags mark it as an MCP path', () => {
  assert.deepEqual(decision('GET', '/'), {
    kind: 'landing',
    isMcpPath: true,
    isPublicMcpPath: false,
    isRootPath: true,
  });
});

test('landing: other methods on / are not landing (POST dispatches, others 405)', () => {
  assert.equal(kind('POST', '/'), 'mcp-dispatch');
  assert.equal(kind('PUT', '/'), 'method-not-allowed');
  assert.equal(kind('DELETE', '/'), 'method-not-allowed');
  assert.equal(kind('HEAD', '/'), 'method-not-allowed');
});

// --- 3. MCP GET SSE probe ----------------------------------------------------

test('mcp-get-sse-probe: GET on /mcp and /mcp/ (requires a bearer in the handler)', () => {
  assert.deepEqual(decision('GET', '/mcp'), {
    kind: 'mcp-get-sse-probe',
    isMcpPath: true,
    isPublicMcpPath: false,
    isRootPath: false,
  });
  assert.equal(kind('GET', '/mcp/'), 'mcp-get-sse-probe');
});

test('mcp-get-sse-probe: GET on /mcp/public is flagged public (bearer-exempt)', () => {
  assert.deepEqual(decision('GET', '/mcp/public'), {
    kind: 'mcp-get-sse-probe',
    isMcpPath: true,
    isPublicMcpPath: true,
    isRootPath: false,
  });
});

// --- 4. Method gate on MCP paths -> 405 -------------------------------------

test('method-not-allowed: non-GET/non-POST/non-OPTIONS methods on MCP paths', () => {
  assert.equal(kind('PUT', '/mcp'), 'method-not-allowed');
  assert.equal(kind('DELETE', '/mcp/'), 'method-not-allowed');
  assert.equal(kind('PATCH', '/mcp/public'), 'method-not-allowed');
  assert.equal(kind('HEAD', '/mcp'), 'method-not-allowed');
});

test('method-not-allowed: the 405 gate applies to MCP paths only, not unknown paths', () => {
  assert.equal(kind('PUT', '/unknown'), 'not-found');
  assert.equal(kind('DELETE', '/mcp/unknown'), 'not-found');
  assert.equal(kind('PUT', '/healthz'), 'not-found');
});

// --- 10. MCP dispatch (POST to an MCP path, last in the chain) ---------------

test('mcp-dispatch: POST to /mcp, /mcp/, / and /mcp/public (public flagged exempt)', () => {
  assert.equal(kind('POST', '/mcp'), 'mcp-dispatch');
  assert.equal(kind('POST', '/mcp/'), 'mcp-dispatch');
  assert.equal(kind('POST', '/'), 'mcp-dispatch');
  assert.deepEqual(decision('POST', '/mcp/public'), {
    kind: 'mcp-dispatch',
    isMcpPath: true,
    isPublicMcpPath: true,
    isRootPath: false,
  });
});

// --- 5. Protected-resource metadata (prefix, any method) ---------------------

test('oauth-protected-resource: prefix match on the bare origin, any method', () => {
  assert.equal(kind('GET', '/.well-known/oauth-protected-resource'), 'oauth-protected-resource');
  assert.equal(kind('POST', '/.well-known/oauth-protected-resource'), 'oauth-protected-resource');
  assert.equal(kind('PUT', '/.well-known/oauth-protected-resource'), 'oauth-protected-resource');
  assert.equal(kind('GET', '/.well-known/oauth-protected-resource/mcp'), 'oauth-protected-resource');
  // Prefix as implemented: a suffix glued to the segment still matches.
  assert.equal(kind('GET', '/.well-known/oauth-protected-resourceXYZ'), 'oauth-protected-resource');
});

test('oauth-protected-resource: no /mcp-prefixed variant (falls through to 404)', () => {
  assert.equal(kind('GET', '/mcp/.well-known/oauth-protected-resource'), 'not-found');
  assert.equal(kind('POST', '/mcp/.well-known/oauth-protected-resource'), 'not-found');
});

// --- 6. AS discovery redirect (prefixes, any method) -------------------------

test('oauth-as-discovery-redirect: bare and /mcp-prefixed prefixes, any method', () => {
  assert.equal(kind('GET', '/.well-known/oauth-authorization-server'), 'oauth-as-discovery-redirect');
  assert.equal(kind('GET', '/.well-known/openid-configuration'), 'oauth-as-discovery-redirect');
  assert.equal(kind('GET', '/mcp/.well-known/oauth-authorization-server'), 'oauth-as-discovery-redirect');
  assert.equal(kind('GET', '/mcp/.well-known/openid-configuration'), 'oauth-as-discovery-redirect');
  assert.equal(kind('POST', '/.well-known/openid-configuration'), 'oauth-as-discovery-redirect');
  assert.equal(kind('DELETE', '/mcp/.well-known/oauth-authorization-server'), 'oauth-as-discovery-redirect');
  // Prefix matches as implemented, not segment-exact.
  assert.equal(kind('GET', '/.well-known/oauth-authorization-server/extra'), 'oauth-as-discovery-redirect');
  assert.equal(kind('GET', '/.well-known/openid-configurationXYZ'), 'oauth-as-discovery-redirect');
});

// --- 7. OpenAI Apps challenge (exact path, GET only) -------------------------

test('openai-apps-challenge: exact path with GET only; other methods fall to 404', () => {
  assert.equal(kind('GET', '/.well-known/openai-apps-challenge'), 'openai-apps-challenge');
  assert.equal(kind('POST', '/.well-known/openai-apps-challenge'), 'not-found');
  assert.equal(kind('PUT', '/.well-known/openai-apps-challenge'), 'not-found');
  assert.equal(kind('GET', '/.well-known/openai-apps-challenge/'), 'not-found');
  assert.equal(kind('GET', '/.well-known/openai-apps-challengeXYZ'), 'not-found');
});

// --- 8. Health (exact path, any method) --------------------------------------

test('health: exact /health answers any method; trailing slash does not match', () => {
  assert.equal(kind('GET', '/health'), 'health');
  assert.equal(kind('POST', '/health'), 'health');
  assert.equal(kind('DELETE', '/health'), 'health');
  assert.equal(kind('GET', '/health/'), 'not-found');
  assert.equal(kind('GET', '/healthz'), 'not-found');
});

// --- 9. Not-found fallthrough -------------------------------------------------

test('not-found: unknown paths for GET and POST, including MCP sub-paths', () => {
  assert.equal(kind('GET', '/unknown'), 'not-found');
  assert.equal(kind('POST', '/unknown'), 'not-found');
  assert.equal(kind('GET', '/mcp/unknown'), 'not-found');
  assert.equal(kind('POST', '/mcp/unknown'), 'not-found');
  assert.deepEqual(decision('GET', '/unknown'), {
    kind: 'not-found',
    isMcpPath: false,
    isPublicMcpPath: false,
    isRootPath: false,
  });
});

// --- Trailing slash / case: exact comparisons as implemented ------------------

test('exact matching: trailing-slash variants and case differences do not alias', () => {
  assert.equal(kind('POST', '/mcp/public/'), 'not-found');
  assert.equal(kind('GET', '/mcp/public/'), 'not-found');
  assert.equal(kind('POST', '/mcp//'), 'not-found');
  assert.equal(kind('GET', '/MCP'), 'not-found');
  assert.equal(kind('GET', '/Mcp/Public'), 'not-found');
  // Methods are compared exactly ('GET'/'POST'/'OPTIONS'); the Fetch API
  // normalizes real request methods to uppercase, so lowercase never matches.
  assert.equal(kind('get', '/mcp'), 'method-not-allowed');
  assert.equal(kind('options', '/unknown'), 'not-found');
  assert.equal(kind('post', '/mcp'), 'method-not-allowed');
});
