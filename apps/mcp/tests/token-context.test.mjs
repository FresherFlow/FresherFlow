import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

// Request-scoped access-token context (http/token.ts), extracted so the
// AsyncLocalStorage semantics are testable directly instead of only through
// apiFetch. The storage instance stays a module singleton in token.ts;
// these helpers are its run/read operations plus the pure header parse and
// the present-token gate dispatch applies.
const {
  currentAccessToken,
  runWithAccessToken,
  runWithAccessTokenIfPresent,
  parseBearerToken,
  bearerFromHeaders,
} = await loadModule('http/token.ts', 'src');

function deferred() {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

// ---------------------------------------------------------- parseBearerToken

test('parseBearerToken returns the credential of a Bearer header value', () => {
  assert.equal(parseBearerToken('Bearer tok-123'), 'tok-123');
});

test('parseBearerToken matches the Bearer scheme case-insensitively', () => {
  assert.equal(parseBearerToken('bearer tok-123'), 'tok-123');
  assert.equal(parseBearerToken('BEARER tok-123'), 'tok-123');
  assert.equal(parseBearerToken('BeArEr tok-123'), 'tok-123');
});

test('parseBearerToken trims the value and the captured credential', () => {
  assert.equal(parseBearerToken('  Bearer   tok-123  '), 'tok-123');
  assert.equal(parseBearerToken('Bearer\ttok-123'), 'tok-123');
});

test('parseBearerToken returns null for a missing or blank header value', () => {
  for (const missing of [null, '', '   ']) {
    assert.equal(parseBearerToken(missing), null, String(missing));
  }
});

test('parseBearerToken returns null when no credential follows the scheme', () => {
  assert.equal(parseBearerToken('Bearer'), null);
  assert.equal(parseBearerToken('Bearer   '), null);
  assert.equal(parseBearerToken('Bearertok-123'), null);
});

test('parseBearerToken returns null for a non-Bearer credential', () => {
  assert.equal(parseBearerToken('Basic tok-123'), null);
  assert.equal(parseBearerToken('tok-123'), null);
});

test('bearerFromHeaders reads the authorization header through parseBearerToken', () => {
  assert.equal(bearerFromHeaders(new Headers({ authorization: 'Bearer tok-abc' })), 'tok-abc');
  assert.equal(bearerFromHeaders(new Headers({ Authorization: 'bearer tok-abc ' })), 'tok-abc');
  assert.equal(bearerFromHeaders(new Headers()), null);
  assert.equal(bearerFromHeaders(new Headers({ authorization: 'Basic tok-abc' })), null);
});

// ------------------------------------------------------- currentAccessToken

test('currentAccessToken is null outside any run', () => {
  assert.equal(currentAccessToken(), null);
});

test('currentAccessToken reads the token stored by runWithAccessToken', async () => {
  const inside = await runWithAccessToken('tok-1', async () => currentAccessToken());
  assert.equal(inside, 'tok-1');
  assert.equal(currentAccessToken(), null);
});

test('runWithAccessToken returns the callback result', async () => {
  assert.deepEqual(
    await runWithAccessToken('tok-1', async () => ({ ok: true })),
    { ok: true },
  );
});

test('runWithAccessToken stores the token verbatim, with no trimming', async () => {
  // Storage is verbatim: trimming happens only when a token is parsed from
  // a header (parseBearerToken above), never on the way into the store.
  // '' therefore reads back as '' here; downstream the falsy gate in
  // bearerAuthorizationHeader (http/request.ts) turns it into the 401.
  assert.equal(
    await runWithAccessToken('  spaced-tok  ', async () => currentAccessToken()),
    '  spaced-tok  ',
  );
  assert.equal(await runWithAccessToken('', async () => currentAccessToken()), '');
});

test('nested runs shadow the outer token and restore it on exit, even on throw', async () => {
  const observed = [];
  await runWithAccessToken('outer', async () => {
    observed.push(currentAccessToken());
    await runWithAccessToken('inner', async () => {
      observed.push(currentAccessToken());
    });
    observed.push(currentAccessToken());
    await assert.rejects(
      runWithAccessToken('inner-2', async () => {
        throw new Error('boom');
      }),
      /boom/,
    );
    observed.push(currentAccessToken());
  });
  assert.deepEqual(observed, ['outer', 'inner', 'outer', 'outer']);
  assert.equal(currentAccessToken(), null);
});

test('a rejecting callback propagates and leaves no token behind', async () => {
  await assert.rejects(
    runWithAccessToken('tok-1', async () => {
      throw new Error('upstream down');
    }),
    /upstream down/,
  );
  assert.equal(currentAccessToken(), null);
});

test('interleaved concurrent runs keep separate tokens', async () => {
  const gateA = deferred();
  const gateB = deferred();
  const seen = {};
  const runA = runWithAccessToken('tok-a', async () => {
    seen.aBefore = currentAccessToken();
    await gateA.promise;
    seen.aAfter = currentAccessToken();
    return currentAccessToken();
  });
  const runB = runWithAccessToken('tok-b', async () => {
    seen.bBefore = currentAccessToken();
    await gateB.promise;
    seen.bAfter = currentAccessToken();
    return currentAccessToken();
  });
  // Release B first, then A: neither may observe the other's token once
  // its await resumes.
  gateB.resolve();
  assert.equal(await runB, 'tok-b');
  gateA.resolve();
  assert.equal(await runA, 'tok-a');
  assert.deepEqual(seen, {
    aBefore: 'tok-a',
    aAfter: 'tok-a',
    bBefore: 'tok-b',
    bAfter: 'tok-b',
  });
  assert.equal(currentAccessToken(), null);
});

// ------------------------------------------------ runWithAccessTokenIfPresent

test('runWithAccessTokenIfPresent enters the token scope when a token is present', async () => {
  const inside = await runWithAccessTokenIfPresent('tok-9', async () => currentAccessToken());
  assert.equal(inside, 'tok-9');
  assert.equal(currentAccessToken(), null);
});

test('runWithAccessTokenIfPresent runs bare, with no token, when the token is absent', async () => {
  // The dispatch gate verbatim: a falsy token (null, or '' unreachable via
  // bearerFromHeaders) runs the callback outside any scope, so reads
  // inside see null — never a stored ''.
  for (const absent of [null, '']) {
    const inside = await runWithAccessTokenIfPresent(absent, async () => currentAccessToken());
    assert.equal(inside, null, String(absent));
  }
});

test('runWithAccessTokenIfPresent returns the callback result and propagates rejection', async () => {
  assert.equal(await runWithAccessTokenIfPresent(null, async () => 'ran-bare'), 'ran-bare');
  await assert.rejects(
    runWithAccessTokenIfPresent('tok-9', async () => {
      throw new Error('dispatch failed');
    }),
    /dispatch failed/,
  );
  assert.equal(currentAccessToken(), null);
});