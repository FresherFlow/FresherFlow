import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

const { matchesJobFilters } = await loadModule('cdn/jobs.ts', 'src');

const DAY_MS = 86_400_000;
const NOW = Date.parse('2026-12-07T00:00:00.000Z');
const iso = (ms) => new Date(ms).toISOString();

function item(overrides = {}) {
  return {
    id: 'job-1', slug: 'job-1', status: 'PUBLISHED', type: 'job',
    title: 'Software Developer', company: 'Acme', locations: ['Bengaluru'],
    employmentTypes: ['FULL_TIME'], recruitmentMethod: 'REGULAR', workMode: 'ONSITE',
    category: 'EMPLOYMENT', sector: 'PRIVATE', jobFunction: null,
    requiredSkills: [], allowedDegrees: [], allowedPassoutYears: [],
    experienceMin: 0, experienceMax: null,
    postedAt: '2026-12-01T00:00:00.000Z', expiresAt: null,
    ...overrides,
  };
}

test('empty filters pass every job, including one with no fields at all', () => {
  assert.equal(matchesJobFilters(item(), {}, NOW), true);
  assert.equal(matchesJobFilters({}, {}, NOW), true);
  assert.equal(matchesJobFilters(item(), { q: undefined, city: undefined, company: undefined }, NOW), true);
});

test('predicate does not check liveness; getJobs filters live listings before it', () => {
  assert.equal(matchesJobFilters(item({ status: 'DRAFT' }), {}, NOW), true);
  assert.equal(matchesJobFilters(item({ status: undefined }), {}, NOW), true);
});

test('empty-string filters are unset for the falsy-guarded dimensions', () => {
  const sparse = item({ locations: [], company: '', requiredSkills: [] });
  assert.equal(matchesJobFilters(sparse, { city: '', company: '', skill: '', workMode: '' }, NOW), true);
  assert.equal(matchesJobFilters(sparse, { category: '', employmentType: '', recruitmentMethod: '' }, NOW), true);
});

test('q: a scored hit passes and a zero score fails', () => {
  assert.equal(matchesJobFilters(item(), { q: 'software' }, NOW), true);
  assert.equal(matchesJobFilters(item({ title: 'Graduate Trainee', requiredSkills: ['Python'] }), { q: 'python' }, NOW), true);
  assert.equal(matchesJobFilters(item(), { q: 'python' }, NOW), false);
  assert.equal(matchesJobFilters({}, { q: 'software' }, NOW), false);
});

test('q: stopword-only text tokenises to nothing and passes all', () => {
  assert.equal(matchesJobFilters(item({ title: 'HR Executive', jobFunction: 'Human Resources' }), { q: 'latest jobs' }, NOW), true);
});

test('city: case-insensitive substring over listed locations', () => {
  assert.equal(matchesJobFilters(item(), { city: 'beng' }, NOW), true);
  assert.equal(matchesJobFilters(item(), { city: 'BENGALURU' }, NOW), true);
  assert.equal(matchesJobFilters(item({ locations: ['hyderabad'] }), { city: 'Hyder' }, NOW), true);
  assert.equal(matchesJobFilters(item(), { city: 'Hyderabad' }, NOW), false);
  assert.equal(matchesJobFilters(item({ locations: [] }), { city: 'Bengaluru' }, NOW), false);
  assert.equal(matchesJobFilters(item({ locations: null }), { city: 'Bengaluru' }, NOW), false);
});

test('company: case-insensitive substring of the employer name, as implemented', () => {
  assert.equal(matchesJobFilters(item({ company: 'Infosys Limited' }), { company: 'infosys' }, NOW), true);
  assert.equal(matchesJobFilters(item(), { company: 'ACME' }, NOW), true);
  assert.equal(matchesJobFilters(item(), { company: 'acm' }, NOW), true);
  // employer.includes(query): a query longer than the stored name cannot match.
  assert.equal(matchesJobFilters(item({ company: 'Infosys' }), { company: 'infosys bpo' }, NOW), false);
  assert.equal(matchesJobFilters(item({ company: null }), { company: 'Acme' }, NOW), false);
});

test('type=internship: kind or employment types containing intern', () => {
  assert.equal(matchesJobFilters(item({ type: 'internship' }), { type: 'internship' }, NOW), true);
  assert.equal(matchesJobFilters(item({ type: 'Internship' }), { type: 'internship' }, NOW), true);
  assert.equal(matchesJobFilters(item({ employmentTypes: ['INTERNSHIP'] }), { type: 'internship' }, NOW), true);
  assert.equal(matchesJobFilters(item(), { type: 'internship' }, NOW), false);
});

