import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

/**
 * Characterization of the bookmark-toggle decision inside setJobSaved()
 * in src/api/account.ts, extracted as a pure per-response decision.
 *
 * Seam: decideBookmarkToggle(requestedSaved, confirmedSaved, attempt).
 * The caller keeps both toggle fetches, their order and the two-call
 * bound; this function only decides after each response:
 *   attempt 1: non-boolean -> throw 'did not confirm';
 *              match -> done (uncorrected); mismatch -> retry once
 *   attempt 2: non-boolean OR mismatch -> throw 'could not confirm';
 *              match -> done (corrected)
 * Messages and asymmetries are exactly as implemented inline.
 */

const { decideBookmarkToggle } = await loadModule('api/account.ts', 'src');

const FIRST_MESSAGE = 'FresherFlow did not confirm the bookmark state. Try again.';
const SECOND_MESSAGE = 'FresherFlow could not confirm the bookmark state. Try again.';

test('decideBookmarkToggle attempt 1: a boolean match returns uncorrected, for both directions', () => {
  assert.deepEqual(decideBookmarkToggle(true, true, 1), { action: 'return', corrected: false });
  assert.deepEqual(decideBookmarkToggle(false, false, 1), { action: 'return', corrected: false });
});

test('decideBookmarkToggle attempt 1: a boolean mismatch retries exactly once', () => {
  assert.deepEqual(decideBookmarkToggle(true, false, 1), { action: 'retry' });
  assert.deepEqual(decideBookmarkToggle(false, true, 1), { action: 'retry' });
});

test('decideBookmarkToggle attempt 1: any non-boolean confirmation throws the first message', () => {
  for (const confirmed of ['true', 1, 0, null, undefined, {}, []]) {
    assert.deepEqual(
      decideBookmarkToggle(true, confirmed, 1),
      { action: 'throw', message: FIRST_MESSAGE },
      String(confirmed),
    );
  }
});

test('decideBookmarkToggle attempt 2: a match returns corrected, for both directions', () => {
  assert.deepEqual(decideBookmarkToggle(true, true, 2), { action: 'return', corrected: true });
  assert.deepEqual(decideBookmarkToggle(false, false, 2), { action: 'return', corrected: true });
});

test('decideBookmarkToggle attempt 2: mismatch or non-boolean throws the second message (never retries)', () => {
  assert.deepEqual(decideBookmarkToggle(true, false, 2), { action: 'throw', message: SECOND_MESSAGE });
  assert.deepEqual(decideBookmarkToggle(false, true, 2), { action: 'throw', message: SECOND_MESSAGE });
  for (const confirmed of ['false', 0, null, undefined]) {
    assert.deepEqual(
      decideBookmarkToggle(false, confirmed, 2),
      { action: 'throw', message: SECOND_MESSAGE },
      String(confirmed),
    );
  }
});
