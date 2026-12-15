import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

/**
 * Characterization of the demo-mode pagination inside findWalkins()
 * in src/api/walkins.ts, extracted as a pure function.
 *
 * Seam: paginateDemoWalkins(rows, page, limit). The caller keeps the
 * demoWalkins module-state check and passes its loaded rows explicitly;
 * lazy loading / setDemoWalkins are unchanged. Math as implemented:
 *   page = page ?? 1, limit = limit ?? 20
 *   walkins = rows.slice((page - 1) * limit, page * limit)
 *   hasMore = page * limit < rows.length
 * JS slice semantics therefore apply verbatim to out-of-domain inputs
 * (page 0, negative page/limit): pinned, not fixed — demo-only code.
 */

const { paginateDemoWalkins } = await loadModule('api/walkins.ts', 'src');

const rows = (n) => Array.from({ length: n }, (_, i) => ({ id: 'w' + (i + 1) }));
const ids = (page) => page.walkins.map((row) => row.id);

test('paginateDemoWalkins: missing page/limit default to 1/20', () => {
  const result = paginateDemoWalkins(rows(5), undefined, undefined);
  assert.deepEqual(ids(result), ['w1', 'w2', 'w3', 'w4', 'w5']);
  assert.equal(result.total, 5);
  assert.equal(result.page, 1);
  assert.equal(result.limit, 20);
  assert.equal(result.hasMore, false);
});

test('paginateDemoWalkins: 1-based pages slice in order; elements are the same row objects', () => {
  const all = rows(5);
  const second = paginateDemoWalkins(all, 2, 2);
  assert.deepEqual(ids(second), ['w3', 'w4']);
  assert.strictEqual(second.walkins[0], all[2]);
  assert.equal(second.total, 5);
  assert.equal(second.hasMore, true);
});

test('paginateDemoWalkins: exact page end and beyond-end pages', () => {
  // Last item exactly at the page end: hasMore is strict <, so false.
  const last = paginateDemoWalkins(rows(5), 1, 5);
  assert.deepEqual(ids(last), ['w1', 'w2', 'w3', 'w4', 'w5']);
  assert.equal(last.hasMore, false);

  const beyond = paginateDemoWalkins(rows(5), 4, 2);
  assert.deepEqual(beyond.walkins, []);
  assert.equal(beyond.total, 5);
  assert.equal(beyond.hasMore, false);

  assert.equal(paginateDemoWalkins(rows(5), 3, 2).hasMore, false);
});

test('paginateDemoWalkins: empty rows paginate to an empty first page', () => {
  assert.deepEqual(paginateDemoWalkins([], undefined, undefined), {
    walkins: [],
    total: 0,
    page: 1,
    limit: 20,
    hasMore: false,
  });
});

test('paginateDemoWalkins: page 0 and negative inputs follow raw JS slice arithmetic (pinned quirks)', () => {
  // slice(-2, 0) is empty; hasMore computes 0 < 5.
  const pageZero = paginateDemoWalkins(rows(5), 0, 2);
  assert.deepEqual(pageZero.walkins, []);
  assert.equal(pageZero.page, 0);
  assert.equal(pageZero.hasMore, true);

  // slice(-4, -2) on length 5 resolves to indices 1..2.
  const negativePage = paginateDemoWalkins(rows(5), -1, 2);
  assert.deepEqual(ids(negativePage), ['w2', 'w3']);
  assert.equal(negativePage.hasMore, true);

  // slice(0, -2) on length 5 is the first 3 rows.
  const negativeLimit = paginateDemoWalkins(rows(5), 1, -2);
  assert.deepEqual(ids(negativeLimit), ['w1', 'w2', 'w3']);
  assert.equal(negativeLimit.limit, -2);
  assert.equal(negativeLimit.hasMore, true);
});

test('paginateDemoWalkins: limit 0, huge limit, fractional and NaN page as implemented', () => {
  const zeroLimit = paginateDemoWalkins(rows(5), 1, 0);
  assert.deepEqual(zeroLimit.walkins, []);
  assert.equal(zeroLimit.hasMore, true);

  const huge = paginateDemoWalkins(rows(3), 1, 1000);
  assert.deepEqual(ids(huge), ['w1', 'w2', 'w3']);
  assert.equal(huge.hasMore, false);

  // Slice truncates fractional bounds: slice(1, 3).
  const fractional = paginateDemoWalkins(rows(5), 1.5, 2);
  assert.deepEqual(ids(fractional), ['w2', 'w3']);
  assert.equal(fractional.hasMore, true);

  // NaN page: ?? does not catch NaN; slice(NaN, NaN) is empty, NaN < 5 false.
  const nanPage = paginateDemoWalkins(rows(5), NaN, 2);
  assert.deepEqual(nanPage.walkins, []);
  assert.equal(Number.isNaN(nanPage.page), true);
  assert.equal(nanPage.hasMore, false);
});
