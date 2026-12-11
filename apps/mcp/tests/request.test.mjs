import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

// Pure request-building seam extracted from apiFetch in http/client.ts.
// apiFetch keeps fetch execution, logging and error propagation; these
// helpers own only URL joining, auth-header selection and header assembly.
const {
  buildApiUrl,
  bearerAuthorizationHeader,
  defaultApiHeaders,
  buildApiHeaders,
  jsonHeaders,
} = await loadModule('http/request.ts', 'src');

// Integration seam: the same bundle-entry pattern the lookup/profile tests
// use, so setApiBaseUrl / runWithAccessToken share module state with
// apiFetch and findWalkins inside one bundle.
const {
  setApiBaseUrl,
  apiFetch,
  jsonHeaders: clientJsonHeaders,
  ApiHttpError,
  runWithAccessToken,
  findWalkins,
  setDemoWalkins,
} = await loadModule('tests/helpers/client-entry.ts', '.');

setApiBaseUrl('https://api.example.com');

const NOT_CONFIGURED = 'FresherFlow API URL is not configured';
const ORIGIN_MESSAGE = 'FresherFlow API requests must stay on the configured origin';
const NO_TOKEN_MESSAGE =
  'FresherFlow tools need a signed-in account. Ask the user to connect FresherFlow ' +
  'and sign in, then retry.';

const isErrorWith = (message, extra = {}) => (error) =>
  error instanceof Error &&
  error.message === message &&
  Object.entries(extra).every(([key, value]) => error[key] === value);

// ---------------------------------------------------------------- buildApiUrl

test('buildApiUrl joins a plain path onto a base without a trailing slash', () => {
  const url = buildApiUrl('https://api.example.com', '/api/profile');
  assert.equal(url.href, 'https://api.example.com/api/profile');
  assert.equal(url.origin, 'https://api.example.com');
});

test('buildApiUrl preserves a query suffix carried in the path', () => {
  const url = buildApiUrl(
    'https://api.example.com',
    '/api/internal/mcp/walkins?city=Hyderabad&page=1',
  );
  assert.equal(url.href, 'https://api.example.com/api/internal/mcp/walkins?city=Hyderabad&page=1');
});

test('buildApiUrl preserves the configured scheme and port', () => {
  const url = buildApiUrl('http://localhost:8787', '/api/profile');
  assert.equal(url.href, 'http://localhost:8787/api/profile');
});

test('buildApiUrl rejects an unconfigured base', () => {
  assert.throws(() => buildApiUrl('', '/api/profile'), isErrorWith(NOT_CONFIGURED));
  assert.throws(() => buildApiUrl(undefined, '/api/profile'), isErrorWith(NOT_CONFIGURED));
});

test('buildApiUrl rejects a base with a trailing slash, exactly as the verbatim origin check does', () => {
  // setApiBaseUrl normalises the stored base to URL origin (never a trailing
  // slash), so this shape is unreachable through apiFetch; the pure helper
  // keeps the original url.origin !== apiBaseUrl comparison byte for byte.
  assert.throws(
    () => buildApiUrl('https://api.example.com/', '/api/profile'),
    isErrorWith(ORIGIN_MESSAGE),
  );
});

test('buildApiUrl rejects a path without a leading slash', () => {
  assert.throws(
    () => buildApiUrl('https://api.example.com', 'api/profile'),
    isErrorWith(ORIGIN_MESSAGE),
  );
});

test('buildApiUrl rejects an absolute same-origin URL as a path', () => {
  assert.throws(
    () => buildApiUrl('https://api.example.com', 'https://api.example.com/api/profile'),
    isErrorWith(ORIGIN_MESSAGE),
  );
});

test('buildApiUrl rejects a cross-origin absolute URL as a path', () => {
  assert.throws(
    () => buildApiUrl('https://api.example.com', 'https://evil.example/api/profile'),
    isErrorWith(ORIGIN_MESSAGE),
  );
});

