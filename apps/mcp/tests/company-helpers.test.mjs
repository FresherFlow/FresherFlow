import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

const {
  slugifyCompany, toCompanyRef, toCompanyRefs, matchCompany,
  resolveCompanySlug, companyPageUrl, companyFromShard, liveCompanyJobs,
} = await loadModule('cdn/companies.ts', 'src');

const NOW = Date.parse('2026-12-07T00:00:00.000Z');
const iso = (ms) => new Date(ms).toISOString();

function ref(name, slug, extra = {}) {
  return { name, slug, url: null, logoUrl: null, ...extra };
}

function row(overrides = {}) {
  return {
    id: 'job-1', slug: 'job-1', status: 'PUBLISHED', type: 'job',
    title: 'Software Developer', company: 'Acme',
    locations: [], employmentTypes: [], workMode: null, category: 'EMPLOYMENT',
    recruitmentMethod: 'REGULAR', requiredSkills: [], allowedDegrees: [],
    allowedPassoutYears: [], experienceMin: null, experienceMax: null,
    postedAt: '2026-12-01T00:00:00.000Z', expiresAt: null,
    ...overrides,
  };
}

// --- slugifyCompany: the slug derivation shared by toCompanyRef and the
// shard fallback in getCompanyJobs -------------------------------------------

test('slugifyCompany: lowercases and joins non-alphanumeric runs with one dash', () => {
  assert.equal(slugifyCompany('Infosys Limited'), 'infosys-limited');
  assert.equal(slugifyCompany('AT&T'), 'at-t');
  assert.equal(slugifyCompany("O'Brien"), 'o-brien');
  assert.equal(slugifyCompany('a_b'), 'a-b');
  assert.equal(slugifyCompany('Acme--Inc'), 'acme-inc');
  assert.equal(slugifyCompany('ABC123'), 'abc123');
});

test('slugifyCompany: trims the input and strips one leading/trailing dash, as implemented', () => {
  assert.equal(slugifyCompany('  Acme Corp  '), 'acme-corp');
  assert.equal(slugifyCompany('-Acme-'), 'acme');
  assert.equal(slugifyCompany('--Acme--'), 'acme');
});

test('slugifyCompany: no alphanumeric characters slugifies to empty', () => {
  assert.equal(slugifyCompany(''), '');
  assert.equal(slugifyCompany('   '), '');
  assert.equal(slugifyCompany('!!!'), '');
  assert.equal(slugifyCompany('---'), '');
});

test('slugifyCompany: non-ASCII letters are separators, as implemented', () => {
  assert.equal(slugifyCompany('Café'), 'caf');
  assert.equal(slugifyCompany('naïve.co'), 'na-ve-co');
});

// --- toCompanyRef: one directory/shard record -> CompanyRef -------------------

test('toCompanyRef: a full record keeps its fields, trimmed', () => {
  assert.deepEqual(
    toCompanyRef({ name: ' Acme Corp ', slug: ' custom-slug ', url: 'https://acme.example', logo_url: 'https://acme.example/logo.png' }),
    { name: 'Acme Corp', slug: 'custom-slug', url: 'https://acme.example', logoUrl: 'https://acme.example/logo.png' },
  );
});

test('toCompanyRef: a missing or blank slug is derived from the name', () => {
  assert.deepEqual(toCompanyRef({ name: 'Infosys Limited' }),
    { name: 'Infosys Limited', slug: 'infosys-limited', url: null, logoUrl: null });
  assert.deepEqual(toCompanyRef({ name: 'Infosys', slug: '   ' }),
    { name: 'Infosys', slug: 'infosys', url: null, logoUrl: null });
  assert.deepEqual(toCompanyRef({ name: 'Infosys', slug: 42 }),
    { name: 'Infosys', slug: 'infosys', url: null, logoUrl: null });
});

test('toCompanyRef: a provided slug is kept verbatim after trimming - no lowercasing or sanitising, as implemented', () => {
  assert.equal(toCompanyRef({ name: 'Infosys', slug: 'Infosys' }).slug, 'Infosys');
  assert.equal(toCompanyRef({ name: 'Infosys', slug: 'a/b c' }).slug, 'a/b c');
  assert.equal(toCompanyRef({ name: 'Infosys', slug: '!!!' }).slug, '!!!');
});

