import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

const {
  assertCatalogBodyPresent,
  assertCatalogContentLength,
  assertCatalogContentType,
  createCatalogTooLargeError,
  parseCatalogJsonBody,
} = await loadModule('cdn/catalogResponse.ts', 'src');
const { fetchCatalogJson, readCatalogJson } = await loadModule('cdn/client.ts', 'src');

const CONTENT_TYPE_MESSAGE = 'Public catalog returned an unexpected content type.';
const TOO_LARGE_MESSAGE = 'Public catalog response is too large';
const EMPTY_MESSAGE = 'Public catalog response is empty';

// Mirrors the Response fakes used across this suite (api-response, job-search):
// a real fetch Response carrying a JSON string body.
function jsonResponse(body, { contentType = 'application/json', contentLength, status = 200 } = {}) {
  const headers = { 'content-type': contentType };
  if (contentLength !== undefined) headers['content-length'] = String(contentLength);
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
}

// A plain-object Response stand-in for shapes a real Response cannot express
// (a missing content-type header, an explicit content-length, a null body).
function fakeResponse({ body = '{}', contentType = 'application/json', contentLength = null } = {}) {
  const headers = new Headers();
  if (contentType !== null) headers.set('content-type', contentType);
  if (contentLength !== null) headers.set('content-length', String(contentLength));
  return {
    headers,
    body: body === null ? null : new Response(body).body,
  };
}

// A body that records cancellation and has no reader: if the bounded reader
// were reached, this fake would throw instead of the expected gate error.
function cancellableResponse({ contentType = 'application/json', contentLength = null } = {}) {
  const headers = new Headers();
  if (contentType !== null) headers.set('content-type', contentType);
  if (contentLength !== null) headers.set('content-length', String(contentLength));
  let cancels = 0;
  const response = {
    headers,
    body: {
      cancel: async () => {
        cancels += 1;
      },
    },
  };
  return { response, cancels: () => cancels };
}

const isPlainErrorWith = (message) => (error) =>
  error instanceof Error && error.constructor === Error && error.message === message;

test('assertCatalogContentType accepts JSON content types, parameters and odd casing', () => {
  for (const contentType of [
    'application/json',
    'application/json; charset=utf-8',
    'application/json;charset=utf-8',
    'Application/JSON; Charset=UTF-8',
    // The original gate is a substring test, kept verbatim.
    'application/jsonx',
  ]) {
    assert.doesNotThrow(() => assertCatalogContentType(contentType), contentType);
  }
});

test('assertCatalogContentType rejects missing and non-JSON content types with the catalog wording', () => {
  for (const contentType of [null, '', 'text/plain', 'text/html; charset=utf-8', 'application/vnd.api+json']) {
    assert.throws(
      () => assertCatalogContentType(contentType),
      isPlainErrorWith(CONTENT_TYPE_MESSAGE),
      String(contentType),
    );
  }
});

test('assertCatalogContentLength passes missing, malformed and at-limit lengths', () => {
  for (const contentLength of [null, '', 'not-a-number', '0', '1024']) {
    assert.doesNotThrow(() => assertCatalogContentLength(contentLength, 1024), String(contentLength));
  }
});

test('assertCatalogContentLength rejects lengths over the limit with the catalog wording', () => {
  for (const contentLength of ['1025', '2048']) {
    assert.throws(
      () => assertCatalogContentLength(contentLength, 1024),
      isPlainErrorWith(TOO_LARGE_MESSAGE),
      contentLength,
    );
  }
});

test('createCatalogTooLargeError returns a fresh plain Error with the catalog wording', () => {
  const first = createCatalogTooLargeError();
  const second = createCatalogTooLargeError();
  assert.ok(isPlainErrorWith(TOO_LARGE_MESSAGE)(first));
  assert.notEqual(first, second);
});

test('assertCatalogBodyPresent rejects a missing body with the catalog wording', () => {
  for (const body of [null, undefined]) {
    assert.throws(() => assertCatalogBodyPresent(body), isPlainErrorWith(EMPTY_MESSAGE), String(body));
  }
  assert.doesNotThrow(() => assertCatalogBodyPresent({}));
  assert.doesNotThrow(() => assertCatalogBodyPresent(new Response('x').body));
});

