import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

const {
  ApiHttpError,
  ApiUnavailableError,
  scrubErrorText,
  safeApiErrorFromBody,
  toSafeApiError,
  apiHttpErrorForStatus,
  apiHttpErrorFromResponse,
  parseApiSuccessBody,
  readApiSuccessJson,
} = await loadModule('http/apiResponse.ts', 'src');

// Mirrors the Response fakes used across this suite (job-search, profile-*):
// a real fetch Response carrying a JSON string body.
function jsonResponse(body, status = 200, contentType = 'application/json') {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': contentType },
  });
}

const UNAVAILABLE_MESSAGE = 'Cannot reach the FresherFlow API. Please try again shortly.';
const RECONNECT_MESSAGE =
  "FresherFlow rejected this connection's access token. Disconnect and reconnect " +
  'FresherFlow in your AI client to sign in again.';

test('scrubErrorText replaces windows paths, node_modules paths and stack frames', () => {
  assert.equal(
    scrubErrorText('failed at C:\\Users\\krish\\secret\\file.ts now'),
    'failed at [path] now',
  );
  assert.equal(
    scrubErrorText('boom in /home/user/app/node_modules/pkg/index.js failed'),
    'boom in [path] failed',
  );
  assert.equal(
    scrubErrorText('Boom\n    at foo (/x/y.ts:1:1)\n    at bar (/x/z.ts:2:2)'),
    'Boom',
  );
  assert.equal(
    scrubErrorText('  see https://example.com/path for details  '),
    'see https://example.com/path for details',
  );
});

test('safeApiErrorFromBody reads error.message and appends missing field issues', () => {
  const details = [
    { field: 'title', message: 'Title is required' },
    { field: 'city', message: 'City is required' },
  ];
  const safe = safeApiErrorFromBody(
    400,
    'application/json',
    JSON.stringify({ error: { message: 'Validation failed', details } }),
  );
  assert.equal(
    safe.message,
    'Validation failed\n- title: Title is required\n- city: City is required',
  );
  assert.deepEqual(safe.details, details);
});

test('safeApiErrorFromBody does not re-append a field the message already names', () => {
  const details = [{ field: 'title', message: 'Title is required' }];
  const safe = safeApiErrorFromBody(
    400,
    'application/json',
    JSON.stringify({ error: { message: 'title is missing', details } }),
  );
  assert.equal(safe.message, 'title is missing');
  assert.deepEqual(safe.details, details);
});

test('safeApiErrorFromBody never appends string or field-less detail entries', () => {
  const details = ['plain failure', { message: 'no field here' }, { field: 'title', message: 'Required' }, 42, null];
  const safe = safeApiErrorFromBody(
    400,
    'application/json',
    JSON.stringify({ error: { message: 'Bad request', details } }),
  );
  assert.equal(safe.message, 'Bad request\n- title: Required');
  assert.deepEqual(safe.details, details);
});

test('safeApiErrorFromBody falls back to top-level message/details', () => {
  const safe = safeApiErrorFromBody(
    422,
    'application/json',
    JSON.stringify({ message: 'Top level', details: [{ field: 'city', message: 'Required' }] }),
  );
  assert.equal(safe.message, 'Top level\n- city: Required');
  assert.deepEqual(safe.details, [{ field: 'city', message: 'Required' }]);
});

test('safeApiErrorFromBody scrubs paths and stack frames out of the upstream message', () => {
  const raw = 'failed at C:\\app\\secret.ts\n    at handler (/srv/node_modules/x/index.js:1:1)';
  const safe = safeApiErrorFromBody(
    500,
    'application/json',
    JSON.stringify({ error: { message: raw } }),
  );
  assert.equal(safe.message, 'failed at [path]');
});

test('safeApiErrorFromBody uses the fallback base for a non-string message, still appending details', () => {
  const details = [{ field: 'title', message: 'Required' }];
  const safe = safeApiErrorFromBody(
    400,
    'application/json',
    JSON.stringify({ error: { message: 42, details } }),
  );
  assert.equal(safe.message, 'FresherFlow API error (400)\n- title: Required');
  assert.deepEqual(safe.details, details);
});

