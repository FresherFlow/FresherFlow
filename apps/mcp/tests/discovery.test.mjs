import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

// Pre-MCP HTTP surface (worker/discovery.ts): landing page, protected-
// resource metadata, authorization-server discovery redirect, and the
// OpenAI Apps domain challenge. Routing (worker/routing.ts) decides which
// requests reach these builders; these tests pin the builders themselves
// at their seam: plain functions of (env) / (env, pathname) returning
// Response objects. No Request, fetch, or Worker globals are read, so the
// loadModule entry pattern used by worker-routing/token-context applies
// unchanged.
//
// Env seam: every URL input passes through getUrls/originOf (worker/env.ts),
// which trims, validatePlainOrigin-checks (https anywhere, http on loopback
// only; no credentials, non-root path, query or fragment), and returns
// URL.origin or ''. Expected values below are independent literals from
// that contract plus each builder's own template, read from the source —
// not recomputed with the same helpers.
//
// Routing feeds oauthAsDiscoveryRedirect only bare or /mcp/.well-known
// pathnames (see worker-routing.test.mjs); tests below that pass other
// pathnames pin the builder seam itself. CORS literals are the
// MCP_CORS_HEADERS values in worker/responses.ts, typed out here so a
// drift there fails these tests.
const {
  landingPage,
  oauthProtectedResourceResponse,
  oauthAsDiscoveryRedirect,
  openaiAppsChallenge,
} = await loadModule('worker/discovery.ts', 'src');

const CORS = {
  'access-control-allow-headers': 'Content-Type, Accept, Authorization, mcp-session-id, MCP-Protocol-Version, Mcp-Method, Mcp-Name',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-origin': '*',
  'access-control-expose-headers': 'mcp-session-id, WWW-Authenticate',
  'access-control-max-age': '86400',
};

function assertCors(res) {
  for (const [name, value] of Object.entries(CORS)) {
    assert.equal(res.headers.get(name), value, name);
  }
}

const FULL_ENV = {
  FRESHERFLOW_API_URL: 'https://api.example.test',
  PUBLIC_SITE_URL: 'https://fresherflow.example.test',
  MCP_PUBLIC_URL: 'https://mcp.example.test',
};
const EMPTY_ENV = { FRESHERFLOW_API_URL: '', PUBLIC_SITE_URL: '', MCP_PUBLIC_URL: '' };
const envWith = (overrides) => ({ ...FULL_ENV, ...overrides });

// ------------------------------------------------------------- landingPage

test('landingPage: valid origins render absolute endpoint and docs links', async () => {
  const res = landingPage(FULL_ENV);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assertCors(res);
  const body = await res.text();
  assert.ok(body.startsWith('<!doctype html>'));
  assert.ok(body.includes('<title>FresherFlow MCP server</title>'));
  assert.ok(body.includes('<h1>FresherFlow MCP server</h1>'));
  assert.ok(body.includes('Point your AI client at:'));
  assert.ok(body.includes('<pre><code>https://mcp.example.test/mcp</code></pre>'));
  assert.ok(body.includes('<a href="https://fresherflow.example.test/docs/mcp">Setup guide</a>'));
  assert.ok(body.includes('FresherFlow jobs and walk-in opportunities, read and written over MCP with your own account.'));
});

test('landingPage: empty-string origins fall back to relative /mcp and /docs/mcp, still 200', async () => {
  const res = landingPage(EMPTY_ENV);
  assert.equal(res.status, 200);
  const body = await res.text();
  assert.ok(body.includes('<pre><code>/mcp</code></pre>'));
  assert.ok(body.includes('<a href="/docs/mcp">Setup guide</a>'));
});

test('landingPage: missing or undefined env keys behave as unconfigured', async () => {
  for (const env of [{}, { FRESHERFLOW_API_URL: undefined, PUBLIC_SITE_URL: undefined, MCP_PUBLIC_URL: undefined }]) {
    const res = landingPage(env);
    assert.equal(res.status, 200);
    const body = await res.text();
    assert.ok(body.includes('<pre><code>/mcp</code></pre>'));
    assert.ok(body.includes('<a href="/docs/mcp">Setup guide</a>'));
  }
});

