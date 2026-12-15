import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

const {
  asRecord, asYearList, categoriesOf, closingSoonFirst, comparatorForJobsQuery,
  isLiveOpportunity, matchesCategory, newestFirst, queryTokens, relevanceFirst,
  scoreJobQuery, similarJobsFor, termHit, toJobSummary,
} = await loadModule('cdn/jobs.ts', 'src');

const NOW = Date.parse('2026-12-07T00:00:00.000Z');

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

// --- queryTokens: query normalisation / tokenisation -------------------------

test('queryTokens: undefined, empty and punctuation-only queries tokenise to nothing', () => {
  assert.deepEqual(queryTokens(undefined), []);
  assert.deepEqual(queryTokens(''), []);
  assert.deepEqual(queryTokens('!!! ???'), []);
});

test('queryTokens: lowercases and splits on anything that is not a-z, 0-9, + or #', () => {
  assert.deepEqual(queryTokens('C++ Developer!'), ['c++', 'developer']);
  assert.deepEqual(queryTokens('C# .NET'), ['c#', 'net']);
  assert.deepEqual(queryTokens('python 3.11'), ['python', '3', '11']);
  assert.deepEqual(queryTokens('backend_engineer'), ['backend', 'engineer']);
  assert.deepEqual(queryTokens('full-stack developer'), ['full', 'stack', 'developer']);
  assert.deepEqual(queryTokens('  software   developer  '), ['software', 'developer']);
});

test('queryTokens: stopwords are dropped, substantive words survive', () => {
  assert.deepEqual(queryTokens('latest IT jobs for freshers'), ['it']);
  assert.deepEqual(queryTokens('find me jobs near Hyderabad please'), ['hyderabad']);
  assert.deepEqual(queryTokens('a an the and or'), []);
  assert.deepEqual(queryTokens('Hiring!! Software\u2014Developer'), ['software', 'developer']);
});

test('queryTokens: duplicate tokens are kept (no de-duplication), as implemented', () => {
  assert.deepEqual(queryTokens('react react'), ['react', 'react']);
});

test('queryTokens: non-ASCII letters act as separators, as implemented', () => {
  assert.deepEqual(queryTokens('caf\u00e9 developer'), ['caf', 'developer']);
});

// --- scoreJobQuery: relevance weights -----------------------------------------

test('scoreJobQuery: field weights are title 3, skills 2, company 2, context 1', () => {
  assert.equal(scoreJobQuery({ title: 'Python Developer' }, ['python']), 3);
  assert.equal(scoreJobQuery({ title: 'Trainee', requiredSkills: ['Python'] }, ['python']), 2);
  assert.equal(scoreJobQuery({ title: 'Trainee', company: 'Python Ltd' }, ['python']), 2);
  assert.equal(scoreJobQuery({ title: 'Trainee', jobFunction: 'Python' }, ['python']), 1);
  assert.equal(scoreJobQuery({ title: 'Trainee', category: 'python' }, ['python']), 1);
  assert.equal(scoreJobQuery({ title: 'Trainee', type: 'python' }, ['python']), 1);
  assert.equal(scoreJobQuery(
    { title: 'Python Dev', company: 'Python Ltd', requiredSkills: ['Python'], jobFunction: 'Python' },
    ['python'],
  ), 8);
});

test('scoreJobQuery: no tokens and no hits both score 0', () => {
  assert.equal(scoreJobQuery({ title: 'Python Developer' }, []), 0);
  assert.equal(scoreJobQuery({ title: 'HR Executive' }, ['python']), 0);
  assert.equal(scoreJobQuery({}, ['python']), 0);
});

test('scoreJobQuery: each field contributes at most once per token, tokens stack', () => {
  assert.equal(scoreJobQuery({ title: 'Trainee', requiredSkills: ['Python', 'Advanced Python'] }, ['python']), 2);
  assert.equal(scoreJobQuery({ title: 'Python Developer' }, ['python', 'developer']), 6);
  assert.equal(scoreJobQuery({ title: 'Python' }, ['python', 'python']), 6);
});

