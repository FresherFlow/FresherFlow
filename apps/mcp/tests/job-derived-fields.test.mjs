import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

/**
 * Characterization of two thinly/never-tested pure derivations in
 * src/cdn/jobs.ts (adjacent at jobs.ts:181-228):
 *   deriveRoleFamily — previously a single 6-assertion test in
 *     job-search.test.mjs (no government/software branch, no
 *     skills/jobFunction-only inputs). Feeds the roleFamily filter in
 *     matchesJobFilters and the +2 family score in similarJobsFor.
 *   lastCheckedAtOf — no test mentioned it at all.
 * Branch order as implemented: government (sector/details) > cybersecurity
 * > qa-testing > data > cloud-devops > it-support > software-development
 * > null, matched against lowercased "title jobFunction skills" text.
 */

const { deriveRoleFamily, lastCheckedAtOf } = await loadModule('cdn/jobs.ts', 'src');

// --- deriveRoleFamily: government gate (untested branch) ----------------------

test('deriveRoleFamily: government sector or present governmentJobDetails wins over every title signal', () => {
  assert.equal(deriveRoleFamily({ sector: 'GOVERNMENT', title: 'Software Developer' }), 'government');
  assert.equal(deriveRoleFamily({ sector: 'government', title: 'Software Developer' }), 'government');
  assert.equal(deriveRoleFamily({ governmentJobDetails: {}, title: 'Software Developer' }), 'government');
  // null details is "absent" (!== null && !== undefined), so it falls through.
  assert.equal(
    deriveRoleFamily({ sector: 'PRIVATE', governmentJobDetails: null, title: 'Software Developer' }),
    'software-development',
  );
});

// --- deriveRoleFamily: branch ordering ----------------------------------------

test('deriveRoleFamily: cybersecurity is checked before qa/software', () => {
  assert.equal(deriveRoleFamily({ title: 'Cybersecurity Analyst' }), 'cybersecurity');
  assert.equal(deriveRoleFamily({ title: 'SOC Analyst' }), 'cybersecurity');
  // Contains both penetration (cyber) and test engineer (qa); cyber wins.
  assert.equal(deriveRoleFamily({ title: 'Penetration Test Engineer' }), 'cybersecurity');
});

test('deriveRoleFamily: qa-testing is checked before data/software', () => {
  assert.equal(deriveRoleFamily({ title: 'QA Data Analyst' }), 'qa-testing');
  assert.equal(deriveRoleFamily({ title: 'Software Test Engineer' }), 'qa-testing');
});

test('deriveRoleFamily: data is checked before cloud/software; cloud before support/software', () => {
  assert.equal(deriveRoleFamily({ title: 'Data Engineer' }), 'data');
  assert.equal(deriveRoleFamily({ title: 'Machine Learning Engineer' }), 'data');
  assert.equal(deriveRoleFamily({ title: 'Cloud Support Engineer' }), 'cloud-devops');
  assert.equal(deriveRoleFamily({ title: 'Platform Engineer' }), 'cloud-devops');
});

// --- deriveRoleFamily: software branch (only indirectly covered before) ------

test('deriveRoleFamily: software-development branch and its substring quirks', () => {
  assert.equal(deriveRoleFamily({ title: 'Software Developer' }), 'software-development');
  assert.equal(deriveRoleFamily({ title: 'Frontend Engineer' }), 'software-development');
  assert.equal(deriveRoleFamily({ title: 'Full Stack Developer' }), 'software-development');
  assert.equal(deriveRoleFamily({ title: 'Android Developer' }), 'software-development');
  // No word boundary on engineer: "Engineering" derives software-development.
  assert.equal(deriveRoleFamily({ title: 'Engineering Manager' }), 'software-development');
  // \bqa\b does not fire inside "QAEngineer", and no other qa alternative
  // matches, so the engineer substring lands it in software-development.
  assert.equal(deriveRoleFamily({ title: 'QAEngineer' }), 'software-development');
});

test('deriveRoleFamily: support phrases derive it-support before software', () => {
  assert.equal(deriveRoleFamily({ title: 'Technical Support Specialist' }), 'it-support');
  assert.equal(deriveRoleFamily({ title: 'Help Desk Analyst' }), 'it-support');
});