test('landingPage: trailing slashes and surrounding whitespace normalize to the bare origin', async () => {
  const body = await landingPage(envWith({
    FRESHERFLOW_API_URL: ' https://api.example.test/ ',
    PUBLIC_SITE_URL: 'https://fresherflow.example.test/',
    MCP_PUBLIC_URL: '  https://mcp.example.test/  ',
  })).text();
  // Exact literals: a double slash (https://mcp.example.test//mcp) fails here.
  assert.ok(body.includes('<pre><code>https://mcp.example.test/mcp</code></pre>'));
  assert.ok(body.includes('<a href="https://fresherflow.example.test/docs/mcp">Setup guide</a>'));
});

test('landingPage: site-only env keeps a relative endpoint with absolute docs', async () => {
  const body = await landingPage(envWith({ MCP_PUBLIC_URL: '' })).text();
  assert.ok(body.includes('<pre><code>/mcp</code></pre>'));
  assert.ok(body.includes('<a href="https://fresherflow.example.test/docs/mcp">Setup guide</a>'));
});

test('landingPage: mcp-only env keeps an absolute endpoint with relative docs', async () => {
  const body = await landingPage(envWith({ PUBLIC_SITE_URL: '' })).text();
  assert.ok(body.includes('<pre><code>https://mcp.example.test/mcp</code></pre>'));
  assert.ok(body.includes('<a href="/docs/mcp">Setup guide</a>'));
});

test('landingPage: the API URL never appears on the landing page', async () => {
  const body = await landingPage({ FRESHERFLOW_API_URL: 'https://api.example.test', PUBLIC_SITE_URL: '', MCP_PUBLIC_URL: '' }).text();
  assert.ok(body.includes('<pre><code>/mcp</code></pre>'));
  assert.ok(body.includes('<a href="/docs/mcp">Setup guide</a>'));
  assert.ok(!body.includes('api.example.test'));
});

test('landingPage: plain-http public origins are rejected off loopback', async () => {
  const body = await landingPage({
    FRESHERFLOW_API_URL: 'http://api.example.test',
    PUBLIC_SITE_URL: 'http://site.example.test',
    MCP_PUBLIC_URL: 'http://mcp.example.test',
  }).text();
  assert.ok(body.includes('<pre><code>/mcp</code></pre>'));
  assert.ok(body.includes('<a href="/docs/mcp">Setup guide</a>'));
});

test('landingPage: http loopback origins with ports are accepted verbatim', async () => {
  const res = landingPage({
    FRESHERFLOW_API_URL: 'http://localhost:8787',
    PUBLIC_SITE_URL: 'http://127.0.0.1:3000',
    MCP_PUBLIC_URL: 'http://localhost:9000',
  });
  assert.equal(res.status, 200);
  const body = await res.text();
  assert.ok(body.includes('<pre><code>http://localhost:9000/mcp</code></pre>'));
  assert.ok(body.includes('<a href="http://127.0.0.1:3000/docs/mcp">Setup guide</a>'));
});

test('landingPage: http IPv6 loopback origins are accepted verbatim', async () => {
  const body = await landingPage({
    FRESHERFLOW_API_URL: '',
    PUBLIC_SITE_URL: 'http://[::1]:3000',
    MCP_PUBLIC_URL: 'http://[::1]:9000',
  }).text();
  assert.ok(body.includes('<pre><code>http://[::1]:9000/mcp</code></pre>'));
  assert.ok(body.includes('<a href="http://[::1]:3000/docs/mcp">Setup guide</a>'));
});

test('landingPage: pathful origins are rejected (origin means origin/root path only)', async () => {
  const body = await landingPage(envWith({
    PUBLIC_SITE_URL: 'https://site.example.test/docs',
    MCP_PUBLIC_URL: 'https://mcp.example.test/mcp',
  })).text();
  assert.ok(body.includes('<pre><code>/mcp</code></pre>'));
  assert.ok(body.includes('<a href="/docs/mcp">Setup guide</a>'));
});