test('type=walk-in: recruitment method or kind containing walk', () => {
  assert.equal(matchesJobFilters(item({ recruitmentMethod: 'WALK_IN' }), { type: 'walk-in' }, NOW), true);
  assert.equal(matchesJobFilters(item({ type: 'Walk-In Drive' }), { type: 'walk-in' }, NOW), true);
  assert.equal(matchesJobFilters(item(), { type: 'walk-in' }, NOW), false);
});

test('type=government (and any other type value): sector or government details', () => {
  assert.equal(matchesJobFilters(item({ sector: 'GOVERNMENT' }), { type: 'government' }, NOW), true);
  assert.equal(matchesJobFilters(item({ sector: 'government' }), { type: 'government' }, NOW), true);
  assert.equal(matchesJobFilters(item({ governmentJobDetails: {} }), { type: 'government' }, NOW), true);
  assert.equal(matchesJobFilters(item({ governmentJobDetails: null, sector: 'PRIVATE' }), { type: 'government' }, NOW), false);
  assert.equal(matchesJobFilters(item({ sector: 'GOVERNMENT' }), { type: 'something-else' }, NOW), true);
});

test('type dispatch is case-sensitive: only exact internship / walk-in take their branches', () => {
  assert.equal(matchesJobFilters(item(), { type: 'INTERNSHIP' }, NOW), false);
  assert.equal(matchesJobFilters(item({ sector: 'GOVERNMENT' }), { type: 'INTERNSHIP' }, NOW), true);
  assert.equal(matchesJobFilters(item({ recruitmentMethod: 'WALK_IN' }), { type: 'WALK-IN' }, NOW), false);
});

test('degree: exact upper-case bucket; an empty bucket list is open to every level', () => {
  assert.equal(matchesJobFilters(item({ allowedDegrees: [] }), { degree: 'PG' }, NOW), true);
  assert.equal(matchesJobFilters(item({ allowedDegrees: null }), { degree: 'PG' }, NOW), true);
  assert.equal(matchesJobFilters(item({ allowedDegrees: ['DEGREE'] }), { degree: 'degree' }, NOW), true);
  assert.equal(matchesJobFilters(item({ allowedDegrees: ['degree'] }), { degree: 'DEGREE' }, NOW), true);
  assert.equal(matchesJobFilters(item({ allowedDegrees: ['DEGREE'] }), { degree: 'PG' }, NOW), false);
});

test('passoutYear: exact year; an empty year list is unrestricted', () => {
  assert.equal(matchesJobFilters(item({ allowedPassoutYears: [2024] }), {}, NOW), true);
  assert.equal(matchesJobFilters(item({ allowedPassoutYears: [] }), { passoutYear: 2026 }, NOW), true);
  assert.equal(matchesJobFilters(item({ allowedPassoutYears: null }), { passoutYear: 2026 }, NOW), true);
  assert.equal(matchesJobFilters(item({ allowedPassoutYears: [2026, 2027] }), { passoutYear: 2026 }, NOW), true);
  assert.equal(matchesJobFilters(item({ allowedPassoutYears: [2026, 2027] }), { passoutYear: 2025 }, NOW), false);
  assert.equal(matchesJobFilters(item({ allowedPassoutYears: ['2026'] }), { passoutYear: 2026 }, NOW), true);
  // Unparseable and out-of-range years are dropped, leaving an unrestricted list.
  assert.equal(matchesJobFilters(item({ allowedPassoutYears: ['nope', 1800] }), { passoutYear: 2026 }, NOW), true);
});

test('skill: case-insensitive substring of a required skill', () => {
  const job = item({ requiredSkills: ['React', 'TypeScript'] });
  assert.equal(matchesJobFilters(job, { skill: 'react' }, NOW), true);
  assert.equal(matchesJobFilters(job, { skill: 'REACT' }, NOW), true);
  assert.equal(matchesJobFilters(job, { skill: 'eac' }, NOW), true);
  assert.equal(matchesJobFilters(job, { skill: 'python' }, NOW), false);
  assert.equal(matchesJobFilters(item({ requiredSkills: [] }), { skill: 'react' }, NOW), false);
  assert.equal(matchesJobFilters(item({ requiredSkills: null }), { skill: 'react' }, NOW), false);
});