test('scoreJobQuery: synonym groups expand title, skill and context hits', () => {
  assert.equal(scoreJobQuery({ title: 'Developer' }, ['software']), 3);
  assert.equal(scoreJobQuery({ title: 'Engineer' }, ['software']), 3);
  assert.equal(scoreJobQuery({ title: 'Graduate', requiredSkills: ['Trainee'] }, ['intern']), 2);
  assert.equal(scoreJobQuery({ title: 'Data Analyst' }, ['data']), 3);
  assert.equal(scoreJobQuery({ title: 'Tester' }, ['qa']), 3);
});

test('scoreJobQuery: the company hit uses the literal token only, not its synonyms', () => {
  assert.equal(scoreJobQuery({ title: 'Trainee', company: 'Developer Co' }, ['software']), 0);
  assert.equal(scoreJobQuery({ title: 'Trainee', company: 'Developer Co' }, ['developer']), 2);
});

test('scoreJobQuery: the bare token "it" expands to the broad technology terms', () => {
  assert.equal(scoreJobQuery({ title: 'QA Engineer' }, ['it']), 3);
  assert.equal(scoreJobQuery({ title: 'Security Analyst' }, ['it']), 3);
  // "it" itself is not one of the broad terms, so a literal IT title with no
  // technology word does not hit, as implemented.
  assert.equal(scoreJobQuery({ title: 'IT Trainee' }, ['it']), 0);
  assert.equal(scoreJobQuery({ title: 'HR Executive', jobFunction: 'Human Resources' }, ['it']), 0);
});

test('scoreJobQuery: word-boundary hits with an optional plural', () => {
  assert.equal(scoreJobQuery({ title: 'Java Developer' }, ['java']), 3);
  assert.equal(scoreJobQuery({ title: 'JavaScript Developer' }, ['java']), 0);
  assert.equal(scoreJobQuery({ title: 'Developers' }, ['developer']), 3);
  assert.equal(scoreJobQuery({ title: 'Engineer' }, ['engineers']), 0);
  assert.equal(scoreJobQuery({ title: 'Engineers' }, ['engineers']), 3);
  assert.equal(scoreJobQuery({ title: 'Developer' }, ['develop']), 0);
  assert.equal(scoreJobQuery({ title: 'React, Redux' }, ['react']), 3);
  assert.equal(scoreJobQuery({ title: 'Trainee', requiredSkills: ['React.js'] }, ['react']), 2);
});

test('scoreJobQuery: term text is regex-escaped before matching', () => {
  assert.equal(scoreJobQuery({ title: 'C++ Developer' }, ['c++']), 3);
  assert.equal(scoreJobQuery({ title: 'Node.js Runtime' }, ['node.js']), 3);
  assert.equal(scoreJobQuery({ title: 'NodeXjs Runtime' }, ['node.js']), 0);
});

test('scoreJobQuery: tokens are expected lower-case, as queryTokens returns them', () => {
  assert.equal(scoreJobQuery({ title: 'Python Developer' }, ['Python']), 0);
});

// --- termHit: the scoring primitive -------------------------------------------

test('termHit: boundaries, optional plural and case sensitivity as implemented', () => {
  assert.equal(termHit('java', 'java developer'), true);
  assert.equal(termHit('java', 'javascript'), false);
  assert.equal(termHit('developer', 'developers'), true);
  assert.equal(termHit('developers', 'developer'), false);
  assert.equal(termHit('ml', 'html'), false);
  assert.equal(termHit('react', 'react.js'), true);
  // Field text is lower-cased by the caller; the term itself is matched as-is.
  assert.equal(termHit('python', 'python runs'), true);
  assert.equal(termHit('python', 'PYTHON runs'), false);
});

test('termHit: regex metacharacters in the term are literal', () => {
  assert.equal(termHit('c++', 'c++ developer'), true);
  assert.equal(termHit('node.js', 'node.js runtime'), true);
  assert.equal(termHit('node.js', 'nodexjs'), false);
});