// --- deriveRoleFamily: text sources, case, malformed fields -------------------

test('deriveRoleFamily: jobFunction and requiredSkills contribute when the title is generic', () => {
  // Title alone ("Engineer") would be software-development; the skill text
  // is scanned too and cloud-devops is checked earlier.
  assert.equal(
    deriveRoleFamily({ title: 'Engineer', requiredSkills: ['Kubernetes'] }),
    'cloud-devops',
  );
  assert.equal(
    deriveRoleFamily({ title: 'Analyst', jobFunction: 'Machine Learning' }),
    'data',
  );
  assert.equal(
    deriveRoleFamily({ title: 'Associate', jobFunction: 'Information Security' }),
    'cybersecurity',
  );
});

test('deriveRoleFamily: case-insensitive text; non-string/non-array fields contribute nothing', () => {
  assert.equal(deriveRoleFamily({ title: 'DATA ANALYST' }), 'data');
  // asText drops non-strings; asTextList drops a bare string skill list.
  assert.equal(deriveRoleFamily({ title: 123, jobFunction: null, requiredSkills: 'Kubernetes' }), null);
  assert.equal(deriveRoleFamily({ title: 'Engineer', requiredSkills: 'Kubernetes' }), 'software-development');
});

test('deriveRoleFamily: empty and unclassified items derive null (the filter "other" bucket)', () => {
  assert.equal(deriveRoleFamily({}), null);
  assert.equal(deriveRoleFamily({ title: 'HR Executive', jobFunction: 'Human Resources' }), null);
});

// --- lastCheckedAtOf: field priority and fallbacks ----------------------------

test('lastCheckedAtOf: field priority is lastCheckedAt, checkedAt, applicationCheckedAt, employerPageCheckedAt', () => {
  assert.equal(
    lastCheckedAtOf({
      lastCheckedAt: '2026-01-01T00:00:00Z',
      checkedAt: '2026-01-02T00:00:00Z',
      applicationCheckedAt: '2026-01-03T00:00:00Z',
      employerPageCheckedAt: '2026-01-04T00:00:00Z',
    }),
    '2026-01-01T00:00:00Z',
  );
  assert.equal(
    lastCheckedAtOf({
      checkedAt: '2026-01-02T00:00:00Z',
      applicationCheckedAt: '2026-01-03T00:00:00Z',
      employerPageCheckedAt: '2026-01-04T00:00:00Z',
    }),
    '2026-01-02T00:00:00Z',
  );
  assert.equal(
    lastCheckedAtOf({
      applicationCheckedAt: '2026-01-03T00:00:00Z',
      employerPageCheckedAt: '2026-01-04T00:00:00Z',
    }),
    '2026-01-03T00:00:00Z',
  );
  assert.equal(
    lastCheckedAtOf({ employerPageCheckedAt: '2026-01-04T00:00:00Z' }),
    '2026-01-04T00:00:00Z',
  );
});

test('lastCheckedAtOf: empty, null and non-string values are skipped to the next field', () => {
  assert.equal(lastCheckedAtOf({ lastCheckedAt: '', checkedAt: '2026-01-02T00:00:00Z' }), '2026-01-02T00:00:00Z');
  assert.equal(lastCheckedAtOf({ lastCheckedAt: null, checkedAt: 1767225600, applicationCheckedAt: '2026-01-03T00:00:00Z' }), '2026-01-03T00:00:00Z');
  assert.equal(lastCheckedAtOf({}), null);
  assert.equal(lastCheckedAtOf({ lastCheckedAt: null, checkedAt: null }), null);
});

test('lastCheckedAtOf: values pass through verbatim (no trim, no date parsing)', () => {
  // asNullableText keeps whitespace-only strings, and the value is returned
  // exactly as stored — this function never parses or normalises it.
  assert.equal(lastCheckedAtOf({ lastCheckedAt: ' ' }), ' ');
  assert.equal(lastCheckedAtOf({ lastCheckedAt: ' 2026-01-01 ' }), ' 2026-01-01 ');
  assert.equal(lastCheckedAtOf({ lastCheckedAt: 'not-a-date' }), 'not-a-date');
});
