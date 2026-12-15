import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

/**
 * Characterization of the list_saved_jobs tool's inline text composition,
 * lifted verbatim from the handler in src/tools/list-saved-jobs.ts.
 *
 * Seam: toSavedJobsText(result). The handler keeps the fetch and the
 * return envelope. As implemented: preview caps at 10 (separate from the
 * API's 50-row page); each line adds a 'closes' segment only when
 * expiresAt is truthy, truncated with slice(0, 10); the link is
 * url ?? id ('' url survives); the empty line keys off jobs.length
 * (suppressing even the truncated suffix); the header pluralizes by
 * total as given; the suffix keys off result.truncated as given.
 */

const { toSavedJobsText } = await loadModule('tools/list-saved-jobs.ts', 'src');

const job = (overrides = {}) => ({
  id: 'job-1',
  title: 'Frontend Developer',
  company: 'Acme',
  expiresAt: '2026-12-31T23:59:59.000Z',
  url: 'https://fresherflow.in/jobs/acme-1',
  ...overrides,
});

const result = (overrides = {}) => ({
  jobs: [job()],
  total: 1,
  truncated: false,
  ...overrides,
});

test('toSavedJobsText: full composition truncates the closing datetime to its date part', () => {
  assert.equal(
    toSavedJobsText(result()),
    '1 saved job:\n- Frontend Developer at Acme — closes 2026-12-31 — https://fresherflow.in/jobs/acme-1',
  );
});

test('toSavedJobsText: empty jobs shows the no-saved line even when total/truncated say otherwise', () => {
  assert.equal(toSavedJobsText(result({ jobs: [], total: 0 })), 'No saved jobs on this FresherFlow account.');
  assert.equal(
    toSavedJobsText(result({ jobs: [], total: 5, truncated: true })),
    'No saved jobs on this FresherFlow account.',
  );
});

test('toSavedJobsText: header pluralizes by total as given, singular only at exactly 1', () => {
  assert.equal(toSavedJobsText(result({ total: 2 })).split('\n')[0], '2 saved jobs:');
  assert.equal(toSavedJobsText(result({ total: 0 })).split('\n')[0], '0 saved jobs:');
});

test('toSavedJobsText: closes segment keys off truthy expiresAt and slice(0, 10) verbatim', () => {
  const lineOf = (expiresAt) => toSavedJobsText(result({ jobs: [job({ expiresAt })] })).split('\n')[1];

  assert.equal(lineOf(null), '- Frontend Developer at Acme — https://fresherflow.in/jobs/acme-1');
  assert.equal(lineOf(''), '- Frontend Developer at Acme — https://fresherflow.in/jobs/acme-1');
  // Shorter strings are not padded; exactly-10 is unchanged.
  assert.equal(lineOf('2026'), '- Frontend Developer at Acme — closes 2026 — https://fresherflow.in/jobs/acme-1');
  assert.equal(lineOf('2026-12-31'), '- Frontend Developer at Acme — closes 2026-12-31 — https://fresherflow.in/jobs/acme-1');
  // A leading space eats one of the 10 slice chars, as implemented.
  assert.equal(lineOf(' 2026-01-01T00:00'), '- Frontend Developer at Acme — closes  2026-01-0 — https://fresherflow.in/jobs/acme-1');
});

test('toSavedJobsText: link is url ?? id (null/undefined fall back, empty string survives)', () => {
  const lineOf = (overrides) => toSavedJobsText(result({ jobs: [job(overrides)] })).split('\n')[1];

  assert.equal(lineOf({ url: null, id: 'job-9' }), '- Frontend Developer at Acme — closes 2026-12-31 — job-9');
  assert.equal(lineOf({ url: undefined, id: 'job-9' }), '- Frontend Developer at Acme — closes 2026-12-31 — job-9');
  assert.equal(lineOf({ url: '', id: 'job-9' }), '- Frontend Developer at Acme — closes 2026-12-31 — ');
});

test('toSavedJobsText: preview caps at 10 lines; suffix keys off the truncated flag, not the cap', () => {
  const many = Array.from({ length: 11 }, (_, i) => job({ id: 'job-' + (i + 1), title: 'Job ' + (i + 1) }));

  const atCap = toSavedJobsText(result({ jobs: many, total: 11, truncated: false }));
  assert.equal(atCap.split('\n').length, 11); // header + 10 preview lines
  assert.equal(atCap.includes('Only the newest 50'), false);

  const flagged = toSavedJobsText(result({ jobs: many.slice(0, 10), total: 11, truncated: true }));
  const flaggedLines = flagged.split('\n');
  assert.equal(flaggedLines.length, 12); // header + 10 preview lines + suffix
  assert.equal(flaggedLines[11], '(Only the newest 50 are shown.)');

  // The flag is taken as given even below the cap.
  assert.equal(toSavedJobsText(result({ truncated: true })).endsWith('\n(Only the newest 50 are shown.)'), true);
});

test('toSavedJobsText: a non-string expiresAt throws on .slice, exactly as inline did', () => {
  // toSavedJob guarantees string | null via asNonBlankText today; the
  // shaping adds no type guard, as implemented inline.
  assert.throws(() => toSavedJobsText(result({ jobs: [job({ expiresAt: 20261231 })] })), TypeError);
});
