import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

/**
 * Characterization of the list_my_applications tool's inline text
 * composition, lifted verbatim from the handler in
 * src/tools/list-my-applications.ts.
 *
 * Seam: toApplicationsText(result). The handler keeps the fetch and the
 * return envelope. As implemented: preview caps at 10; a null opportunity
 * renders 'Listing removed' / 'unknown' via optional chaining + ?? (so
 * '' title/company survive); the url segment appears only when truthy;
 * the empty line keys off applications.length (not total); the header
 * pluralizes by total; hasMore adds the next-page hint.
 */

const { toApplicationsText } = await loadModule('tools/list-my-applications.ts', 'src');

const application = (overrides = {}) => ({
  id: 'app-1',
  stage: 'APPLIED',
  opportunity: {
    title: 'Frontend Developer',
    company: 'Acme',
    url: 'https://fresherflow.in/jobs/acme-1',
  },
  ...overrides,
});

const result = (overrides = {}) => ({
  applications: [application()],
  total: 1,
  page: 1,
  hasMore: false,
  ...overrides,
});

test('toApplicationsText: full result composes header and one line per application', () => {
  assert.equal(
    toApplicationsText(result()),
    '1 application:\n- Frontend Developer at Acme — APPLIED — https://fresherflow.in/jobs/acme-1',
  );
});

test('toApplicationsText: a null (or missing) opportunity renders Listing removed / unknown, no url segment', () => {
  assert.equal(
    toApplicationsText(result({ applications: [application({ opportunity: null })] })),
    '1 application:\n- Listing removed at unknown — APPLIED',
  );
  assert.equal(
    toApplicationsText(result({ applications: [{ id: 'x', stage: 'INTERVIEW' }] })),
    '1 application:\n- Listing removed at unknown — INTERVIEW',
  );
});

test('toApplicationsText: ?? keeps empty-string title/company; url segment keys off truthiness', () => {
  const text = toApplicationsText(result({
    applications: [
      application({ opportunity: { title: '', company: '', url: '' } }),
      application({ id: 'app-2', stage: '', opportunity: { title: 'B', company: 'C', url: ' ' } }),
    ],
    total: 2,
  }));
  assert.deepEqual(text.split('\n').slice(1), [
    '-  at  — APPLIED',
    '- B at C —  —  ',
  ]);
});

test('toApplicationsText: empty applications shows the no-records line even when total is positive', () => {
  assert.equal(
    toApplicationsText(result({ applications: [], total: 5 })),
    'No FresherFlow application records on this account.',
  );
});

test('toApplicationsText: header pluralizes by total as given; preview caps at 10; hasMore hints page + 1', () => {
  const many = Array.from({ length: 12 }, (_, i) => application({ id: 'app-' + (i + 1), stage: 'S' + (i + 1) }));
  const text = toApplicationsText(result({ applications: many, total: 30, page: 2, hasMore: true }));
  const lines = text.split('\n');
  assert.equal(lines[0], '30 applications:');
  assert.equal(lines.length, 12); // header + 10 preview lines + hint
  assert.equal(lines[1].startsWith('- Frontend Developer at Acme — S1'), true);
  assert.equal(lines[10].startsWith('- Frontend Developer at Acme — S10'), true);
  assert.equal(lines[11], '(More available — ask for page 3.)');

  assert.equal(toApplicationsText(result({ total: 0 })).split('\n')[0], '0 applications:');
  assert.equal(toApplicationsText(result({ hasMore: false })).includes('More available'), false);
});
