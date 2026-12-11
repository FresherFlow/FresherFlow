import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

const {
  getJobs, getJob, toJobSummary, deriveRoleFamily, fresherEligibleOf,
  applicationStatusOf, queryTokens, scoreJobQuery,
} = await loadModule('cdn/jobs.ts', 'src');

let fixture = [];
let detailFixture = null;
let originSeq = 0;

function stubCatalog() {
  globalThis.fetch = async (url) => {
    const path = String(url);
    const body = path.includes('/feeds/feed-index.json')
      ? { opportunities: fixture }
      : detailFixture;
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  // Fresh origin per scenario: the module caches the index per catalog origin.
  originSeq += 1;
  return `https://cdn-${originSeq}.example.test`;
}

function item(overrides = {}) {
  return {
    id: 'job-1', slug: 'job-1', status: 'PUBLISHED', type: 'job',
    title: 'Software Developer', company: 'Acme', locations: ['Bengaluru'],
    employmentTypes: ['FULL_TIME'], recruitmentMethod: 'REGULAR', workMode: 'ONSITE',
    category: 'EMPLOYMENT', sector: 'PRIVATE', jobFunction: null,
    requiredSkills: [], allowedDegrees: [], allowedPassoutYears: [],
    experienceMin: 0, experienceMax: null,
    postedAt: '2026-12-01T00:00:00.000Z', publishedAt: '2026-12-01T01:00:00.000Z',
    updatedAt: '2026-12-05T00:00:00.000Z', expiresAt: null,
    applyLink: 'https://example.com/apply', companyLogoUrl: null,
    salaryRange: null, salaryPeriod: null,
    ...overrides,
  };
}

test('one q call expands synonyms instead of needing per-keyword searches', async () => {
  stubCatalog();
  fixture = [
    item({ id: 'dev', slug: 'dev', title: 'Frontend Developer', requiredSkills: ['React'] }),
    item({ id: 'eng', slug: 'eng', title: 'Backend Engineer', requiredSkills: ['Node.js'] }),
    item({ id: 'mkt', slug: 'mkt', title: 'Marketing Manager', requiredSkills: ['SEO'] }),
  ];
  const result = await getJobs({ q: 'software developer', limit: 10 }, stubCatalogOrigin());
  const ids = result.jobs.map((j) => j.id);
  assert.ok(ids.includes('dev') && ids.includes('eng'), `expected both synonym roles, got ${ids}`);
  assert.ok(!ids.includes('mkt'));
});

// helper defined after use in test registration is fine at call time (function hoisting)
function stubCatalogOrigin() {
  originSeq += 1;
  return `https://cdn-x${originSeq}.example.test`;
}

test('broad "latest IT jobs" matches tech roles without keyword guessing', async () => {
  fixture = [
    item({ id: 'sw', slug: 'sw', title: 'Java Developer' }),
    item({ id: 'qa', slug: 'qa', title: 'QA Test Engineer' }),
    item({ id: 'mkt', slug: 'mkt', title: 'HR Executive', jobFunction: 'Human Resources' }),
  ];
  const result = await getJobs({ q: 'latest IT jobs', limit: 10 }, stubCatalogOrigin());
  const ids = result.jobs.map((j) => j.id);
  assert.ok(ids.includes('sw') && ids.includes('qa'), `got ${ids}`);
  assert.ok(!ids.includes('mkt'));
  assert.deepEqual(queryTokens('latest IT jobs for freshers'), ['it']);
});

test('q matches required skills, and java does not match javascript', async () => {
  const pythonJob = item({ id: 'py', slug: 'py', title: 'Graduate Trainee', requiredSkills: ['Python', 'Django'] });
  assert.ok(scoreJobQuery(pythonJob, ['python']) > 0);
  const jsJob = item({ id: 'js', slug: 'js', title: 'Frontend Developer', requiredSkills: ['JavaScript'] });
  assert.equal(scoreJobQuery(jsJob, ['java']), 0);
  const javaJob = item({ id: 'jv', slug: 'jv', title: 'Backend Developer', requiredSkills: ['Java'] });
  assert.ok(scoreJobQuery(javaJob, ['java']) > 0);
});

test('q matches rank higher than skill-only matches unless sort=newest is explicit', async () => {
  fixture = [
    item({ id: 'skill-only', slug: 'skill-only', title: 'Graduate Trainee', requiredSkills: ['React'], postedAt: '2026-12-06T00:00:00.000Z' }),
    item({ id: 'title-hit', slug: 'title-hit', title: 'React Developer', requiredSkills: ['React'], postedAt: '2026-12-01T00:00:00.000Z' }),
  ];
  const relevant = await getJobs({ q: 'react', limit: 10 }, stubCatalogOrigin());
  assert.equal(relevant.jobs[0].id, 'title-hit');
  const newest = await getJobs({ q: 'react', limit: 10, sort: 'newest' }, stubCatalogOrigin());
  assert.equal(newest.jobs[0].id, 'skill-only');
});

test('roleFamily derivation and filter, including support-before-software ordering', async () => {
  assert.equal(deriveRoleFamily(item({ title: 'Support Engineer' })), 'it-support');
  assert.equal(deriveRoleFamily(item({ title: 'QA Test Engineer' })), 'qa-testing');
  assert.equal(deriveRoleFamily(item({ title: 'Data Analyst', requiredSkills: ['SQL'] })), 'data');
  assert.equal(deriveRoleFamily(item({ title: 'DevOps Engineer', requiredSkills: ['Kubernetes'] })), 'cloud-devops');
  assert.equal(deriveRoleFamily(item({ title: 'Security Analyst' })), 'cybersecurity');
  assert.equal(deriveRoleFamily(item({ title: 'HR Executive', jobFunction: 'Human Resources' })), null);

  fixture = [
    item({ id: 'data', slug: 'data', title: 'Data Analyst' }),
    item({ id: 'sw', slug: 'sw', title: 'Software Developer' }),
  ];
  const result = await getJobs({ roleFamily: 'data', limit: 10 }, stubCatalogOrigin());
  assert.deepEqual(result.jobs.map((j) => j.id), ['data']);
});

test('fresherOnly keeps only explicit 0-year listings; maxExperienceYears bounds the stated minimum', async () => {
  assert.equal(fresherEligibleOf(item({ experienceMin: 0 })), true);
  assert.equal(fresherEligibleOf(item({ experienceMin: 2 })), false);
  assert.equal(fresherEligibleOf(item({ experienceMin: null })), null);

  fixture = [
    item({ id: 'f0', slug: 'f0', experienceMin: 0 }),
    item({ id: 'f2', slug: 'f2', experienceMin: 2 }),
    item({ id: 'fn', slug: 'fn', experienceMin: null }),
  ];
  const fresher = await getJobs({ fresherOnly: true, limit: 10 }, stubCatalogOrigin());
  assert.deepEqual(fresher.jobs.map((j) => j.id), ['f0']);
  const capped = await getJobs({ maxExperienceYears: 1, limit: 10 }, stubCatalogOrigin());
  assert.deepEqual(capped.jobs.map((j) => j.id).sort(), ['f0', 'fn']);
});

test('freshness fields: updatedAt passthrough and deadline-derived applicationStatus', async () => {
  const now = Date.parse('2026-12-07T00:00:00.000Z');
  assert.equal(applicationStatusOf(item({ expiresAt: '2026-12-01T00:00:00.000Z' }), now), 'CLOSED');
  assert.equal(applicationStatusOf(item({ expiresAt: '2027-01-01T00:00:00.000Z' }), now), 'OPEN');
  assert.equal(applicationStatusOf(item({ expiresAt: null }), now), 'OPEN');

  const summary = toJobSummary(item({ title: 'Data Analyst' }), 'https://fresherflow.in');
  assert.equal(summary.updatedAt, '2026-12-05T00:00:00.000Z');
  assert.equal(summary.publishedAt, '2026-12-01T01:00:00.000Z');
  assert.equal(summary.applicationStatus, 'OPEN');
  assert.equal(summary.fresherEligible, true);
  assert.equal(summary.roleFamily, 'data');
  assert.equal(summary.lastCheckedAt, null);
});

test('getJob returns eligibility/freshness fields and similar jobs', async () => {
  const main = item({ id: 'main', slug: 'main', title: 'Frontend Developer', requiredSkills: ['React', 'TypeScript'] });
  fixture = [
    main,
    item({ id: 'same-co', slug: 'same-co', title: 'Backend Developer', requiredSkills: ['Node.js'] }),
    item({ id: 'same-role', slug: 'same-role', title: 'React Developer', company: 'OtherCo', requiredSkills: ['React'] }),
    item({ id: 'unrelated', slug: 'unrelated', title: 'HR Executive', company: 'OtherCo', requiredSkills: ['Recruitment'] }),
  ];
  detailFixture = { ...main, description: 'Build things.', allowedCourses: ['B.Tech'], allowedSpecializations: [] };
  const job = await getJob('main', stubCatalogOrigin(), 'https://fresherflow.in');
  assert.ok(job);
  assert.equal(job.roleFamily, 'software-development');
  assert.equal(job.fresherEligible, true);
  assert.equal(job.applicationStatus, 'OPEN');
  const similarIds = job.similarJobs.map((s) => s.id);
  assert.ok(similarIds.includes('same-co'), `same-company similar missing: ${similarIds}`);
  assert.ok(similarIds.includes('same-role'), `same-role similar missing: ${similarIds}`);
  assert.ok(!similarIds.includes('unrelated') && !similarIds.includes('main'));
});