// --- newestFirst / closingSoonFirst / relevanceFirst --------------------------

test('newestFirst: postedAt descending, undated and invalid dates last', () => {
  const older = { postedAt: '2026-12-01T00:00:00.000Z' };
  const newer = { postedAt: '2026-12-05T00:00:00.000Z' };
  assert.ok(newestFirst(newer, older) < 0);
  assert.ok(newestFirst(older, newer) > 0);
  assert.equal(newestFirst(older, { postedAt: '2026-12-01T00:00:00.000Z' }), 0);
  assert.ok(newestFirst(older, {}) < 0);
  assert.ok(newestFirst({}, older) > 0);
  const rows = [
    { id: 'undated', postedAt: null },
    { id: 'older', postedAt: '2026-12-01T00:00:00.000Z' },
    { id: 'newer', postedAt: '2026-12-05T00:00:00.000Z' },
    { id: 'invalid', postedAt: 'not-a-date' },
  ];
  assert.deepEqual(rows.sort(newestFirst).map((r) => r.id), ['newer', 'older', 'undated', 'invalid']);
  // Both undated: NEGATIVE_INFINITY - NEGATIVE_INFINITY, as implemented.
  assert.ok(Number.isNaN(newestFirst({}, { postedAt: 'not-a-date' })));
});

test('closingSoonFirst: expiresAt ascending, undated and invalid deadlines last', () => {
  const sooner = { expiresAt: '2026-12-10T00:00:00.000Z' };
  const later = { expiresAt: '2026-12-20T00:00:00.000Z' };
  assert.ok(closingSoonFirst(sooner, later) < 0);
  assert.ok(closingSoonFirst(later, sooner) > 0);
  assert.equal(closingSoonFirst(sooner, { expiresAt: '2026-12-10T00:00:00.000Z' }), 0);
  assert.ok(closingSoonFirst(sooner, {}) < 0);
  assert.ok(closingSoonFirst({}, sooner) > 0);
  const rows = [
    { id: 'undated', expiresAt: null },
    { id: 'later', expiresAt: '2026-12-20T00:00:00.000Z' },
    { id: 'sooner', expiresAt: '2026-12-10T00:00:00.000Z' },
    { id: 'invalid', expiresAt: 'not-a-date' },
  ];
  assert.deepEqual(rows.sort(closingSoonFirst).map((r) => r.id), ['sooner', 'later', 'undated', 'invalid']);
  assert.ok(Number.isNaN(closingSoonFirst({}, { expiresAt: 'not-a-date' })));
});

test('relevanceFirst: higher score wins over recency, newest breaks ties', () => {
  const byRelevance = relevanceFirst(['python']);
  const titleHitOlder = { title: 'Python Developer', requiredSkills: [], postedAt: '2026-12-01T00:00:00.000Z' };
  const skillHitNewer = { title: 'Graduate Trainee', requiredSkills: ['Python'], postedAt: '2026-12-06T00:00:00.000Z' };
  assert.deepEqual(
    [skillHitNewer, titleHitOlder].sort(byRelevance).map((r) => r.title),
    ['Python Developer', 'Graduate Trainee'],
  );
  const tieOlder = { title: 'Python Developer', postedAt: '2026-12-01T00:00:00.000Z' };
  const tieNewer = { title: 'Python Developer', postedAt: '2026-12-05T00:00:00.000Z' };
  assert.deepEqual([tieOlder, tieNewer].sort(byRelevance), [tieNewer, tieOlder]);
  // Both scoring 0 falls through to newest first.
  const noHitOlder = { title: 'HR Executive', postedAt: '2026-12-01T00:00:00.000Z' };
  const noHitNewer = { title: 'HR Executive', postedAt: '2026-12-05T00:00:00.000Z' };
  assert.deepEqual([noHitOlder, noHitNewer].sort(byRelevance), [noHitNewer, noHitOlder]);
});

// --- comparatorForJobsQuery: sort selection -----------------------------------