test('buildApiUrl rejects a protocol-relative cross-origin path via the origin check', () => {
  // Starts with '/', so only the origin comparison can stop it.
  assert.throws(
    () => buildApiUrl('https://api.example.com', '//evil.example/api/profile'),
    isErrorWith(ORIGIN_MESSAGE),
  );
});

// --------------------------------------------------- bearerAuthorizationHeader

test('bearerAuthorizationHeader wraps a present token as a Bearer credential', () => {
  assert.equal(bearerAuthorizationHeader('tok-123'), 'Bearer tok-123');
});

test('bearerAuthorizationHeader rejects a missing token with the signed-in 401', () => {
  // There is no service-key fallback and no anonymous mode in apiFetch:
  // a missing request-scoped token is always this 401.
  for (const missing of [null, undefined, '']) {
    assert.throws(
      () => bearerAuthorizationHeader(missing),
      isErrorWith(NO_TOKEN_MESSAGE, { name: 'ApiHttpError', status: 401 }),
      String(missing),
    );
  }
});

// ------------------------------------------------------------ defaultApiHeaders

test('defaultApiHeaders is the anonymous header set, with no Authorization', () => {
  assert.deepEqual(defaultApiHeaders(), {
    Accept: 'application/json',
    'X-Requested-From': 'fresherflow-client',
  });
});

test('defaultApiHeaders returns a fresh object on every call', () => {
  const first = defaultApiHeaders();
  first.Accept = 'mutated';
  assert.equal(defaultApiHeaders().Accept, 'application/json');
});

// ------------------------------------------------------------------ jsonHeaders

test('jsonHeaders carries only the JSON content type', () => {
  assert.deepEqual(jsonHeaders(), { 'Content-Type': 'application/json' });
  const first = jsonHeaders();
  first['Content-Type'] = 'text/plain';
  assert.deepEqual(jsonHeaders(), { 'Content-Type': 'application/json' });
});

// ---------------------------------------------------------------- buildApiHeaders

test('buildApiHeaders starts from the defaults and adds the bearer token', () => {
  assert.deepEqual(buildApiHeaders('tok-123'), {
    Accept: 'application/json',
    'X-Requested-From': 'fresherflow-client',
    Authorization: 'Bearer tok-123',
  });
});

test('buildApiHeaders merges caller headers over the defaults', () => {
  assert.deepEqual(buildApiHeaders('tok-123', jsonHeaders()), {
    Accept: 'application/json',
    'X-Requested-From': 'fresherflow-client',
    Authorization: 'Bearer tok-123',
    'Content-Type': 'application/json',
  });
});

test('buildApiHeaders lets caller headers override the defaults', () => {
  const headers = buildApiHeaders('tok-123', { Accept: 'text/plain', 'X-Requested-From': 'other' });
  assert.equal(headers.Accept, 'text/plain');
  assert.equal(headers['X-Requested-From'], 'other');
  assert.equal(headers.Authorization, 'Bearer tok-123');
});

test('buildApiHeaders lets caller headers override Authorization, as the verbatim merge did', () => {
  const headers = buildApiHeaders('tok-123', { Authorization: 'Bearer override' });
  assert.equal(headers.Authorization, 'Bearer override');
});

test('buildApiHeaders treats null caller headers like omitted ones', () => {
  assert.deepEqual(buildApiHeaders('tok-123', null), buildApiHeaders('tok-123', undefined));
});

test('buildApiHeaders rejects a missing token before any caller-header merge', () => {
  // A caller-supplied Authorization cannot rescue a missing request token:
  // the credential check ran first in apiFetch and still runs first here.
  assert.throws(
    () => buildApiHeaders(null, { Authorization: 'Bearer caller-supplied' }),
    isErrorWith(NO_TOKEN_MESSAGE, { name: 'ApiHttpError', status: 401 }),
  );
  assert.throws(() => buildApiHeaders('', jsonHeaders()), isErrorWith(NO_TOKEN_MESSAGE));
});

