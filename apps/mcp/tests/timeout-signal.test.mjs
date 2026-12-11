import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

const { createTimeoutSignal } = await loadModule('http/timeoutSignal.ts', 'src');

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const whenAborted = (signal) =>
  signal.aborted
    ? Promise.resolve()
    : new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));

// A fetch stand-in with the real fetch contract: it settles only when the
// caller's signal aborts, and rejects with the signal's reason.
function hangingFetch(url, options = {}) {
  const { signal } = options;
  return new Promise((_, reject) => {
    if (!signal) return;
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}

test('signal is not aborted before the timeout and aborts after it', async () => {
  const { signal, clear } = createTimeoutSignal(20);
  assert.equal(signal.aborted, false);
  await whenAborted(signal);
  assert.equal(signal.aborted, true);
  clear();
});

test('abort carries the default AbortError reason, as controller.abort() did', async () => {
  const { signal, clear } = createTimeoutSignal(10);
  await assert.rejects(
    (async () => {
      await hangingFetch('https://example.com', { signal });
    })(),
    (error) => error && error.name === 'AbortError',
  );
  assert.equal(signal.reason.name, 'AbortError');
  clear();
});

test('clear() before the timeout prevents the abort', async () => {
  const { signal, clear } = createTimeoutSignal(10);
  clear();
  await delay(40);
  assert.equal(signal.aborted, false);
});

test('clear() is safe to call twice and after the abort fired', async () => {
  const never = createTimeoutSignal(10);
  never.clear();
  never.clear();
  assert.equal(never.signal.aborted, false);

  const fired = createTimeoutSignal(5);
  await whenAborted(fired.signal);
  fired.clear();
  fired.clear();
  assert.equal(fired.signal.aborted, true);
});

test('each call gets an independent signal and timer', async () => {
  const cleared = createTimeoutSignal(10);
  const pending = createTimeoutSignal(10);
  cleared.clear();
  await whenAborted(pending.signal);
  assert.equal(cleared.signal.aborted, false);
  assert.equal(pending.signal.aborted, true);
  pending.clear();
});

test('cdn timeout still surfaces as the catalog timeout error', async () => {
  const { fetchCatalogJson } = await loadModule('cdn/client.ts', 'src');
  const originalFetch = globalThis.fetch;
  globalThis.fetch = hangingFetch;
  try {
    await assert.rejects(
      fetchCatalogJson('/jobs.json', new URL('https://cdn.example.com'), { timeoutMs: 20 }),
      (error) => error instanceof Error && error.message === 'Public catalog request timed out.',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