test('workMode: exact match after upper-casing both sides', () => {
  assert.equal(matchesJobFilters(item({ workMode: 'REMOTE' }), { workMode: 'remote' }, NOW), true);
  assert.equal(matchesJobFilters(item({ workMode: 'remote' }), { workMode: 'REMOTE' }, NOW), true);
  assert.equal(matchesJobFilters(item(), { workMode: 'REMOTE' }, NOW), false);
  assert.equal(matchesJobFilters(item({ workMode: null }), { workMode: 'ONSITE' }, NOW), false);
});

test('category job/internship/remote axes', () => {
  assert.equal(matchesJobFilters(item(), { category: 'job' }, NOW), true);
  assert.equal(matchesJobFilters(item({ employmentTypes: ['INTERNSHIP'] }), { category: 'job' }, NOW), false);
  assert.equal(matchesJobFilters(item({ employmentTypes: ['INTERNSHIP'] }), { category: 'internship' }, NOW), true);
  assert.equal(matchesJobFilters(item({ type: 'Internship' }), { category: 'internship' }, NOW), true);
  assert.equal(matchesJobFilters(item({ workMode: 'REMOTE' }), { category: 'remote' }, NOW), true);
  assert.equal(matchesJobFilters(item({ workMode: 'REMOTE' }), { category: 'job' }, NOW), false);
  assert.equal(matchesJobFilters(item({ locations: ['Work From Home - Hyderabad'] }), { category: 'remote' }, NOW), true);
  assert.equal(matchesJobFilters(item({ title: 'Remote Support Engineer' }), { category: 'remote' }, NOW), true);
  assert.equal(matchesJobFilters(item(), { category: 'remote' }, NOW), false);
  assert.equal(matchesJobFilters(item({ workMode: 'REMOTE' }), { category: 'REMOTE' }, NOW), true);
});

test('category full-time/part-time/freelance/off-campus/walk-in/government axes', () => {
  assert.equal(matchesJobFilters(item(), { category: 'full-time' }, NOW), true);
  assert.equal(matchesJobFilters(item(), { category: 'Full-Time' }, NOW), true);
  assert.equal(matchesJobFilters(item({ employmentTypes: ['PART_TIME'] }), { category: 'part-time' }, NOW), true);
  assert.equal(matchesJobFilters(item({ employmentTypes: ['FREELANCE'] }), { category: 'freelance' }, NOW), true);
  assert.equal(matchesJobFilters(item(), { category: 'part-time' }, NOW), false);
  assert.equal(matchesJobFilters(item({ recruitmentMethod: 'OFF_CAMPUS' }), { category: 'off-campus' }, NOW), true);
  assert.equal(matchesJobFilters(item({ recruitmentMethod: 'ON_CAMPUS' }), { category: 'off-campus' }, NOW), true);
  assert.equal(matchesJobFilters(item({ recruitmentMethod: 'WALK_IN' }), { category: 'walk-in' }, NOW), true);
  assert.equal(matchesJobFilters(item({ driveDetails: {} }), { category: 'walk-in' }, NOW), true);
  assert.equal(matchesJobFilters(item({ type: 'walk-in drive' }), { category: 'walk-in' }, NOW), true);
  assert.equal(matchesJobFilters(item({ sector: 'GOVERNMENT' }), { category: 'government' }, NOW), true);
  assert.equal(matchesJobFilters(item({ governmentJobDetails: {} }), { category: 'government' }, NOW), true);
  assert.equal(matchesJobFilters(item(), { category: 'walk-in' }, NOW), false);
});

test('category: an unknown category matches nothing', () => {
  assert.equal(matchesJobFilters(item(), { category: 'banana' }, NOW), false);
  assert.equal(matchesJobFilters({}, { category: 'banana' }, NOW), false);
});

test('employmentType: exact upper-case member of employmentTypes, not substring', () => {
  assert.equal(matchesJobFilters(item(), { employmentType: 'full_time' }, NOW), true);
  assert.equal(matchesJobFilters(item({ employmentTypes: ['full_time'] }), { employmentType: 'FULL_TIME' }, NOW), true);
  assert.equal(matchesJobFilters(item(), { employmentType: 'full' }, NOW), false);
  assert.equal(matchesJobFilters(item(), { employmentType: 'PART_TIME' }, NOW), false);
  assert.equal(matchesJobFilters(item({ employmentTypes: [] }), { employmentType: 'FULL_TIME' }, NOW), false);
});

test('recruitmentMethod: exact upper-case match, not substring', () => {
  assert.equal(matchesJobFilters(item({ recruitmentMethod: 'WALK_IN' }), { recruitmentMethod: 'walk_in' }, NOW), true);
  assert.equal(matchesJobFilters(item({ recruitmentMethod: 'walk_in' }), { recruitmentMethod: 'WALK_IN' }, NOW), true);
  assert.equal(matchesJobFilters(item({ recruitmentMethod: 'WALK_IN' }), { recruitmentMethod: 'walk' }, NOW), false);
  assert.equal(matchesJobFilters(item({ recruitmentMethod: null }), { recruitmentMethod: 'REGULAR' }, NOW), false);
});