test('buildApiHeaders does not mutate the caller headers object', () => {
  const caller = { Accept: 'text/plain' };
  buildApiHeaders('tok-123', caller);
  assert.deepEqual(caller, { Accept: 'text/plain' });
});

// ---------------------------------------------------- apiFetch delegation (integration)

function stubFetchCapture(status, body) {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  };
  return { calls, restore: () => { globalThis.fetch = originalFetch; } };
}

test('apiFetch sends the built URL, bearer headers and a manual redirect', async () => {
  const { calls, restore } = stubFetchCapture(200, { ok: true });
  try {
    const result = await runWithAccessToken('tok-1', () =>
      apiFetch('/api/profile?x=1', {
        method: 'POST',
        headers: clientJsonHeaders(),
        body: '{}',
      }),
    );
    assert.deepEqual(result, { ok: true });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.example.com/api/profile?x=1');
    assert.equal(calls[0].init.method, 'POST');
    assert.equal(calls[0].init.redirect, 'manual');
    assert.ok(calls[0].init.signal instanceof AbortSignal);
    assert.deepEqual(calls[0].init.headers, {
      Accept: 'application/json',
      'X-Requested-From': 'fresherflow-client',
      Authorization: 'Bearer tok-1',
      'Content-Type': 'application/json',
    });
  } finally {
    restore();
  }
});

test('apiFetch without a request token answers the signed-in 401 and never fetches', async () => {
  const { calls, restore } = stubFetchCapture(200, { ok: true });
  try {
    await assert.rejects(
      () => apiFetch('/api/profile'),
      (error) =>
        error instanceof ApiHttpError &&
        error.status === 401 &&
        error.message === NO_TOKEN_MESSAGE,
    );
    assert.equal(calls.length, 0);
  } finally {
    restore();
  }
});

test('apiFetch validates the URL before the token check, as before', async () => {
  const { calls, restore } = stubFetchCapture(200, { ok: true });
  try {
    await assert.rejects(() => apiFetch('api/profile'), isErrorWith(ORIGIN_MESSAGE));
    assert.equal(calls.length, 0);
  } finally {
    restore();
  }
});

test('apiFetch refuses a cross-origin absolute path even with a token', async () => {
  const { calls, restore } = stubFetchCapture(200, { ok: true });
  try {
    await assert.rejects(
      () => runWithAccessToken('tok-1', () => apiFetch('https://evil.example/api/profile')),
      isErrorWith(ORIGIN_MESSAGE),
    );
    assert.equal(calls.length, 0);
  } finally {
    restore();
  }
});

// ------------------------------------------- walkins anonymous branch (integration)

test('findWalkins anonymous branch sends the default headers with no Authorization', async () => {
  setDemoWalkins(null);
  const { calls, restore } = stubFetchCapture(200, {
    walkins: [],
    total: 0,
    page: 1,
    limit: 5,
    hasMore: false,
  });
  try {
    const result = await findWalkins({ city: 'Hyderabad', limit: 5 }, null);
    assert.equal(result.total, 0);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.example.com/api/public/walkins?city=Hyderabad&limit=5');
    assert.equal(calls[0].init.redirect, 'manual');
    assert.deepEqual(calls[0].init.headers, {
      Accept: 'application/json',
      'X-Requested-From': 'fresherflow-client',
    });
  } finally {
    restore();
  }
});

test('findWalkins anonymous branch stays 200-only', async () => {
  setDemoWalkins(null);
  const { restore } = stubFetchCapture(201, { walkins: [], total: 0 });
  try {
    await assert.rejects(
      () => findWalkins({ city: 'Hyderabad' }, null),
      (error) => error instanceof ApiHttpError && error.status === 201,
    );
  } finally {
    restore();
  }
});