function sortPair() {
  return [
    { id: 'skill', title: 'Graduate Trainee', requiredSkills: ['Python'], postedAt: '2026-12-06T00:00:00.000Z', expiresAt: '2026-12-10T00:00:00.000Z' },
    { id: 'title', title: 'Python Developer', requiredSkills: [], postedAt: '2026-12-01T00:00:00.000Z', expiresAt: '2026-12-20T00:00:00.000Z' },
  ];
}

test('comparatorForJobsQuery: text query with no explicit sort is relevance-ranked', () => {
  assert.deepEqual(sortPair().sort(comparatorForJobsQuery({}, ['python'])).map((r) => r.id), ['title', 'skill']);
  assert.deepEqual(sortPair().sort(comparatorForJobsQuery({ sort: undefined }, ['python'])).map((r) => r.id), ['title', 'skill']);
});

test('comparatorForJobsQuery: explicit newest keeps pure recency over relevance', () => {
  assert.deepEqual(sortPair().sort(comparatorForJobsQuery({ sort: 'newest' }, ['python'])).map((r) => r.id), ['skill', 'title']);
});

test('comparatorForJobsQuery: closing-soon wins over relevance and recency', () => {
  assert.deepEqual(sortPair().sort(comparatorForJobsQuery({ sort: 'closing-soon' }, ['python'])).map((r) => r.id), ['skill', 'title']);
  assert.deepEqual(sortPair().sort(comparatorForJobsQuery({ sort: 'closing-soon' }, [])).map((r) => r.id), ['skill', 'title']);
});

test('comparatorForJobsQuery: no sort and no tokens is newest first', () => {
  assert.deepEqual(sortPair().sort(comparatorForJobsQuery({}, [])).map((r) => r.id), ['skill', 'title']);
});

// --- categoriesOf / matchesCategory -------------------------------------------

test('categoriesOf: an empty listing is only the residual job category', () => {
  const cats = categoriesOf({});
  assert.deepEqual(
    [cats.government, cats.walkIn, cats.offCampus, cats.internship, cats.remote,
      cats.fullTime, cats.partTime, cats.freelance, cats.job],
    [false, false, false, false, false, false, false, false, true],
  );
  assert.deepEqual(cats.types, []);
  assert.equal(cats.method, '');
});

test('categoriesOf: employment types are upper-cased; internship via type list or kind', () => {
  const ft = categoriesOf(item({ employmentTypes: ['full_time'] }));
  assert.deepEqual(ft.types, ['FULL_TIME']);
  assert.equal(ft.fullTime, true);
  assert.equal(categoriesOf(item({ employmentTypes: ['INTERNSHIP'] })).internship, true);
  assert.equal(categoriesOf(item({ type: 'Internship' })).internship, true);
  assert.equal(categoriesOf(item({ employmentTypes: ['PART_TIME'] })).partTime, true);
  assert.equal(categoriesOf(item({ employmentTypes: ['FREELANCE'] })).freelance, true);
});

test('categoriesOf: walks-ins via method, drive details or kind; campus methods are off-campus', () => {
  const byMethod = categoriesOf(item({ recruitmentMethod: 'walk_in' }));
  assert.equal(byMethod.method, 'WALK_IN');
  assert.equal(byMethod.walkIn, true);
  assert.equal(byMethod.offCampus, false);
  assert.equal(categoriesOf(item({ driveDetails: {} })).walkIn, true);
  assert.equal(categoriesOf(item({ type: 'Walk-In Drive' })).walkIn, true);
  assert.equal(categoriesOf(item({ driveDetails: null })).walkIn, false);
  for (const method of ['OFF_CAMPUS', 'ON_CAMPUS', 'POOL_CAMPUS']) {
    assert.equal(categoriesOf(item({ recruitmentMethod: method })).offCampus, true, method);
  }
});

test('categoriesOf: government via sector (any case) or a government details block', () => {
  assert.equal(categoriesOf(item({ sector: 'government' })).government, true);
  assert.equal(categoriesOf(item({ governmentJobDetails: {} })).government, true);
  assert.equal(categoriesOf(item({ governmentJobDetails: null, sector: 'PRIVATE' })).government, false);
});