test('parseCatalogJsonBody parses JSON under a JSON content type', () => {
  assert.deepEqual(parseCatalogJsonBody('application/json', '{"a":1}'), { a: 1 });
  assert.deepEqual(parseCatalogJsonBody('application/json; charset=utf-8', '[1,2]'), [1, 2]);
});

test('parseCatalogJsonBody rejects non-JSON content types with the catalog wording', () => {
  for (const contentType of [null, 'text/plain']) {
    assert.throws(
      () => parseCatalogJsonBody(contentType, '{"a":1}'),
      isPlainErrorWith(CONTENT_TYPE_MESSAGE),
      String(contentType),
    );
  }
});

test('parseCatalogJsonBody propagates the SyntaxError for unparseable and empty text, unwrapped', () => {
  for (const text of ['not json', '']) {
    assert.throws(
      () => parseCatalogJsonBody('application/json', text),
      (error) => error instanceof SyntaxError,
      JSON.stringify(text),
    );
  }
});

test('readCatalogJson parses a valid JSON response', async () => {
  assert.deepEqual(await readCatalogJson(jsonResponse({ ok: true })), { ok: true });
  assert.deepEqual(
    await readCatalogJson(jsonResponse('[1,2]', { contentType: 'application/json; charset=utf-8' })),
    [1, 2],
  );
});

test('readCatalogJson rejects non-JSON and missing content types', async () => {
  await assert.rejects(
    readCatalogJson(fakeResponse({ contentType: 'text/plain' })),
    isPlainErrorWith(CONTENT_TYPE_MESSAGE),
  );
  await assert.rejects(
    readCatalogJson(fakeResponse({ contentType: null })),
    isPlainErrorWith(CONTENT_TYPE_MESSAGE),
  );
});

test('readCatalogJson cancels the body before rejecting on a bad content type', async () => {
  const { response, cancels } = cancellableResponse({ contentType: 'text/plain' });
  await assert.rejects(readCatalogJson(response), isPlainErrorWith(CONTENT_TYPE_MESSAGE));
  assert.equal(cancels(), 1);
});

test('readCatalogJson fast-fails on an over-limit content-length without reading the body', async () => {
  const { response, cancels } = cancellableResponse({ contentLength: 2048 });
  await assert.rejects(readCatalogJson(response, 1024), isPlainErrorWith(TOO_LARGE_MESSAGE));
  assert.equal(cancels(), 1);
});

test('readCatalogJson rejects an empty body with the catalog wording', async () => {
  await assert.rejects(
    readCatalogJson(new Response(null, { headers: { 'content-type': 'application/json' } })),
    isPlainErrorWith(EMPTY_MESSAGE),
  );
  await assert.rejects(readCatalogJson(fakeResponse({ body: null })), isPlainErrorWith(EMPTY_MESSAGE));
});

test('readCatalogJson rejects a streamed body over the limit with the catalog wording', async () => {
  // No content-length header, so the pre-check passes and the bounded reader
  // is what stops the body.
  const body = JSON.stringify({ blob: 'x'.repeat(64) });
  await assert.rejects(readCatalogJson(jsonResponse(body), 16), isPlainErrorWith(TOO_LARGE_MESSAGE));
  // An at-limit declared length does not rescue an over-limit stream either.
  await assert.rejects(
    readCatalogJson(fakeResponse({ body, contentLength: 16 }), 16),
    isPlainErrorWith(TOO_LARGE_MESSAGE),
  );
});

test('readCatalogJson propagates the SyntaxError for an unparseable JSON body', async () => {
  await assert.rejects(
    readCatalogJson(jsonResponse('not json')),
    (error) => error instanceof SyntaxError,
  );
});

test('fetchCatalogJson surfaces catalog validation errors unchanged', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () =>
      new Response('plain text', { status: 200, headers: { 'content-type': 'text/plain' } });
    await assert.rejects(
      fetchCatalogJson('/feeds/feed-index.json', new URL('https://cdn.example.com')),
      isPlainErrorWith(CONTENT_TYPE_MESSAGE),
    );

    globalThis.fetch = async () => jsonResponse({ opportunities: [] });
    assert.deepEqual(
      await fetchCatalogJson('/feeds/feed-index.json', new URL('https://cdn.example.com')),
      { opportunities: [] },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