test('landingPage: query, credential, fragment, malformed and non-http(s) origins are rejected', async () => {
  const cases = [
    // Malformed mcp URL; credentialed site URL.
    { FRESHERFLOW_API_URL: '', PUBLIC_SITE_URL: 'https://user:pass@site.example.test', MCP_PUBLIC_URL: 'not a url' },
    // Query-bearing mcp URL; fragment-bearing site URL.
    { FRESHERFLOW_API_URL: '', PUBLIC_SITE_URL: 'https://site.example.test#frag', MCP_PUBLIC_URL: 'https://mcp.example.test?x=1' },
    // Non-http(s) scheme.
    { FRESHERFLOW_API_URL: '', PUBLIC_SITE_URL: 'ftp://site.example.test', MCP_PUBLIC_URL: 'ftp://mcp.example.test' },
  ];
  for (const env of cases) {
    const res = landingPage(env);
    assert.equal(res.status, 200);
    const body = await res.text();
    assert.ok(body.includes('<pre><code>/mcp</code></pre>'), JSON.stringify(env));
    assert.ok(body.includes('<a href="/docs/mcp">Setup guide</a>'), JSON.stringify(env));
  }
});

test('landingPage: uppercase scheme/host and the default :443 port normalize via URL origin', async () => {
  const body = await landingPage(envWith({
    PUBLIC_SITE_URL: 'https://SITE.example.test:443/',
    MCP_PUBLIC_URL: 'HTTPS://MCP.EXAMPLE.TEST:443/',
  })).text();
  assert.ok(body.includes('<pre><code>https://mcp.example.test/mcp</code></pre>'));
  assert.ok(body.includes('<a href="https://site.example.test/docs/mcp">Setup guide</a>'));
});

test('landingPage: non-default ports are preserved in endpoint and docs URLs', async () => {
  const body = await landingPage(envWith({
    PUBLIC_SITE_URL: 'https://site.example.test:8443',
    MCP_PUBLIC_URL: 'https://mcp.example.test:8443',
  })).text();
  assert.ok(body.includes('<pre><code>https://mcp.example.test:8443/mcp</code></pre>'));
  assert.ok(body.includes('<a href="https://site.example.test:8443/docs/mcp">Setup guide</a>'));
});

test('landingPage: whitespace-only origins are unconfigured and the page still answers 200', async () => {
  const res = landingPage({ FRESHERFLOW_API_URL: '   ', PUBLIC_SITE_URL: ' \t ', MCP_PUBLIC_URL: '  ' });
  assert.equal(res.status, 200);
  const body = await res.text();
  assert.ok(body.includes('<pre><code>/mcp</code></pre>'));
  assert.ok(body.includes('<a href="/docs/mcp">Setup guide</a>'));
});

test('landingPage: unicode hostnames are served in punycode (URL origin)', async () => {
  const body = await landingPage(envWith({
    PUBLIC_SITE_URL: 'https://münchen.example.test',
    MCP_PUBLIC_URL: 'https://münchen.example.test',
  })).text();
  assert.ok(body.includes('<pre><code>https://xn--mnchen-3ya.example.test/mcp</code></pre>'));
  assert.ok(body.includes('<a href="https://xn--mnchen-3ya.example.test/docs/mcp">Setup guide</a>'));
});

test('landingPage: trailing-dot and underscore hostnames pass through URL origin verbatim', async () => {
  // Pinned as implemented: originOf returns url.origin untouched, so a
  // trailing dot survives into the advertised URLs (exact-compare clients
  // see a different origin string than the dotless spelling).
  const dotted = await landingPage(envWith({
    PUBLIC_SITE_URL: 'https://site.example.test.',
    MCP_PUBLIC_URL: 'https://mcp.example.test.',
  })).text();
  assert.ok(dotted.includes('<pre><code>https://mcp.example.test./mcp</code></pre>'));
  assert.ok(dotted.includes('<a href="https://site.example.test./docs/mcp">Setup guide</a>'));
  const underscored = await landingPage(envWith({
    PUBLIC_SITE_URL: 'https://my_site.example.test',
    MCP_PUBLIC_URL: 'https://my_mcp.example.test',
  })).text();
  assert.ok(underscored.includes('<pre><code>https://my_mcp.example.test/mcp</code></pre>'));
  assert.ok(underscored.includes('<a href="https://my_site.example.test/docs/mcp">Setup guide</a>'));
});