test('categoriesOf: remote via work mode, location text or title text', () => {
  assert.equal(categoriesOf(item({ workMode: 'remote' })).remote, true);
  assert.equal(categoriesOf(item({ locations: ['Pan India'] })).remote, true);
  assert.equal(categoriesOf(item({ locations: ['Work From Home - Hyderabad'] })).remote, true);
  assert.equal(categoriesOf(item({ locations: ['WFH'] })).remote, true);
  assert.equal(categoriesOf(item({ title: 'Remote Support Engineer' })).remote, true);
  assert.equal(categoriesOf(item()).remote, false);
});

test('categoriesOf: job is the EMPLOYMENT residual after every other axis', () => {
  assert.equal(categoriesOf(item()).job, true);
  assert.equal(categoriesOf(item({ category: 'GIG' })).job, false);
  assert.equal(categoriesOf(item({ employmentTypes: ['INTERNSHIP'] })).job, false);
  assert.equal(categoriesOf(item({ workMode: 'REMOTE' })).job, false);
  assert.equal(categoriesOf(item({ recruitmentMethod: 'WALK_IN' })).job, false);
  assert.equal(categoriesOf(item({ sector: 'GOVERNMENT' })).job, false);
});

test('matchesCategory: each advertised name reads its own axis', () => {
  const none = {
    government: false, walkIn: false, offCampus: false, internship: false, remote: false,
    fullTime: false, partTime: false, freelance: false, job: false, types: [], method: '',
  };
  const cases = [
    ['job', 'job'], ['internship', 'internship'], ['remote', 'remote'],
    ['full-time', 'fullTime'], ['part-time', 'partTime'], ['freelance', 'freelance'],
    ['off-campus', 'offCampus'], ['walk-in', 'walkIn'], ['government', 'government'],
  ];
  for (const [name, axis] of cases) {
    assert.equal(matchesCategory({ ...none, [axis]: true }, name), true, name);
    assert.equal(matchesCategory(none, name), false, name);
  }
});

test('matchesCategory: unknown, upper-case and empty names match nothing', () => {
  const cats = categoriesOf(item());
  assert.equal(matchesCategory(cats, 'banana'), false);
  assert.equal(matchesCategory(cats, 'JOB'), false);
  assert.equal(matchesCategory(cats, ''), false);
  assert.equal(matchesCategory(cats, 'job'), true);
});

// --- asYearList / asRecord ------------------------------------------------------

test('asYearList: integer years and trimmed 4-digit strings pass, in order, duplicates kept', () => {
  assert.deepEqual(asYearList([2024, '2026', ' 2027 ']), [2024, 2026, 2027]);
  assert.deepEqual(asYearList([2026, 2026]), [2026, 2026]);
  assert.deepEqual(asYearList([]), []);
});

test('asYearList: the 1950-2100 bounds are inclusive and non-integer years drop', () => {
  assert.deepEqual(asYearList([1950, 2100]), [1950, 2100]);
  assert.deepEqual(asYearList([1949, 2101, 2024.5, -2026]), []);
  assert.deepEqual(asYearList(['2024.0', '02024', 'nope']), []);
});

test('asYearList: non-array input and junk entries yield an empty list', () => {
  assert.deepEqual(asYearList('2026'), []);
  assert.deepEqual(asYearList(2026), []);
  assert.deepEqual(asYearList(null), []);
  assert.deepEqual(asYearList(undefined), []);
  assert.deepEqual(asYearList([true, null, {}, [2026]]), []);
});

test('asRecord: plain objects pass through by identity, everything else is null', () => {
  const record = { expiryDate: '2026-12-01' };
  assert.strictEqual(asRecord(record), record);
  assert.deepEqual(asRecord({}), {});
  assert.equal(asRecord([]), null);
  assert.equal(asRecord(null), null);
  assert.equal(asRecord(undefined), null);
  assert.equal(asRecord('x'), null);
  assert.equal(asRecord(42), null);
});