test('postedWithinDays: postedAt at or after the cutoff passes; boundaries are inclusive', () => {
  assert.equal(matchesJobFilters(item({ postedAt: iso(NOW - 7 * DAY_MS) }), { postedWithinDays: 7 }, NOW), true);
  assert.equal(matchesJobFilters(item({ postedAt: iso(NOW - 7 * DAY_MS - 1) }), { postedWithinDays: 7 }, NOW), false);
  assert.equal(matchesJobFilters(item({ postedAt: iso(NOW) }), { postedWithinDays: 7 }, NOW), true);
  assert.equal(matchesJobFilters(item({ postedAt: null }), { postedWithinDays: 7 }, NOW), false);
  assert.equal(matchesJobFilters(item({ postedAt: 'not-a-date' }), { postedWithinDays: 7 }, NOW), false);
});

test('postedWithinDays=0 is falsy and therefore unset, as implemented', () => {
  assert.equal(matchesJobFilters(item({ postedAt: null }), { postedWithinDays: 0 }, NOW), true);
  assert.equal(matchesJobFilters(item({ postedAt: iso(NOW - 365 * DAY_MS) }), { postedWithinDays: 0 }, NOW), true);
});

test('closesWithinDays: only future deadlines at or before the cutoff pass', () => {
  assert.equal(matchesJobFilters(item({ expiresAt: iso(NOW + 1000) }), { closesWithinDays: 7 }, NOW), true);
  assert.equal(matchesJobFilters(item({ expiresAt: iso(NOW + 7 * DAY_MS) }), { closesWithinDays: 7 }, NOW), true);
  assert.equal(matchesJobFilters(item({ expiresAt: iso(NOW + 7 * DAY_MS + 1) }), { closesWithinDays: 7 }, NOW), false);
  assert.equal(matchesJobFilters(item({ expiresAt: iso(NOW) }), { closesWithinDays: 7 }, NOW), false);
  assert.equal(matchesJobFilters(item({ expiresAt: iso(NOW - 1000) }), { closesWithinDays: 7 }, NOW), false);
  assert.equal(matchesJobFilters(item({ expiresAt: null }), { closesWithinDays: 7 }, NOW), false);
  assert.equal(matchesJobFilters(item({ expiresAt: 'not-a-date' }), { closesWithinDays: 7 }, NOW), false);
});

test('closesWithinDays=0 is falsy and therefore unset, as implemented', () => {
  assert.equal(matchesJobFilters(item({ expiresAt: null }), { closesWithinDays: 0 }, NOW), true);
});

test('roleFamily: exact derived family; other means unclassified; case-sensitive', () => {
  const data = item({ title: 'Data Analyst', requiredSkills: ['SQL'] });
  assert.equal(matchesJobFilters(data, { roleFamily: 'data' }, NOW), true);
  assert.equal(matchesJobFilters(data, { roleFamily: 'software-development' }, NOW), false);
  assert.equal(matchesJobFilters(data, { roleFamily: 'Data' }, NOW), false);
  assert.equal(matchesJobFilters(data, { roleFamily: 'other' }, NOW), false);
  const hr = item({ title: 'HR Executive', jobFunction: 'Human Resources' });
  assert.equal(matchesJobFilters(hr, { roleFamily: 'other' }, NOW), true);
  assert.equal(matchesJobFilters(hr, { roleFamily: 'data' }, NOW), false);
  assert.equal(matchesJobFilters(item({ sector: 'GOVERNMENT' }), { roleFamily: 'government' }, NOW), true);
});

test('fresherOnly: only explicitly fresher-eligible listings pass', () => {
  assert.equal(matchesJobFilters(item({ experienceMin: 0 }), { fresherOnly: true }, NOW), true);
  assert.equal(matchesJobFilters(item({ experienceMin: 2 }), { fresherOnly: true }, NOW), false);
  assert.equal(matchesJobFilters(item({ experienceMin: null }), { fresherOnly: true }, NOW), false);
  assert.equal(matchesJobFilters(item({ experienceMin: null, experienceLevel: 'ENTRY_LEVEL' }), { fresherOnly: true }, NOW), true);
  assert.equal(matchesJobFilters(item({ experienceMin: null, experienceLevel: 'SENIOR' }), { fresherOnly: true }, NOW), false);
  assert.equal(matchesJobFilters(item({ experienceMin: 2 }), { fresherOnly: false }, NOW), true);
});