// ------------------------------------------- oauthProtectedResourceResponse

test('oauthProtectedResourceResponse: valid env publishes the resource document literals', async () => {
  const res = oauthProtectedResourceResponse(FULL_ENV);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/json');
  // As implemented: jsonResponse adds no Cache-Control on this document.
  assert.equal(res.headers.get('cache-control'), null);
  assertCors(res);
  assert.deepEqual(await res.json(), {
    resource: 'https://mcp.example.test/mcp',
    authorization_servers: ['https://api.example.test'],
    scopes_supported: ['mcp'],
    bearer_methods_supported: ['header'],
    resource_documentation: 'https://fresherflow.example.test/account?tab=connected',
  });
});

test('oauthProtectedResourceResponse: trailing slashes and surrounding whitespace normalize away', async () => {
  const res = oauthProtectedResourceResponse({
    FRESHERFLOW_API_URL: 'https://api.example.test/',
    PUBLIC_SITE_URL: '  https://fresherflow.example.test/ ',
    MCP_PUBLIC_URL: 'https://mcp.example.test/',
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    resource: 'https://mcp.example.test/mcp',
    authorization_servers: ['https://api.example.test'],
    scopes_supported: ['mcp'],
    bearer_methods_supported: ['header'],
    resource_documentation: 'https://fresherflow.example.test/account?tab=connected',
  });
});

test('oauthProtectedResourceResponse: origin normalization (loopback port, uppercase host, default port) composes', async () => {
  const res = oauthProtectedResourceResponse({
    FRESHERFLOW_API_URL: 'http://localhost:8787/',
    PUBLIC_SITE_URL: 'https://fresherflow.example.test',
    MCP_PUBLIC_URL: 'https://MCP.example.test:443/',
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    resource: 'https://mcp.example.test/mcp',
    authorization_servers: ['http://localhost:8787'],
    scopes_supported: ['mcp'],
    bearer_methods_supported: ['header'],
    resource_documentation: 'https://fresherflow.example.test/account?tab=connected',
  });
});

test('oauthProtectedResourceResponse: each missing origin alone yields the 500 configuration error', async () => {
  for (const key of ['FRESHERFLOW_API_URL', 'MCP_PUBLIC_URL', 'PUBLIC_SITE_URL']) {
    const res = oauthProtectedResourceResponse(envWith({ [key]: '' }));
    assert.equal(res.status, 500, key);
    assert.equal(res.headers.get('content-type'), 'application/json', key);
    assertCors(res);
    assert.deepEqual(await res.json(), { error: 'MCP is not configured' }, key);
  }
});

test('oauthProtectedResourceResponse: all-missing and individually-invalid origins yield the same 500', async () => {
  const cases = [
    EMPTY_ENV,
    {},
    envWith({ FRESHERFLOW_API_URL: 'https://api.example.test/v1' }),
    envWith({ MCP_PUBLIC_URL: 'http://mcp.example.test' }),
    envWith({ PUBLIC_SITE_URL: 'https://fresherflow.example.test?x=1' }),
    envWith({ FRESHERFLOW_API_URL: '   ' }),
  ];
  for (const env of cases) {
    const res = oauthProtectedResourceResponse(env);
    assert.equal(res.status, 500, JSON.stringify(env));
    assert.deepEqual(await res.json(), { error: 'MCP is not configured' }, JSON.stringify(env));
  }
});

// ------------------------------------------------ oauthAsDiscoveryRedirect

test('oauthAsDiscoveryRedirect: bare discovery paths redirect 307 to the API origin verbatim', async () => {
  const cases = [
    ['/.well-known/oauth-authorization-server', 'https://api.example.test/.well-known/oauth-authorization-server'],
    ['/.well-known/openid-configuration', 'https://api.example.test/.well-known/openid-configuration'],
  ];
  for (const [pathname, location] of cases) {
    const res = oauthAsDiscoveryRedirect(FULL_ENV, pathname);
    assert.equal(res.status, 307, pathname);
    assert.equal(res.headers.get('location'), location, pathname);
    assert.equal(res.headers.get('content-type'), null, pathname);
    assertCors(res);
    assert.equal(await res.text(), '', pathname);
  }
});