test('safeApiErrorFromBody returns the bare fallback for empty, HTML and unparseable bodies', () => {
  const fallback = { message: 'FresherFlow API error (502)' };
  assert.deepEqual(safeApiErrorFromBody(502, 'application/json', ''), fallback);
  assert.deepEqual(safeApiErrorFromBody(502, 'text/html; charset=utf-8', '{"error":{"message":"x"}}'), fallback);
  assert.deepEqual(safeApiErrorFromBody(502, 'application/json', '<html>oops</html>'), fallback);
  assert.deepEqual(safeApiErrorFromBody(502, 'application/json', '  <html>oops</html>'), fallback);
  assert.deepEqual(safeApiErrorFromBody(502, 'application/json', 'not json'), fallback);
  // A JSON null parses, so the result carries an explicit undefined details.
  assert.deepEqual(safeApiErrorFromBody(502, 'application/json', 'null'), { message: fallback.message, details: undefined });
});

test('safeApiErrorFromBody caps the message at 2000 characters', () => {
  const safe = safeApiErrorFromBody(
    400,
    'application/json',
    JSON.stringify({ error: { message: 'x'.repeat(2500) } }),
  );
  assert.equal(safe.message.length, 2000);
  assert.equal(safe.message, 'x'.repeat(2000));
});

test('toSafeApiError maps a JSON error response, details included', async () => {
  const details = [{ field: 'title', message: 'Required' }];
  const safe = await toSafeApiError(
    jsonResponse({ error: { message: 'Validation failed', details } }, 400),
  );
  assert.equal(safe.message, 'Validation failed\n- title: Required');
  assert.deepEqual(safe.details, details);
});

test('toSafeApiError falls back for empty and HTML bodies', async () => {
  assert.deepEqual(
    await toSafeApiError(new Response(null, { status: 500 })),
    { message: 'FresherFlow API error (500)' },
  );
  assert.deepEqual(
    await toSafeApiError(jsonResponse('<html>oops</html>', 502, 'text/html')),
    { message: 'FresherFlow API error (502)' },
  );
  assert.deepEqual(
    await toSafeApiError(jsonResponse('<html>oops</html>', 502)),
    { message: 'FresherFlow API error (502)' },
  );
});

test('toSafeApiError falls back when the error body exceeds 16384 bytes', async () => {
  const body = { error: { message: 'x'.repeat(17_000) } };
  const safe = await toSafeApiError(jsonResponse(body, 400));
  assert.deepEqual(safe, { message: 'FresherFlow API error (400)' });
});

test('apiHttpErrorForStatus maps 404 and 401 to their fixed signed-in wording, ignoring any safe error', () => {
  const safe = { message: 'upstream wording', details: [{ field: 'x', message: 'y' }] };
  const notFound = apiHttpErrorForStatus(404, safe);
  assert.ok(notFound instanceof ApiHttpError);
  assert.equal(notFound.name, 'ApiHttpError');
  assert.equal(notFound.status, 404);
  assert.equal(notFound.message, 'The requested FresherFlow API endpoint was not found.');
  assert.equal(notFound.details, undefined);
  const unauthorized = apiHttpErrorForStatus(401, safe);
  assert.ok(unauthorized instanceof ApiHttpError);
  assert.equal(unauthorized.status, 401);
  assert.equal(unauthorized.message, RECONNECT_MESSAGE);
  assert.equal(unauthorized.details, undefined);
});

test('apiHttpErrorForStatus passes the safe message and details through for other statuses', () => {
  const details = [{ field: 'title', message: 'Required' }];
  for (const status of [400, 403, 429, 500]) {
    const error = apiHttpErrorForStatus(status, { message: 'upstream detail', details });
    assert.ok(error instanceof ApiHttpError, String(status));
    assert.equal(error.status, status);
    assert.equal(error.message, 'upstream detail');
    assert.deepEqual(error.details, details);
  }
});

test('apiHttpErrorForStatus synthesises the fallback when no safe error is supplied', () => {
  const error = apiHttpErrorForStatus(418);
  assert.equal(error.status, 418);
  assert.equal(error.message, 'FresherFlow API error (418)');
  assert.equal(error.details, undefined);
});

test('apiHttpErrorFromResponse ignores the body of a 404', async () => {
  const error = await apiHttpErrorFromResponse(
    jsonResponse({ error: { message: 'profile not found', details: [{ field: 'x', message: 'y' }] } }, 404),
  );
  assert.ok(error instanceof ApiHttpError);
  assert.equal(error.status, 404);
  assert.equal(error.message, 'The requested FresherFlow API endpoint was not found.');
  assert.equal(error.details, undefined);
});

test('apiHttpErrorFromResponse ignores the body of a 401 and answers with the reconnect wording', async () => {
  const error = await apiHttpErrorFromResponse(
    jsonResponse({ error: { message: 'token expired upstream' } }, 401),
  );
  assert.ok(error instanceof ApiHttpError);
  assert.equal(error.status, 401);
  assert.equal(error.message, RECONNECT_MESSAGE);
  assert.equal(error.details, undefined);
});