// --- isLiveOpportunity ----------------------------------------------------------

test('isLiveOpportunity: status must be exactly PUBLISHED', () => {
  assert.equal(isLiveOpportunity({ status: 'PUBLISHED' }, NOW), true);
  assert.equal(isLiveOpportunity({ status: 'DRAFT' }, NOW), false);
  assert.equal(isLiveOpportunity({ status: 'published' }, NOW), false);
  assert.equal(isLiveOpportunity({}, NOW), false);
});

test('isLiveOpportunity: every known deadline must be valid and in the future', () => {
  const future = '2026-12-08T00:00:00.000Z';
  const past = '2026-12-01T00:00:00.000Z';
  for (const field of ['expiresAt', 'registrationDeadline', 'applicationDeadline', 'endsAt']) {
    assert.equal(isLiveOpportunity({ status: 'PUBLISHED', [field]: future }, NOW), true, field);
    assert.equal(isLiveOpportunity({ status: 'PUBLISHED', [field]: past }, NOW), false, field);
    assert.equal(isLiveOpportunity({ status: 'PUBLISHED', [field]: 'not-a-date' }, NOW), false, field);
  }
  // A deadline exactly at now is not live; an empty deadline is skipped.
  assert.equal(isLiveOpportunity({ status: 'PUBLISHED', expiresAt: '2026-12-07T00:00:00.000Z' }, NOW), false);
  assert.equal(isLiveOpportunity({ status: 'PUBLISHED', expiresAt: '' }, NOW), true);
  assert.equal(isLiveOpportunity({ status: 'PUBLISHED', expiresAt: null }, NOW), true);
});

// --- similarJobsFor: neighbour scoring ------------------------------------------

const DETAIL = item({
  id: 'main', slug: 'main', title: 'Frontend Developer', company: 'Acme',
  requiredSkills: ['React', 'TypeScript', 'Node.js', 'Go'],
});

function candidate(overrides = {}) {
  return item({
    id: 'cand', slug: 'cand', title: 'HR Executive', company: 'OtherCo',
    requiredSkills: [], postedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  });
}

test('similarJobsFor: same company +3, same family +2, shared skills capped at +3', () => {
  const snapshot = {
    opportunities: [
      DETAIL,
      candidate({ id: 'both', slug: 'both', title: 'Backend Developer', company: 'Acme', postedAt: '2026-12-01T00:00:00.000Z' }),
      candidate({ id: 'company', slug: 'company', company: 'Acme', requiredSkills: ['Recruitment'], postedAt: '2026-12-06T00:00:00.000Z' }),
      candidate({ id: 'shared', slug: 'shared', requiredSkills: ['react', 'TYPESCRIPT', 'Node.js', 'GO'], postedAt: '2026-12-02T00:00:00.000Z' }),
      candidate({ id: 'family', slug: 'family', title: 'React Developer', postedAt: '2026-12-07T00:00:00.000Z' }),
      candidate({ id: 'unrelated', slug: 'unrelated', requiredSkills: ['Recruitment'] }),
    ],
  };
  const similar = similarJobsFor(DETAIL, snapshot, 'https://fresherflow.in', NOW);
  // both=5, company=3 (newer), shared=3 (4 shared skills capped, case-insensitive), family=2.
  assert.deepEqual(similar.map((s) => s.id), ['both', 'company', 'shared', 'family']);
});

test('similarJobsFor: excludes itself, drafts and expired listings', () => {
  const snapshot = {
    opportunities: [
      DETAIL,
      candidate({ id: 'draft', slug: 'draft', status: 'DRAFT', company: 'Acme' }),
      candidate({ id: 'expired', slug: 'expired', company: 'Acme', expiresAt: '2026-12-01T00:00:00.000Z' }),
      candidate({ id: 'live', slug: 'live', company: 'Acme' }),
    ],
  };
  assert.deepEqual(
    similarJobsFor(DETAIL, snapshot, 'https://fresherflow.in', NOW).map((s) => s.id),
    ['live'],
  );
});