test('oauthAsDiscoveryRedirect: /mcp-prefixed discovery paths have the prefix stripped', async () => {
  const cases = [
    ['/mcp/.well-known/oauth-authorization-server', 'https://api.example.test/.well-known/oauth-authorization-server'],
    ['/mcp/.well-known/openid-configuration', 'https://api.example.test/.well-known/openid-configuration'],
  ];
  for (const [pathname, location] of cases) {
    const res = oauthAsDiscoveryRedirect(FULL_ENV, pathname);
    assert.equal(res.status, 307, pathname);
    assert.equal(res.headers.get('location'), location, pathname);
    assert.equal(await res.text(), '', pathname);
  }
});

test('oauthAsDiscoveryRedirect: suffixes after the well-known segment are forwarded verbatim', async () => {
  const cases = [
    ['/mcp/.well-known/openid-configuration/extra', 'https://api.example.test/.well-known/openid-configuration/extra'],
    ['/.well-known/oauth-authorization-serverXYZ', 'https://api.example.test/.well-known/oauth-authorization-serverXYZ'],
    ['/mcp/.well-known/oauth-authorization-serverXYZ', 'https://api.example.test/.well-known/oauth-authorization-serverXYZ'],
  ];
  for (const [pathname, location] of cases) {
    const res = oauthAsDiscoveryRedirect(FULL_ENV, pathname);
    assert.equal(res.status, 307, pathname);
    assert.equal(res.headers.get('location'), location, pathname);
  }
});

test('oauthAsDiscoveryRedirect: only a /mcp/ prefix (slash included, case-sensitive) is stripped', async () => {
  // Builder-seam pins: routing never feeds these pathnames, but the strip
  // rule is startsWith('/mcp/') exactly as implemented.
  const cases = [
    ['/mcp', 'https://api.example.test/mcp'],
    ['/mcpXYZ/.well-known/openid-configuration', 'https://api.example.test/mcpXYZ/.well-known/openid-configuration'],
    ['/MCP/.well-known/openid-configuration', 'https://api.example.test/MCP/.well-known/openid-configuration'],
  ];
  for (const [pathname, location] of cases) {
    const res = oauthAsDiscoveryRedirect(FULL_ENV, pathname);
    assert.equal(res.status, 307, pathname);
    assert.equal(res.headers.get('location'), location, pathname);
  }
});

test('oauthAsDiscoveryRedirect: root and empty pathnames forward to the API origin root', async () => {
  // Builder-seam pins (routing never feeds '/' or '' here): '/mcp/' strips
  // to '/', '/' forwards as '/', '' forwards as the bare origin.
  const cases = [
    ['/', 'https://api.example.test/'],
    ['/mcp/', 'https://api.example.test/'],
    ['', 'https://api.example.test'],
  ];
  for (const [pathname, location] of cases) {
    const res = oauthAsDiscoveryRedirect(FULL_ENV, pathname);
    assert.equal(res.status, 307, JSON.stringify(pathname));
    assert.equal(res.headers.get('location'), location, JSON.stringify(pathname));
  }
});

test('oauthAsDiscoveryRedirect: a missing API URL is a 500 configuration error without a Location', async () => {
  const res = oauthAsDiscoveryRedirect(envWith({ FRESHERFLOW_API_URL: '' }), '/.well-known/openid-configuration');
  assert.equal(res.status, 500);
  assert.equal(res.headers.get('content-type'), 'application/json');
  assert.equal(res.headers.get('location'), null);
  assertCors(res);
  assert.deepEqual(await res.json(), { error: 'MCP is not configured' });
});

test('oauthAsDiscoveryRedirect: only the API URL is read; missing site/mcp origins still redirect', async () => {
  const res = oauthAsDiscoveryRedirect(
    { FRESHERFLOW_API_URL: 'https://api.example.test', PUBLIC_SITE_URL: '', MCP_PUBLIC_URL: '' },
    '/mcp/.well-known/openid-configuration',
  );
  assert.equal(res.status, 307);
  assert.equal(res.headers.get('location'), 'https://api.example.test/.well-known/openid-configuration');
});