test('toCompanyRef: url and logo_url pass through asNullableText verbatim; nothing parses or validates them, as implemented', () => {
  // Subdomains, ports and even non-URL strings are kept byte-for-byte.
  assert.equal(toCompanyRef({ name: 'Acme', url: 'acme.example:8080/careers' }).url, 'acme.example:8080/careers');
  assert.equal(toCompanyRef({ name: 'Acme', url: 'not a url at all' }).url, 'not a url at all');
  assert.equal(toCompanyRef({ name: 'Acme', url: 42 }).url, null);
  assert.equal(toCompanyRef({ name: 'Acme', url: '' }).url, null);
  // Whitespace-only survives: asNullableText rejects only the empty string.
  assert.equal(toCompanyRef({ name: 'Acme', url: ' ' }).url, ' ');
  // The directory key is snake_case logo_url; a camelCase logoUrl is ignored.
  assert.equal(toCompanyRef({ name: 'Acme', logoUrl: 'https://x/y.png' }).logoUrl, null);
  assert.equal(toCompanyRef({ name: 'Acme', logo_url: 'https://x/y.png' }).logoUrl, 'https://x/y.png');
});

test('toCompanyRef: non-objects and nameless records are rejected', () => {
  assert.equal(toCompanyRef(null), null);
  assert.equal(toCompanyRef(undefined), null);
  assert.equal(toCompanyRef('Acme'), null);
  assert.equal(toCompanyRef(42), null);
  assert.equal(toCompanyRef(true), null);
  assert.equal(toCompanyRef([]), null);
  assert.equal(toCompanyRef({}), null);
  assert.equal(toCompanyRef({ slug: 'acme' }), null);
  assert.equal(toCompanyRef({ name: 42, slug: 'acme' }), null);
  assert.equal(toCompanyRef({ name: '   ', slug: 'acme' }), null);
});

test('toCompanyRef: a name that slugifies to nothing and has no slug is rejected', () => {
  assert.equal(toCompanyRef({ name: '!!!' }), null);
  assert.equal(toCompanyRef({ name: '!!!', slug: '' }), null);
});

// --- toCompanyRefs: the companies.json directory list -------------------------

test('toCompanyRefs: non-array payloads map to an empty directory', () => {
  assert.deepEqual(toCompanyRefs(null), []);
  assert.deepEqual(toCompanyRefs(undefined), []);
  assert.deepEqual(toCompanyRefs({}), []);
  assert.deepEqual(toCompanyRefs('Acme'), []);
  assert.deepEqual(toCompanyRefs(42), []);
  assert.deepEqual(toCompanyRefs([]), []);
});

test('toCompanyRefs: invalid entries are dropped, order is kept, duplicates are not removed, as implemented', () => {
  const acme = { name: 'Acme', slug: 'acme', url: null, logoUrl: null };
  assert.deepEqual(
    toCompanyRefs([{ name: 'Acme' }, null, 'junk', { name: '  ' }, { name: 'Beta Inc' }, { name: 'Acme' }]),
    [acme, { name: 'Beta Inc', slug: 'beta-inc', url: null, logoUrl: null }, acme],
  );
});

// --- matchCompany: exact slug, then exact name, then name substring ----------

const DIRECTORY = [
  ref('Infosys Limited', 'infosys-ltd'),
  ref('Infosys', 'infosys-bpo'),
  ref('Acme Corp', 'acme'),
];

test('matchCompany: an exact slug wins over another company exact name', () => {
  const companies = [ref('Acme', 'zeta'), ref('Zeta', 'acme')];
  assert.equal(matchCompany(companies, 'acme'), companies[1]);
});

test('matchCompany: an exact name wins over an earlier substring match', () => {
  assert.equal(matchCompany(DIRECTORY, 'Infosys'), DIRECTORY[1]);
  assert.equal(matchCompany(DIRECTORY, 'infosys limited'), DIRECTORY[0]);
});

test('matchCompany: substring falls back to the first containing name in directory order', () => {
  assert.equal(matchCompany(DIRECTORY, 'info'), DIRECTORY[0]);
  assert.equal(matchCompany(DIRECTORY, 'corp'), DIRECTORY[2]);
});

test('matchCompany: every tier is case-insensitive and the query is trimmed', () => {
  assert.equal(matchCompany(DIRECTORY, '  INFOSYS  '), DIRECTORY[1]);
  assert.equal(matchCompany([ref('Acme', 'AcMe')], 'acme').slug, 'AcMe');
  assert.equal(matchCompany(DIRECTORY, 'LIMITED'), DIRECTORY[0]);
});

test('matchCompany: the slug form of a name does not match the name tiers, as implemented', () => {
  // Matching never slugifies the query: only the shard fallback does.
  const companies = [ref('Infosys Limited', 'xyz')];
  assert.equal(matchCompany(companies, 'infosys-limited'), null);
});

