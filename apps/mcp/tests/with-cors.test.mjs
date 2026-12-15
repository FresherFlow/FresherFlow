import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

/**
 * Characterization of withCors() in src/worker/responses.ts — the other
 * worthwhile zero-mention export from the sweep. Pure construction: a new
 * Response carrying the original body/status/statusText, with the five
 * MCP CORS headers set (overwriting any existing values) and every other
 * header preserved; the original response is not mutated. Reachable on
 * every dispatched MCP response (worker/dispatch.ts).
 */

const { withCors } = await loadModule('worker/responses.ts', 'src');

test('withCors: sets all five MCP CORS headers and preserves status, statusText and body', async () => {
  const original = new Response('hello', {
    status: 201,
    statusText: 'Created',
    headers: { 'content-type': 'application/json', 'x-custom': 'kept' },
  });
  const result = withCors(original);

  assert.equal(result.status, 201);
  assert.equal(result.statusText, 'Created');
  assert.equal(await result.text(), 'hello');

  assert.equal(result.headers.get('access-control-allow-origin'), '*');
  assert.equal(result.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
  assert.equal(
    result.headers.get('access-control-allow-headers'),
    'Content-Type, Accept, Authorization, mcp-session-id, MCP-Protocol-Version, Mcp-Method, Mcp-Name',
  );
  assert.equal(result.headers.get('access-control-expose-headers'), 'mcp-session-id, WWW-Authenticate');
  assert.equal(result.headers.get('access-control-max-age'), '86400');

  // Non-CORS headers ride along untouched.
  assert.equal(result.headers.get('x-custom'), 'kept');
  assert.equal(result.headers.get('content-type'), 'application/json');
});

test('withCors: existing CORS values are overwritten, and the original response is not mutated', () => {
  const original = new Response('{}', {
    headers: { 'access-control-allow-origin': 'https://orig.example', 'access-control-max-age': '60' },
  });
  const result = withCors(original);

  assert.equal(result.headers.get('access-control-allow-origin'), '*');
  assert.equal(result.headers.get('access-control-max-age'), '86400');
  assert.equal(result.headers.get('access-control-allow-methods'), 'POST, OPTIONS');

  assert.equal(original.headers.get('access-control-allow-origin'), 'https://orig.example');
  assert.equal(original.headers.get('access-control-max-age'), '60');
  assert.equal(original.headers.get('access-control-allow-methods'), null);
});

test('withCors: a null-body response keeps its status and gains the headers', async () => {
  const result = withCors(new Response(null, { status: 204 }));
  assert.equal(result.status, 204);
  assert.equal(result.body, null);
  assert.equal(result.headers.get('access-control-allow-origin'), '*');
});
