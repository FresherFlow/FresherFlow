import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

const { buildJobsQuery } = await loadModule('tools/get-jobs.ts', 'src');

// buildJobsQuery is the pure conditional-spread construction the get_jobs
// handler inline-built before the extraction, lifted verbatim: truthiness
// guards for most fields, !== undefined for passoutYear/maxExperienceYears,
// and fresherOnly normalised to the literal true. Keys are absent (not
// undefined-valued) when a guard fails; matchesJobFilters treats absent
// and undefined alike, but these tests pin the exact shapes produced.

test('buildJobsQuery is exported from tools/get-jobs.ts', () => {
  assert.equal(typeof buildJobsQuery, 'function');
});

test('empty input builds an empty query with no keys at all', () => {
  const query = buildJobsQuery({});
  assert.deepEqual(query, {});
  assert.deepEqual(Object.keys(query), []);
});

test('explicitly undefined fields are absent keys, not undefined-valued keys', () => {
  const query = buildJobsQuery({
    q: undefined, city: undefined, company: undefined, type: undefined,
    category: undefined, employmentType: undefined, recruitmentMethod: undefined,
    degree: undefined, passoutYear: undefined, roleFamily: undefined,
    fresherOnly: undefined, maxExperienceYears: undefined, skill: undefined,
    workMode: undefined, postedWithinDays: undefined, closesWithinDays: undefined,
    sort: undefined, page: undefined, limit: undefined,
  });
  assert.deepEqual(query, {});
  assert.deepEqual(Object.keys(query), []);
});

// --- each dimension alone -------------------------------------------------------

const ALONE = [
  ['q', 'python developer'],
  ['city', 'Hyderabad'],
  ['company', 'Infosys'],
  ['type', 'walk-in'],
  ['category', 'remote'],
  ['employmentType', 'PART_TIME'],
  ['recruitmentMethod', 'WALK_IN'],
  ['degree', 'DEGREE'],
  ['passoutYear', 2026],
  ['roleFamily', 'data'],
  ['fresherOnly', true],
  ['maxExperienceYears', 2],
  ['skill', 'react'],
  ['workMode', 'REMOTE'],
  ['postedWithinDays', 7],
  ['closesWithinDays', 14],
  ['sort', 'closing-soon'],
  ['page', 3],
  ['limit', 50],
];

for (const [field, value] of ALONE) {
  test(`forwards ${field} alone, and nothing else`, () => {
    const query = buildJobsQuery({ [field]: value });
    assert.deepEqual(query, { [field]: value });
    assert.deepEqual(Object.keys(query), [field]);
  });
}

test('combined input forwards every dimension, drops response_format, in spread order', () => {
  const query = buildJobsQuery({
    q: 'python developer', city: 'Hyderabad', company: 'Infosys', type: 'walk-in',
    category: 'remote', employmentType: 'PART_TIME', recruitmentMethod: 'WALK_IN',
    degree: 'DEGREE', passoutYear: 2026, roleFamily: 'data', fresherOnly: true,
    maxExperienceYears: 2, skill: 'react', workMode: 'REMOTE',
    postedWithinDays: 7, closesWithinDays: 14, sort: 'closing-soon',
    page: 3, limit: 50, response_format: 'json',
  });
  assert.deepEqual(query, {
    q: 'python developer', city: 'Hyderabad', company: 'Infosys', type: 'walk-in',
    category: 'remote', employmentType: 'PART_TIME', recruitmentMethod: 'WALK_IN',
    degree: 'DEGREE', passoutYear: 2026, roleFamily: 'data', fresherOnly: true,
    maxExperienceYears: 2, skill: 'react', workMode: 'REMOTE',
    postedWithinDays: 7, closesWithinDays: 14, sort: 'closing-soon',
    page: 3, limit: 50,
  });
  assert.deepEqual(Object.keys(query), [
    'q', 'city', 'company', 'type', 'category', 'employmentType', 'recruitmentMethod',
    'degree', 'passoutYear', 'roleFamily', 'fresherOnly', 'maxExperienceYears', 'skill',
    'workMode', 'postedWithinDays', 'closesWithinDays', 'sort', 'page', 'limit',
  ]);
  assert.equal('response_format' in query, false);
});