test('apiHttpErrorFromResponse surfaces the upstream message and details for 403 and other failures', async () => {
  const details = [{ field: 'title', message: 'Required' }];
  const forbidden = await apiHttpErrorFromResponse(
    jsonResponse({ error: { message: 'Account is not active', details } }, 403),
  );
  assert.equal(forbidden.status, 403);
  assert.equal(forbidden.message, 'Account is not active\n- title: Required');
  assert.deepEqual(forbidden.details, details);
  const badRequest = await apiHttpErrorFromResponse(
    jsonResponse({ error: { message: 'Validation failed' } }, 400),
  );
  assert.equal(badRequest.status, 400);
  assert.equal(badRequest.message, 'Validation failed');
});

test('apiHttpErrorFromResponse falls back for an empty 5xx body and an HTML error page', async () => {
  const empty = await apiHttpErrorFromResponse(new Response(null, { status: 503 }));
  assert.equal(empty.status, 503);
  assert.equal(empty.message, 'FresherFlow API error (503)');
  const html = await apiHttpErrorFromResponse(jsonResponse('<html>bad gateway</html>', 502, 'text/html'));
  assert.equal(html.status, 502);
  assert.equal(html.message, 'FresherFlow API error (502)');
});

test('parseApiSuccessBody parses a JSON body under a JSON content type', () => {
  assert.deepEqual(parseApiSuccessBody('application/json', '{"a":1}'), { a: 1 });
  assert.deepEqual(parseApiSuccessBody('application/json; charset=utf-8', '[1,2]'), [1, 2]);
});

test('parseApiSuccessBody rejects non-JSON content types and unparseable bodies as unavailable', () => {
  const isUnavailable = (error) =>
    error instanceof ApiUnavailableError && error.message === UNAVAILABLE_MESSAGE;
  assert.throws(() => parseApiSuccessBody('text/plain', '{"a":1}'), isUnavailable);
  assert.throws(() => parseApiSuccessBody(null, '{"a":1}'), isUnavailable);
  assert.throws(() => parseApiSuccessBody('application/json', 'not json'), isUnavailable);
  assert.throws(() => parseApiSuccessBody('application/json', ''), isUnavailable);
});

test('readApiSuccessJson parses a bounded JSON success response', async () => {
  assert.deepEqual(await readApiSuccessJson(jsonResponse({ ok: true })), { ok: true });
});

test('readApiSuccessJson rejects a non-JSON success body as unavailable', async () => {
  await assert.rejects(
    readApiSuccessJson(jsonResponse('plain text', 200, 'text/plain')),
    (error) => error instanceof ApiUnavailableError && error.message === UNAVAILABLE_MESSAGE,
  );
});

test('readApiSuccessJson rejects an unparseable success body as unavailable', async () => {
  await assert.rejects(
    readApiSuccessJson(jsonResponse('not json', 200)),
    (error) => error instanceof ApiUnavailableError && error.message === UNAVAILABLE_MESSAGE,
  );
});

test('readApiSuccessJson rejects a success body over the 5242880-byte limit as unavailable', async () => {
  const oversized = jsonResponse({ blob: 'x'.repeat(5_242_880) }, 200);
  await assert.rejects(
    readApiSuccessJson(oversized),
    (error) => error instanceof ApiUnavailableError && error.message === UNAVAILABLE_MESSAGE,
  );
});

test('client.ts re-exports the error surface existing importers rely on', async () => {
  const client = await loadModule('http/client.ts', 'src');
  assert.equal(typeof client.apiFetch, 'function');
  assert.equal(typeof client.toSafeApiError, 'function');
  assert.equal(typeof client.ApiHttpError, 'function');
  assert.equal(typeof client.ApiUnavailableError, 'function');
  const httpError = new client.ApiHttpError('nope', 403, [{ field: 'x', message: 'y' }]);
  assert.ok(httpError instanceof Error);
  assert.equal(httpError.name, 'ApiHttpError');
  assert.equal(httpError.status, 403);
  assert.deepEqual(httpError.details, [{ field: 'x', message: 'y' }]);
  const unavailable = new client.ApiUnavailableError();
  assert.equal(unavailable.name, 'ApiUnavailableError');
  assert.equal(unavailable.message, UNAVAILABLE_MESSAGE);
  const safe = await client.toSafeApiError(
    jsonResponse({ error: { message: 'Validation failed' } }, 400),
  );
  assert.equal(safe.message, 'Validation failed');
});