test('oauthAsDiscoveryRedirect: invalid API origins (pathful, plain-http, whitespace, malformed) are 500s', async () => {
  for (const apiUrl of ['https://api.example.test/v1', 'http://api.example.test', '   ', 'not a url']) {
    const res = oauthAsDiscoveryRedirect(envWith({ FRESHERFLOW_API_URL: apiUrl }), '/.well-known/oauth-authorization-server');
    assert.equal(res.status, 500, apiUrl);
    assert.equal(res.headers.get('location'), null, apiUrl);
    assert.deepEqual(await res.json(), { error: 'MCP is not configured' }, apiUrl);
  }
});

test('oauthAsDiscoveryRedirect: API origin normalization (trailing slash, loopback, ports, host case)', async () => {
  const cases = [
    ['https://api.example.test/', '/.well-known/openid-configuration', 'https://api.example.test/.well-known/openid-configuration'],
    ['http://localhost:8787/', '/.well-known/oauth-authorization-server', 'http://localhost:8787/.well-known/oauth-authorization-server'],
    ['https://API.example.test:8443', '/.well-known/openid-configuration', 'https://api.example.test:8443/.well-known/openid-configuration'],
    ['https://api.example.test:443/', '/mcp/.well-known/openid-configuration', 'https://api.example.test/.well-known/openid-configuration'],
  ];
  for (const [apiUrl, pathname, location] of cases) {
    const res = oauthAsDiscoveryRedirect(envWith({ FRESHERFLOW_API_URL: apiUrl }), pathname);
    assert.equal(res.status, 307, apiUrl);
    assert.equal(res.headers.get('location'), location, apiUrl);
  }
});

// ------------------------------------------------------ openaiAppsChallenge

test('openaiAppsChallenge: a configured token is served verbatim as no-store text/plain', async () => {
  const res = openaiAppsChallenge({ OPENAI_APPS_CHALLENGE_TOKEN: 'tok-abc-123' });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'text/plain; charset=utf-8');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assertCors(res);
  assert.equal(await res.text(), 'tok-abc-123');
});

test('openaiAppsChallenge: surrounding whitespace is trimmed from the token', async () => {
  for (const padded of ['  tok-abc-123  ', '\ttok-abc-123\n', ' \t tok-abc-123 \n ']) {
    const res = openaiAppsChallenge({ OPENAI_APPS_CHALLENGE_TOKEN: padded });
    assert.equal(res.status, 200, JSON.stringify(padded));
    assert.equal(await res.text(), 'tok-abc-123', JSON.stringify(padded));
  }
});

test('openaiAppsChallenge: internal spaces and markup in the token pass through unescaped', async () => {
  // As implemented: only the trim applies; the body is text/plain, never HTML.
  for (const token of ['tok with spaces', '<script>alert(1)</script>']) {
    const res = openaiAppsChallenge({ OPENAI_APPS_CHALLENGE_TOKEN: token });
    assert.equal(res.status, 200, token);
    assert.equal(res.headers.get('content-type'), 'text/plain; charset=utf-8', token);
    assert.equal(await res.text(), token, token);
  }
});

test('openaiAppsChallenge: missing, empty, or whitespace-only token is a bare 404 with no headers', async () => {
  const cases = [
    {},
    { OPENAI_APPS_CHALLENGE_TOKEN: undefined },
    { OPENAI_APPS_CHALLENGE_TOKEN: '' },
    { OPENAI_APPS_CHALLENGE_TOKEN: '   \t\n ' },
  ];
  for (const env of cases) {
    const res = openaiAppsChallenge(env);
    assert.equal(res.status, 404, JSON.stringify(env));
    assert.equal(await res.text(), '', JSON.stringify(env));
    // As implemented: new Response(null, { status: 404 }) — no CORS, no
    // Content-Type, no Cache-Control on the absent-route response.
    assert.equal(res.headers.get('content-type'), null, JSON.stringify(env));
    assert.equal(res.headers.get('cache-control'), null, JSON.stringify(env));
    assert.equal(res.headers.get('access-control-allow-origin'), null, JSON.stringify(env));
  }
});