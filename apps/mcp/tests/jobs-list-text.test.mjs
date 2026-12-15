import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

/**
 * Characterization of the get_jobs tool's inline text composition, lifted
 * verbatim from the handler in src/tools/get-jobs.ts.
 *
 * Seam: toJobsListText(result, responseFormat). The handler keeps the
 * getJobs fetch, its error-to-isError mapping, and the return envelope.
 * As implemented: the 5-job preview is built BEFORE the json check (so a
 * malformed job throws even in json mode); json mode is JSON.stringify of
 * the whole result; markdown shows the no-match line when jobs is empty
 * (regardless of total), else a total-based header (singular only at
 * total === 1), 'First N' from the sliced preview length, and a hasMore
 * page hint. Per job: locations parenthetical only when non-empty,
 * url ?? id ('' url survives).
 */

const { toJobsListText } = await loadModule('tools/get-jobs.ts', 'src');

const job = (overrides = {}) => ({
  id: 'job-1',
  title: 'Frontend Developer',
  company: 'Acme',
  locations: ['Hyderabad'],
  url: 'https://fresherflow.in/jobs/acme-1',
  ...overrides,
});

const result = (overrides = {}) => ({
  jobs: [job()],
  total: 1,
  page: 1,
  limit: 20,
  hasMore: false,
  nextPage: null,
  ...overrides,
});

test('toJobsListText: markdown composes header, one preview line per job, singular at total 1', () => {
  assert.equal(
    toJobsListText(result(), undefined),
    '1 live listing match. First 1:\n- Frontend Developer at Acme (Hyderabad) — https://fresherflow.in/jobs/acme-1',
  );
  assert.equal(
    toJobsListText(result(), 'markdown').split('\n')[0],
    '1 live listing match. First 1:',
  );
});

test('toJobsListText: json mode returns JSON.stringify(result) verbatim, markdown is the default', () => {
  const value = result({ total: 42 });
  assert.equal(toJobsListText(value, 'json'), JSON.stringify(value));
  assert.equal(toJobsListText(value, 'json').startsWith('{"jobs":'), true);
});

test('toJobsListText: empty jobs shows the no-match line even when total is positive', () => {
  assert.equal(toJobsListText(result({ jobs: [], total: 5 }), undefined), 'No live FresherFlow listings match those filters.');
  assert.equal(toJobsListText(result({ jobs: [], total: 0 }), 'markdown'), 'No live FresherFlow listings match those filters.');
});

test('toJobsListText: header pluralizes by total (not jobs length); First N is the sliced preview length', () => {
  const seven = Array.from({ length: 7 }, (_, i) => job({ id: 'job-' + (i + 1), title: 'Job ' + (i + 1) }));
  const text = toJobsListText(result({ jobs: seven, total: 100, hasMore: true, page: 2 }), undefined);
  const lines = text.split('\n');
  assert.equal(lines[0], '100 live listings match. First 5:');
  assert.equal(lines.length, 7); // header + 5 preview + hasMore hint
  assert.equal(lines[1].startsWith('- Job 1 at Acme'), true);
  assert.equal(lines[5].startsWith('- Job 5 at Acme'), true);
  assert.equal(lines[6], '(More available — ask for page 3.)');

  // total is taken as given, even when it disagrees with jobs.length.
  assert.equal(
    toJobsListText(result({ total: 0 }), undefined).split('\n')[0],
    '0 live listings match. First 1:',
  );
});

test('toJobsListText: hasMore suffix appears only when hasMore, with page + 1', () => {
  assert.equal(toJobsListText(result({ hasMore: false }), undefined).includes('More available'), false);
  assert.equal(
    toJobsListText(result({ hasMore: true, page: 1 }), undefined).endsWith('\n(More available — ask for page 2.)'),
    true,
  );
});

test('toJobsListText: per-job locations parenthetical and url ?? id fallbacks', () => {
  const text = toJobsListText(result({
    jobs: [
      job({ id: 'a', title: 'NoLoc', locations: [], url: null }),
      job({ id: 'b', title: 'EmptyUrl', locations: [''], url: '' }),
      job({ id: 'c', title: 'Multi', locations: ['Hyderabad', ''], url: undefined }),
    ],
    total: 3,
  }), undefined);
  assert.deepEqual(text.split('\n').slice(1), [
    '- NoLoc at Acme — a',
    // '' url is not nullish, so ?? keeps it; [''] joins to '' inside parens.
    '- EmptyUrl at Acme () — ',
    '- Multi at Acme (Hyderabad, ) — c',
  ]);
});

test('toJobsListText: preview is built before the json check (malformed locations throw even in json mode)', () => {
  const malformed = result({ jobs: [job({ locations: null })] });
  assert.throws(() => toJobsListText(malformed, 'json'), TypeError);
  assert.throws(() => toJobsListText(malformed, undefined), TypeError);
});