test('matchCompany: slug substrings are not matched - substring is name-only, as implemented', () => {
  const companies = [ref('Acme', 'acme-corp')];
  assert.equal(matchCompany(companies, 'corp'), null);
  assert.equal(matchCompany(companies, 'acme-corp'), companies[0]);
});

test('matchCompany: blank queries, empty directories and misses return null', () => {
  assert.equal(matchCompany(DIRECTORY, ''), null);
  assert.equal(matchCompany(DIRECTORY, '   '), null);
  assert.equal(matchCompany([], 'acme'), null);
  assert.equal(matchCompany(DIRECTORY, 'nonexistent'), null);
});

// --- resolveCompanySlug: directory slug, else a slugified guess ---------------

test('resolveCompanySlug: a matched company contributes its slug verbatim', () => {
  assert.equal(resolveCompanySlug(ref('Infosys Limited', 'infosys'), 'anything'), 'infosys');
  assert.equal(resolveCompanySlug(ref('Infosys', 'Infosys'), 'whatever'), 'Infosys');
});

test('resolveCompanySlug: without a match the query is slugified, as implemented', () => {
  assert.equal(resolveCompanySlug(null, 'Infosys Limited'), 'infosys-limited');
  assert.equal(resolveCompanySlug(null, '  ACME  '), 'acme');
  assert.equal(resolveCompanySlug(null, 'AT&T'), 'at-t');
});

test('resolveCompanySlug: an unslugifiable query resolves to empty, which the caller treats as not found', () => {
  assert.equal(resolveCompanySlug(null, ''), '');
  assert.equal(resolveCompanySlug(null, '!!!'), '');
});

// --- companyPageUrl: the canonical FresherFlow company page -------------------

test('companyPageUrl: builds the page from siteUrl and the encoded slug', () => {
  assert.equal(companyPageUrl(ref('Acme', 'acme'), 'https://fresherflow.in'), 'https://fresherflow.in/companies/acme');
  assert.equal(companyPageUrl(ref('Acme', 'acme'), ''), '/companies/acme');
  assert.equal(companyPageUrl(ref('A B&C', 'a b&c'), 'https://x.in'), 'https://x.in/companies/a%20b%26c');
  assert.equal(companyPageUrl(ref('A/B', 'a/b'), 'https://x.in'), 'https://x.in/companies/a%2Fb');
});

test('companyPageUrl: no company, no page', () => {
  assert.equal(companyPageUrl(null, 'https://fresherflow.in'), null);
  assert.equal(companyPageUrl(null, ''), null);
});

// --- companyFromShard: directory match, else the shard own identity -----------

test('companyFromShard: a directory match always wins over the shard fields', () => {
  const matched = ref('Acme', 'acme');
  assert.equal(companyFromShard(matched, { company: 'Shard Co', slug: 'shard-co' }), matched);
  assert.equal(companyFromShard(matched, {}), matched);
});

test('companyFromShard: without a match the company is built from the shard fields', () => {
  assert.deepEqual(companyFromShard(null, { company: 'Shard Co', slug: 'shard-co' }),
    { name: 'Shard Co', slug: 'shard-co', url: null, logoUrl: null });
  assert.deepEqual(companyFromShard(null, { company: ' Shard Co ' }),
    { name: 'Shard Co', slug: 'shard-co', url: null, logoUrl: null });
});

test('companyFromShard: a shard with no usable company name yields no company, as implemented', () => {
  assert.equal(companyFromShard(null, {}), null);
  assert.equal(companyFromShard(null, { slug: 'shard-co' }), null);
  assert.equal(companyFromShard(null, { company: 42, slug: 'shard-co' }), null);
  assert.equal(companyFromShard(null, { company: '   ' }), null);
});

// --- liveCompanyJobs: live filter, newest first, capped summary mapping -------

test('liveCompanyJobs: non-array and empty inputs return no jobs, as implemented', () => {
  const empty = { jobs: [], total: 0, truncated: false };
  assert.deepEqual(liveCompanyJobs(undefined, NOW, ''), empty);
  assert.deepEqual(liveCompanyJobs(null, NOW, ''), empty);
  assert.deepEqual(liveCompanyJobs({}, NOW, ''), empty);
  assert.deepEqual(liveCompanyJobs('jobs', NOW, ''), empty);
  assert.deepEqual(liveCompanyJobs([], NOW, ''), empty);
});