test('maxExperienceYears: stated minimum at or below the cap; unspecified passes', () => {
  assert.equal(matchesJobFilters(item({ experienceMin: 2 }), {}, NOW), true);
  assert.equal(matchesJobFilters(item({ experienceMin: null }), { maxExperienceYears: 1 }, NOW), true);
  assert.equal(matchesJobFilters(item({ experienceMin: 1 }), { maxExperienceYears: 1 }, NOW), true);
  assert.equal(matchesJobFilters(item({ experienceMin: 2 }), { maxExperienceYears: 1 }, NOW), false);
  assert.equal(matchesJobFilters(item({ experienceMin: 0 }), { maxExperienceYears: 0 }, NOW), true);
  assert.equal(matchesJobFilters(item({ experienceMin: 1 }), { maxExperienceYears: 0 }, NOW), false);
});

test('missing fields: unrestricted dimensions pass, restricted dimensions fail', () => {
  assert.equal(matchesJobFilters({}, { degree: 'PG' }, NOW), true);
  assert.equal(matchesJobFilters({}, { passoutYear: 2026 }, NOW), true);
  assert.equal(matchesJobFilters({}, { maxExperienceYears: 1 }, NOW), true);
  assert.equal(matchesJobFilters({}, { roleFamily: 'other' }, NOW), true);
  assert.equal(matchesJobFilters({}, { city: 'Bengaluru' }, NOW), false);
  assert.equal(matchesJobFilters({}, { company: 'Acme' }, NOW), false);
  assert.equal(matchesJobFilters({}, { skill: 'react' }, NOW), false);
  assert.equal(matchesJobFilters({}, { workMode: 'ONSITE' }, NOW), false);
  assert.equal(matchesJobFilters({}, { employmentType: 'FULL_TIME' }, NOW), false);
  assert.equal(matchesJobFilters({}, { recruitmentMethod: 'REGULAR' }, NOW), false);
  assert.equal(matchesJobFilters({}, { category: 'internship' }, NOW), false);
  assert.equal(matchesJobFilters({}, { postedWithinDays: 7 }, NOW), false);
  assert.equal(matchesJobFilters({}, { closesWithinDays: 7 }, NOW), false);
  assert.equal(matchesJobFilters({}, { fresherOnly: true }, NOW), false);
});

test('combined dimensions are ANDed: every dimension must pass', () => {
  const job = item({
    requiredSkills: ['React'], allowedDegrees: ['DEGREE'], allowedPassoutYears: [2026],
    expiresAt: iso(NOW + 3 * DAY_MS),
  });
  const query = {
    q: 'software', city: 'beng', company: 'acm', degree: 'DEGREE', passoutYear: 2026,
    skill: 'react', workMode: 'ONSITE', category: 'full-time', employmentType: 'FULL_TIME',
    recruitmentMethod: 'REGULAR', postedWithinDays: 30, closesWithinDays: 7,
    roleFamily: 'software-development', fresherOnly: true, maxExperienceYears: 0,
  };
  assert.equal(matchesJobFilters(job, query, NOW), true);
  assert.equal(matchesJobFilters(job, { ...query, city: 'Hyderabad' }, NOW), false);
  assert.equal(matchesJobFilters(job, { ...query, skill: 'python' }, NOW), false);
  assert.equal(matchesJobFilters(job, { ...query, passoutYear: 2025 }, NOW), false);
  assert.equal(matchesJobFilters(job, { ...query, closesWithinDays: 2 }, NOW), false);
});

test('type and category are independent axes and can both pass', () => {
  const job = item({ type: 'internship', employmentTypes: ['INTERNSHIP'], recruitmentMethod: 'WALK_IN' });
  assert.equal(matchesJobFilters(job, { type: 'internship', category: 'walk-in' }, NOW), true);
  assert.equal(matchesJobFilters(job, { type: 'walk-in', category: 'internship' }, NOW), true);
});

test('predicate does not mutate the job or the query', () => {
  const job = item({ requiredSkills: ['React'] });
  const query = { city: 'beng', skill: 'react', postedWithinDays: 30 };
  const jobBefore = JSON.stringify(job);
  const queryBefore = JSON.stringify(query);
  assert.equal(matchesJobFilters(job, query, NOW), true);
  assert.equal(JSON.stringify(job), jobBefore);
  assert.equal(JSON.stringify(query), queryBefore);
});