test('similarJobsFor: caps at five, newest first among equal scores', () => {
  const opportunities = [DETAIL];
  for (let day = 1; day <= 7; day += 1) {
    opportunities.push(candidate({
      id: `c${day}`, slug: `c${day}`, company: 'Acme',
      postedAt: `2026-12-0${day}T00:00:00.000Z`,
    }));
  }
  const similar = similarJobsFor(DETAIL, { opportunities }, 'https://fresherflow.in', NOW);
  assert.deepEqual(similar.map((s) => s.id), ['c7', 'c6', 'c5', 'c4', 'c3']);
});

test('similarJobsFor: maps to the SimilarJob shape with an encoded slug URL', () => {
  const snapshot = {
    opportunities: [
      DETAIL,
      candidate({ id: 'x', slug: 'a b/c', title: 'Backend Developer', company: 'Acme' }),
      candidate({ id: 'y', slug: null, company: 'Acme' }),
    ],
  };
  const similar = similarJobsFor(DETAIL, snapshot, 'https://fresherflow.in', NOW);
  const byId = Object.fromEntries(similar.map((s) => [s.id, s]));
  assert.deepEqual(byId.x, {
    id: 'x', slug: 'a b/c', title: 'Backend Developer', company: 'Acme',
    url: 'https://fresherflow.in/jobs/a%20b%2Fc',
    postedAt: '2026-12-01T00:00:00.000Z', roleFamily: 'software-development',
  });
  assert.equal(byId.y.url, null);
  assert.equal(byId.y.roleFamily, null);
});

// --- toJobSummary: explicit now -------------------------------------------------

test('toJobSummary: the explicit now drives applicationStatus, including drive expiry', () => {
  const expiring = item({ expiresAt: '2026-12-01T00:00:00.000Z' });
  assert.equal(toJobSummary(expiring, 'https://fresherflow.in', Date.parse('2026-12-07T00:00:00.000Z')).applicationStatus, 'CLOSED');
  assert.equal(toJobSummary(expiring, 'https://fresherflow.in', Date.parse('2026-11-01T00:00:00.000Z')).applicationStatus, 'OPEN');
  const driveExpired = item({
    expiresAt: '2027-01-01T00:00:00.000Z',
    driveDetails: { expiryDate: '2026-12-01T00:00:00.000Z' },
  });
  assert.equal(toJobSummary(driveExpired, 'https://fresherflow.in', NOW).applicationStatus, 'CLOSED');
});

test('toJobSummary: category and recruitmentMethod fallbacks, slug URL encoding', () => {
  const walkIn = toJobSummary(
    item({ category: '', type: 'walk-in drive', recruitmentMethod: null, slug: 'a b/c' }),
    'https://fresherflow.in', NOW,
  );
  assert.equal(walkIn.category, 'walk-in drive');
  assert.equal(walkIn.recruitmentMethod, 'WALK_IN');
  assert.equal(walkIn.url, 'https://fresherflow.in/drives/walk-in/a%20b%2Fc');

  const plain = toJobSummary(item({ category: null, type: 'job', recruitmentMethod: null, slug: null }), '', NOW);
  assert.equal(plain.recruitmentMethod, 'REGULAR');
  assert.equal(plain.url, null);

  const years = toJobSummary(item({ allowedPassoutYears: ['2026', 1800, 'x', 2027] }), '', NOW);
  assert.deepEqual(years.allowedPassoutYears, [2026, 2027]);
});

test('toJobSummary: an empty listing maps to empty strings and nulls', () => {
  const summary = toJobSummary({}, 'https://fresherflow.in', NOW);
  assert.equal(summary.id, '');
  assert.equal(summary.title, '');
  assert.equal(summary.category, '');
  assert.equal(summary.recruitmentMethod, 'REGULAR');
  assert.deepEqual(summary.allowedPassoutYears, []);
  assert.equal(summary.applicationStatus, 'OPEN');
  assert.equal(summary.fresherEligible, null);
  assert.equal(summary.roleFamily, null);
  assert.equal(summary.url, null);
});