test('liveCompanyJobs: only published, unexpired rows are returned', () => {
  const result = liveCompanyJobs([
    row({ id: 'live' }),
    row({ id: 'draft', status: 'DRAFT' }),
    row({ id: 'missing-status', status: undefined }),
    row({ id: 'expired', expiresAt: iso(NOW - 1000) }),
    row({ id: 'expires-now', expiresAt: iso(NOW) }),
    row({ id: 'bad-deadline', expiresAt: 'not-a-date' }),
    row({ id: 'closes-soon', expiresAt: iso(NOW + 1000) }),
  ], NOW, '');
  assert.deepEqual(result.jobs.map((job) => job.id), ['live', 'closes-soon']);
  assert.equal(result.total, 2);
  assert.equal(result.truncated, false);
});

test('liveCompanyJobs: newest postedAt first, undated last', () => {
  const result = liveCompanyJobs([
    row({ id: 'undated', postedAt: null }),
    row({ id: 'old', postedAt: '2026-11-01T00:00:00.000Z' }),
    row({ id: 'new', postedAt: '2026-12-06T00:00:00.000Z' }),
    row({ id: 'bad-date', postedAt: 'not-a-date' }),
    row({ id: 'mid', postedAt: '2026-12-01T00:00:00.000Z' }),
  ], NOW, '');
  assert.deepEqual(result.jobs.map((job) => job.id), ['new', 'mid', 'old', 'undated', 'bad-date']);
});

test('liveCompanyJobs: equal postedAt keeps input order (stable sort, no tie-break), as implemented', () => {
  const rows = [row({ id: 'a' }), row({ id: 'b' }), row({ id: 'c' })];
  const result = liveCompanyJobs(rows, NOW, '');
  assert.deepEqual(result.jobs.map((job) => job.id), ['a', 'b', 'c']);
});

test('liveCompanyJobs: sorts a copy and leaves the shard rows in their original order', () => {
  const rows = [
    row({ id: 'old', postedAt: '2026-11-01T00:00:00.000Z' }),
    row({ id: 'new', postedAt: '2026-12-06T00:00:00.000Z' }),
  ];
  liveCompanyJobs(rows, NOW, '');
  assert.deepEqual(rows.map((entry) => entry.id), ['old', 'new']);
});

test('liveCompanyJobs: the limit caps returned jobs, counts every live job, and flags truncation', () => {
  const rows = [
    row({ id: 'oldest', postedAt: '2026-11-01T00:00:00.000Z' }),
    row({ id: 'newest', postedAt: '2026-12-06T00:00:00.000Z' }),
    row({ id: 'middle', postedAt: '2026-12-01T00:00:00.000Z' }),
  ];
  const capped = liveCompanyJobs(rows, NOW, '', 2);
  assert.deepEqual(capped.jobs.map((job) => job.id), ['newest', 'middle']);
  assert.equal(capped.total, 3);
  assert.equal(capped.truncated, true);

  const exact = liveCompanyJobs(rows, NOW, '', 3);
  assert.equal(exact.jobs.length, 3);
  assert.equal(exact.truncated, false);
});

test('liveCompanyJobs: a zero limit returns no jobs but still counts and flags, as implemented', () => {
  const result = liveCompanyJobs([row({ id: 'only' })], NOW, '', 0);
  assert.deepEqual(result.jobs, []);
  assert.equal(result.total, 1);
  assert.equal(result.truncated, true);
});

test('liveCompanyJobs: the default limit is 50 live jobs, newest kept', () => {
  // job-0 is newest (postedAt decreases with the index); input is reversed so
  // the result order can only come from the sort.
  const rows = Array.from({ length: 51 }, (_, i) => row({
    id: `job-${i}`,
    postedAt: iso(NOW - i * 1000),
  })).reverse();
  const result = liveCompanyJobs(rows, NOW, '');
  assert.equal(result.total, 51);
  assert.equal(result.jobs.length, 50);
  assert.equal(result.truncated, true);
  assert.equal(result.jobs[0].id, 'job-0');
  assert.equal(result.jobs[49].id, 'job-49');
});

test('liveCompanyJobs: rows are mapped through toJobSummary with the caller siteUrl', () => {
  const result = liveCompanyJobs([row({ id: 'x', slug: 'acme-dev' })], NOW, 'https://fresherflow.in');
  assert.equal(result.jobs[0].id, 'x');
  assert.equal(result.jobs[0].slug, 'acme-dev');
  assert.equal(result.jobs[0].url, 'https://fresherflow.in/jobs/acme-dev');
});