// --- falsy handling, per guard class as implemented ------------------------------

for (const field of [
  'q', 'city', 'company', 'type', 'category', 'employmentType', 'recruitmentMethod',
  'degree', 'roleFamily', 'skill', 'workMode', 'sort',
]) {
  test(`${field}: '' is falsy-guarded out (absent key), as implemented`, () => {
    const query = buildJobsQuery({ [field]: '' });
    assert.deepEqual(query, {});
    assert.equal(field in query, false);
  });
}

for (const field of ['postedWithinDays', 'closesWithinDays', 'page', 'limit']) {
  test(`${field}: 0 is truthiness-guarded out (absent key), as implemented`, () => {
    const query = buildJobsQuery({ [field]: 0 });
    assert.deepEqual(query, {});
    assert.equal(field in query, false);
  });
}

test('passoutYear is !== undefined-guarded, so 0 is forwarded', () => {
  assert.deepEqual(buildJobsQuery({ passoutYear: 0 }), { passoutYear: 0 });
});

test('maxExperienceYears is !== undefined-guarded, so 0 is forwarded', () => {
  assert.deepEqual(buildJobsQuery({ maxExperienceYears: 0 }), { maxExperienceYears: 0 });
});

test('both !== undefined-guarded zeros survive together', () => {
  assert.deepEqual(
    buildJobsQuery({ passoutYear: 0, maxExperienceYears: 0 }),
    { passoutYear: 0, maxExperienceYears: 0 },
  );
});

test('!== undefined guards forward null as implemented (unreachable via the zod schema)', () => {
  assert.deepEqual(buildJobsQuery({ passoutYear: null }), { passoutYear: null });
  assert.deepEqual(buildJobsQuery({ maxExperienceYears: null }), { maxExperienceYears: null });
});

test('fresherOnly: false is omitted; any truthy value becomes the literal true', () => {
  const off = buildJobsQuery({ fresherOnly: false });
  assert.deepEqual(off, {});
  assert.equal('fresherOnly' in off, false);
  assert.deepEqual(buildJobsQuery({ fresherOnly: true }), { fresherOnly: true });
  // The handler spreads { fresherOnly: true }, not the input value.
  assert.deepEqual(buildJobsQuery({ fresherOnly: 1 }), { fresherOnly: true });
});

// --- unknown / extra input keys ----------------------------------------------------

test('response_format alone builds {} and never reaches the query', () => {
  assert.deepEqual(buildJobsQuery({ response_format: 'json' }), {});
  assert.deepEqual(buildJobsQuery({ response_format: 'markdown', q: 'react' }), { q: 'react' });
});

test('unknown extra keys are ignored, alone and alongside real fields', () => {
  assert.deepEqual(buildJobsQuery({ bogus: 'x', unknown: 123 }), {});
  assert.deepEqual(buildJobsQuery({ nested: { city: 'Hyderabad' } }), {});
  assert.deepEqual(
    buildJobsQuery({ q: 'react', extra: true, filters: { limit: 5 } }),
    { q: 'react' },
  );
});

// --- verbatim passthrough ------------------------------------------------------------

test('values are forwarded verbatim: no trimming or case folding in the builder', () => {
  // Trimming is the zod schema's job; the builder only guards and copies.
  assert.deepEqual(buildJobsQuery({ q: '  Python   Developer ' }), { q: '  Python   Developer ' });
  assert.deepEqual(buildJobsQuery({ city: 'HyderABAD' }), { city: 'HyderABAD' });
  // A whitespace-only string is truthy, so it is forwarded as implemented.
  assert.deepEqual(buildJobsQuery({ q: '   ' }), { q: '   ' });
});

// --- purity -----------------------------------------------------------------------------

test('pure: input is not mutated and the result is a fresh object', () => {
  const input = { q: 'react', city: 'Hyderabad', passoutYear: 2026, fresherOnly: true, limit: 5 };
  const before = JSON.stringify(input);
  const query = buildJobsQuery(input);
  assert.equal(JSON.stringify(input), before);
  assert.notStrictEqual(query, input);
  query.q = 'changed';
  query.page = 9;
  assert.equal(JSON.stringify(input), before);
  assert.notStrictEqual(buildJobsQuery(input), buildJobsQuery(input));
});
