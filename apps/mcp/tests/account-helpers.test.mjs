import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

const {
  toMyProfile,
  toUsernameAvailability,
  toClaimedUsername,
  toPublishedProfile,
  normalizeCollegeText,
  collegeAcronym,
  collegeMatch,
  toCollegeHit,
  toCollegeHits,
  toPublicProfile,
  toMyProject,
  toMyProjects,
  toSavedJob,
  toSavedJobsPage,
  toApplication,
  toApplicationsPage,
} = await loadModule('api/account.ts', 'src');

const SITE = 'https://fresherflow.in';

// --- toMyProfile: GET /api/profile response -> MyProfile ----------------------

test('toMyProfile: a full profile maps every field and drops demographic keys', () => {
  const profile = toMyProfile({
    completionPercentage: 80,
    educationLevel: 'DEGREE',
    gradCourse: 'B.Tech',
    gradSpecialization: 'Computer Science',
    gradYear: 2026,
    pgCourse: 'M.Tech',
    pgSpecialization: 'AI',
    pgYear: 2028,
    tenthYear: 2020,
    twelfthYear: 2022,
    interestedIn: ['EMPLOYMENT'],
    preferredCities: ['Bengaluru', 'Hyderabad'],
    workModes: ['REMOTE'],
    availability: 'IMMEDIATE',
    skills: ['JavaScript', 'TypeScript'],
    headline: 'Aspiring developer',
    about: 'About me',
    githubUrl: 'https://github.com/asha',
    linkedinUrl: 'https://linkedin.com/in/asha',
    portfolioUrl: 'https://asha.example',
    expectedCtc: 600000,
    openToRecruiters: true,
    collegeName: 'ABC Institute',
    collegeState: 'Karnataka',
    collegeId: 'col-1',
    firstName: 'Asha',
    lastName: 'Rao',
    currentCity: 'Bengaluru',
    avatarUrl: 'https://example.com/a.png',
    profilePublishedAt: '2026-12-01T00:00:00.000Z',
    resumeUrl: 'https://example.com/r.pdf',
    willingToRelocate: false,
    // Demographics the API returns but the mapper must never pass through.
    dob: '2004-01-01T00:00:00.000Z',
    gender: 'FEMALE',
    category: 'GENERAL',
  });
  assert.deepEqual(profile, {
    completionPercentage: 80,
    educationLevel: 'DEGREE',
    gradCourse: 'B.Tech',
    gradSpecialization: 'Computer Science',
    gradYear: 2026,
    pgCourse: 'M.Tech',
    pgSpecialization: 'AI',
    pgYear: 2028,
    tenthYear: 2020,
    twelfthYear: 2022,
    interestedIn: ['EMPLOYMENT'],
    preferredCities: ['Bengaluru', 'Hyderabad'],
    workModes: ['REMOTE'],
    availability: 'IMMEDIATE',
    skills: ['JavaScript', 'TypeScript'],
    headline: 'Aspiring developer',
    about: 'About me',
    githubUrl: 'https://github.com/asha',
    linkedinUrl: 'https://linkedin.com/in/asha',
    portfolioUrl: 'https://asha.example',
    expectedCtc: 600000,
    openToRecruiters: true,
    collegeName: 'ABC Institute',
    collegeState: 'Karnataka',
    collegeId: 'col-1',
    firstName: 'Asha',
    lastName: 'Rao',
    currentCity: 'Bengaluru',
    avatarUrl: 'https://example.com/a.png',
    profilePublishedAt: '2026-12-01T00:00:00.000Z',
    resumeUrl: 'https://example.com/r.pdf',
    willingToRelocate: false,
  });
});

test('toMyProfile: an empty profile defaults completion to 0, lists to [], the rest to null', () => {
  assert.deepEqual(toMyProfile({}), {
    completionPercentage: 0,
    educationLevel: null, gradCourse: null, gradSpecialization: null, gradYear: null,
    pgCourse: null, pgSpecialization: null, pgYear: null, tenthYear: null, twelfthYear: null,
    interestedIn: [], preferredCities: [], workModes: [], availability: null, skills: [],
    headline: null, about: null, githubUrl: null, linkedinUrl: null, portfolioUrl: null,
    expectedCtc: null, openToRecruiters: null, collegeName: null, collegeState: null,
    collegeId: null, firstName: null, lastName: null, currentCity: null, avatarUrl: null,
    profilePublishedAt: null, resumeUrl: null, willingToRelocate: null,
  });
});

test('toMyProfile: numeric strings, NaN and Infinity are rejected by asNumber', () => {
  const profile = toMyProfile({
    completionPercentage: '80',
    gradYear: '2026',
    expectedCtc: Number.NaN,
    tenthYear: Infinity,
  });
  assert.equal(profile.completionPercentage, 0);
  assert.equal(profile.gradYear, null);
  assert.equal(profile.expectedCtc, null);
  assert.equal(profile.tenthYear, null);
});

test('toMyProfile: text lists keep only string elements verbatim', () => {
  const profile = toMyProfile({ skills: ['React', 42, '', null, '  ', 'Node'], preferredCities: 'Pune' });
  assert.deepEqual(profile.skills, ['React', '', '  ', 'Node']);
  // A bare string is not a list.
  assert.deepEqual(profile.preferredCities, []);
});

test('toMyProfile: whitespace-only text is null, survivors stay untrimmed', () => {
  const profile = toMyProfile({ headline: '   ', about: '  About me  ', collegeName: 42 });
  assert.equal(profile.headline, null);
  assert.equal(profile.about, '  About me  ');
  assert.equal(profile.collegeName, null);
});

test('toMyProfile: boolean flags pass only real booleans, false included', () => {
  const off = toMyProfile({ openToRecruiters: false, willingToRelocate: 'yes' });
  assert.equal(off.openToRecruiters, false);
  assert.equal(off.willingToRelocate, null);
  const on = toMyProfile({ openToRecruiters: 1, willingToRelocate: true });
  assert.equal(on.openToRecruiters, null);
  assert.equal(on.willingToRelocate, true);
});

// --- toUsernameAvailability / toClaimedUsername / toPublishedProfile ----------

test('toUsernameAvailability: only strict true is available, reason is non-blank text', () => {
  assert.deepEqual(toUsernameAvailability({ available: true, reason: 'ok' }), { available: true, reason: 'ok' });
  assert.deepEqual(toUsernameAvailability({ available: false }), { available: false, reason: null });
  assert.deepEqual(toUsernameAvailability({ available: 'true', reason: 'taken' }), { available: false, reason: 'taken' });
  assert.deepEqual(toUsernameAvailability({ available: 1, reason: '   ' }), { available: false, reason: null });
  assert.deepEqual(toUsernameAvailability({}), { available: false, reason: null });
  assert.deepEqual(toUsernameAvailability({ reason: 42 }), { available: false, reason: null });
});

test('toClaimedUsername: the API username wins, the requested one is the fallback', () => {
  assert.deepEqual(
    toClaimedUsername({ username: 'asha_rao', message: 'Username claimed successfully' }, 'asha'),
    { username: 'asha_rao', message: 'Username claimed successfully' },
  );
  assert.deepEqual(toClaimedUsername({}, 'asha'), { username: 'asha', message: null });
  assert.deepEqual(toClaimedUsername({ username: '   ', message: 'done' }, 'asha'), { username: 'asha', message: 'done' });
  assert.deepEqual(toClaimedUsername({ username: 42 }, 'asha'), { username: 'asha', message: null });
});

test('toPublishedProfile: publishedAt is required, boostedUntil is nullable text', () => {
  assert.deepEqual(
    toPublishedProfile({ publishedAt: '2026-12-08T00:00:00.000Z', boostedUntil: '2027-01-07T00:00:00.000Z' }),
    { publishedAt: '2026-12-08T00:00:00.000Z', boostedUntil: '2027-01-07T00:00:00.000Z' },
  );
  assert.deepEqual(toPublishedProfile({ publishedAt: '2026-12-08T00:00:00.000Z' }),
    { publishedAt: '2026-12-08T00:00:00.000Z', boostedUntil: null });
  assert.deepEqual(toPublishedProfile({ publishedAt: '2026-12-08T00:00:00.000Z', boostedUntil: '  ' }),
    { publishedAt: '2026-12-08T00:00:00.000Z', boostedUntil: null });
  for (const data of [{}, { publishedAt: '' }, { publishedAt: '   ' }, { publishedAt: 42 }]) {
    assert.throws(() => toPublishedProfile(data), /did not confirm publishing/);
  }
});

// --- college search normalisation (bodies kept verbatim, quirks included) -----

test('normalizeCollegeText: lowercases, collapses non-alphanumeric runs, trims', () => {
  assert.equal(normalizeCollegeText('ABC College'), 'abc college');
  assert.equal(normalizeCollegeText('ABC---College'), 'abc college');
  assert.equal(normalizeCollegeText('  ABC  College  '), 'abc college');
  assert.equal(normalizeCollegeText('College 360'), 'college 360');
  assert.equal(normalizeCollegeText('!!!'), '');
});

test('normalizeCollegeText: letter s survives, whitespace runs collapse', () => {
  // Fix: the trailing collapse was /s+/ (letter s) in the worktree, which
  // ate the s runs in 'infosys'/'mississippi'. It is /\s+/g as intended.
  assert.equal(normalizeCollegeText('Infosys Limited'), 'infosys limited');
  assert.equal(normalizeCollegeText('Mississippi'), 'mississippi');
});

test('collegeAcronym: initials of whitespace/comma/hyphen-separated words, stopwords dropped', () => {
  assert.equal(collegeAcronym('ABC'), 'a');
  // Fix: the split class was /[s,-]+/ (letter s) in the worktree; spaces
  // are separators as intended.
  assert.equal(collegeAcronym('Alpha Beta'), 'ab');
  assert.equal(collegeAcronym('College-of-Delhi'), 'cd');
  assert.equal(collegeAcronym('University of Delhi'), 'ud');
  assert.equal(collegeAcronym('Banaras Hindu University'), 'bhu');
});

test('collegeMatch: no usable query is listed', () => {
  assert.equal(collegeMatch('ABC College', null, undefined), 'listed');
  assert.equal(collegeMatch('ABC College', null, ''), 'listed');
  assert.equal(collegeMatch('ABC College', null, '!!!'), 'listed');
});

test('collegeMatch: exact, acronym, prefix, contains and district tiers in order', () => {
  assert.equal(collegeMatch('ABC College', null, 'abc college'), 'exact');
  // Acronym tier: collegeAcronym('Alpha Beta') is 'ab' (see Fix above).
  assert.equal(collegeMatch('Alpha Beta', null, 'ab'), 'acronym');
  assert.equal(collegeMatch('Indian Institute of Technology', null, 'indian'), 'prefix');
  assert.equal(collegeMatch('Indian Institute of Technology', null, 'technology'), 'contains');
  assert.equal(collegeMatch('ABC College', 'Hyderabad District', 'hyderabad'), 'district');
  // Exact beats a district hit for the same query.
  assert.equal(collegeMatch('Hyderabad College', 'Hyderabad', 'hyderabad college'), 'exact');
});

test('collegeMatch: a query matching nothing still reports contains, as implemented', () => {
  assert.equal(collegeMatch('ABC College', 'Hyderabad', 'zzz'), 'contains');
});

// --- toCollegeHit / toCollegeHits ----------------------------------------------

test('toCollegeHit: a full row maps its fields and derives the match tier', () => {
  assert.deepEqual(
    toCollegeHit({ id: 'c1', name: 'ABC College', district: 'Hyderabad', type: 'Private', state: 'Telangana' }, undefined),
    { id: 'c1', name: 'ABC College', district: 'Hyderabad', type: 'Private', state: 'Telangana', match: 'listed' },
  );
  assert.equal(toCollegeHit({ name: 'ABC College' }, 'abc').match, 'prefix');
  assert.equal(toCollegeHit({ name: 'ABC College', district: 'Hyderabad' }, 'hyderabad').match, 'district');
});

test('toCollegeHit: nameless and non-object rows are dropped, missing fields are null', () => {
  assert.equal(toCollegeHit(null, undefined), null);
  assert.equal(toCollegeHit('ABC', undefined), null);
  assert.equal(toCollegeHit(42, undefined), null);
  assert.equal(toCollegeHit({}, undefined), null);
  assert.equal(toCollegeHit({ name: '   ' }, undefined), null);
  assert.equal(toCollegeHit({ name: 42 }, undefined), null);
  assert.deepEqual(toCollegeHit({ name: 'ABC College', id: 42, district: 7 }, undefined),
    { id: null, name: 'ABC College', district: null, type: null, state: null, match: 'listed' });
});

test('toCollegeHits: non-array payloads are empty, invalid rows dropped, order kept', () => {
  assert.deepEqual(toCollegeHits(null, undefined), []);
  assert.deepEqual(toCollegeHits({}, undefined), []);
  assert.deepEqual(toCollegeHits('ABC', undefined), []);
  assert.deepEqual(toCollegeHits([], undefined), []);
  const hits = toCollegeHits([{ name: 'ABC College' }, null, { name: '' }, 'junk', { name: 'XYZ Institute' }], undefined);
  assert.deepEqual(hits.map((h) => h.name), ['ABC College', 'XYZ Institute']);
});

// --- toPublicProfile -------------------------------------------------------------

test('toPublicProfile: no profile in the response means no public profile', () => {
  assert.equal(toPublicProfile({}), null);
  assert.equal(toPublicProfile({ profile: null }), null);
  assert.equal(toPublicProfile({ user: { username: 'asha' } }), null);
});

test('toPublicProfile: internal ids and sensitive fields are stripped from the profile', () => {
  const rawProfile = {
    id: 'p1', userId: 'u1', headline: 'Dev', city: 'Pune',
    dob: '2004-01-01T00:00:00.000Z', gender: 'FEMALE', category: 'GENERAL',
    isPwBD: false, isExServicemen: false, resumeUrl: 'https://example.com/r.pdf',
    visibility: 'PUBLIC', profilePublic: true,
  };
  const view = toPublicProfile({
    user: { username: 'asha', fullName: 'Asha Rao' },
    profile: rawProfile,
    projects: [{ id: 'pr1', userId: 'u1', title: 'Site' }, 'junk', null, { title: 'No user id' }],
  });
  assert.deepEqual(view, {
    username: 'asha',
    fullName: 'Asha Rao',
    profile: { headline: 'Dev', city: 'Pune' },
    projects: [{ id: 'pr1', title: 'Site' }, { title: 'No user id' }],
  });
  // The mapper copies before deleting: the caller's payload is not mutated.
  assert.equal(rawProfile.id, 'p1');
  assert.equal(rawProfile.dob, '2004-01-01T00:00:00.000Z');
});

test('toPublicProfile: username and fullName go through non-blank text', () => {
  const view = toPublicProfile({ user: { username: 42, fullName: '  ' }, profile: { headline: 'Dev' } });
  assert.equal(view.username, null);
  assert.equal(view.fullName, null);
  const noUser = toPublicProfile({ profile: { headline: 'Dev' } });
  assert.equal(noUser.username, null);
  assert.equal(noUser.fullName, null);
});

test('toPublicProfile: missing or non-array projects become an empty list', () => {
  assert.deepEqual(toPublicProfile({ profile: {} }).projects, []);
  assert.deepEqual(toPublicProfile({ profile: {}, projects: 'none' }).projects, []);
  assert.deepEqual(toPublicProfile({ profile: {}, projects: null }).projects, []);
});

// --- toMyProject / toMyProjects ---------------------------------------------------

test('toMyProject: a full row maps, id and order are coerced with fallbacks', () => {
  assert.deepEqual(
    toMyProject({ id: 'pr1', title: 'Site', description: 'Desc', githubUrl: 'https://g', liveUrl: 'https://l', skills: ['React'], order: 2 }),
    { id: 'pr1', title: 'Site', description: 'Desc', githubUrl: 'https://g', liveUrl: 'https://l', skills: ['React'], order: 2 },
  );
  assert.deepEqual(toMyProject({}), {
    id: '', title: '', description: null, githubUrl: null, liveUrl: null, skills: [], order: 0,
  });
  // id goes through String() (42 -> '42'); order through asNumber with a 0 fallback.
  assert.equal(toMyProject({ id: 42 }).id, '42');
  assert.equal(toMyProject({ id: null }).id, '');
  assert.equal(toMyProject({ order: '3' }).order, 0);
  assert.equal(toMyProject({ order: Number.NaN }).order, 0);
  assert.equal(toMyProject({ title: '   ' }).title, '');
  assert.equal(toMyProject({ description: 42 }).description, null);
  assert.deepEqual(toMyProject({ skills: ['React', 5, 'Node'] }).skills, ['React', 'Node']);
});

test('toMyProjects: non-array payloads are empty and non-object rows are dropped', () => {
  assert.deepEqual(toMyProjects(undefined), []);
  assert.deepEqual(toMyProjects(null), []);
  assert.deepEqual(toMyProjects({}), []);
  assert.deepEqual(toMyProjects([]), []);
  const rows = toMyProjects([{ id: 'a', title: 'A' }, null, 'junk', 42, { id: 'b', title: 'B' }]);
  assert.deepEqual(rows.map((r) => r.id), ['a', 'b']);
  // Arrays are objects, so an array row passes the filter and maps to defaults, as implemented.
  assert.deepEqual(toMyProjects([[]]), [
    { id: '', title: '', description: null, githubUrl: null, liveUrl: null, skills: [], order: 0 },
  ]);
});

// --- toSavedJob / toSavedJobsPage ---------------------------------------------------

test('toSavedJob: a full row maps and builds the canonical jobs URL from the slug', () => {
  assert.deepEqual(
    toSavedJob({
      id: 'job-1', slug: 'a b/c', title: 'Developer', company: 'Acme',
      locations: ['Bengaluru'], employmentTypes: ['FULL_TIME'], workMode: 'REMOTE',
      expiresAt: '2026-12-20T00:00:00.000Z', applyLink: 'https://acme.example/apply',
    }, SITE),
    {
      id: 'job-1', slug: 'a b/c', title: 'Developer', company: 'Acme',
      locations: ['Bengaluru'], employmentTypes: ['FULL_TIME'], workMode: 'REMOTE',
      expiresAt: '2026-12-20T00:00:00.000Z', applyLink: 'https://acme.example/apply',
      url: 'https://fresherflow.in/jobs/a%20b%2Fc',
    },
  );
});

test('toSavedJob: a missing or blank slug means no canonical URL', () => {
  assert.deepEqual(toSavedJob({}, SITE), {
    id: '', slug: null, title: '', company: '', locations: [], employmentTypes: [],
    workMode: null, expiresAt: null, applyLink: null, url: null,
  });
  const blank = toSavedJob({ id: 7, slug: '   ', title: 42, locations: ['Pune', 3] }, SITE);
  assert.equal(blank.id, '7');
  assert.equal(blank.slug, null);
  assert.equal(blank.url, null);
  assert.equal(blank.title, '');
  assert.deepEqual(blank.locations, ['Pune']);
});

test('toSavedJobsPage: rows map, numeric total is kept, hasMore must be strict true', () => {
  const page = toSavedJobsPage({
    opportunities: [{ id: 'job-1', slug: 'job-1', title: 'Developer', company: 'Acme' }],
    total: 7,
    hasMore: true,
  }, SITE);
  assert.equal(page.jobs.length, 1);
  assert.equal(page.jobs[0].url, 'https://fresherflow.in/jobs/job-1');
  assert.equal(page.total, 7);
  assert.equal(page.truncated, true);
});

test('toSavedJobsPage: a missing total falls back to the row count, missing rows to empty', () => {
  assert.deepEqual(toSavedJobsPage({}, SITE), { jobs: [], total: 0, truncated: false });
  const page = toSavedJobsPage({ opportunities: [{ id: 'a' }, { id: 'b' }], total: '3', hasMore: 1 }, SITE);
  assert.equal(page.jobs.length, 2);
  assert.equal(page.total, 2);
  assert.equal(page.truncated, false);
  // A numeric total of 0 is kept as 0, not replaced by the row count.
  assert.equal(toSavedJobsPage({ opportunities: [{ id: 'a' }], total: 0 }, SITE).total, 0);
  assert.deepEqual(toSavedJobsPage({ opportunities: 'none' }, SITE), { jobs: [], total: 0, truncated: false });
});

// --- toApplication / toApplicationsPage ----------------------------------------------

test('toApplication: a full row maps its opportunity and builds the canonical URL', () => {
  assert.deepEqual(
    toApplication({
      id: 'app-1', stage: 'INTERVIEW',
      appliedAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-05T00:00:00.000Z',
      opportunity: {
        id: 'job-1', slug: 'dev-role', title: 'Developer', company: 'Acme',
        locations: ['Pune'], expiresAt: '2026-12-20T00:00:00.000Z',
      },
    }, SITE),
    {
      id: 'app-1', stage: 'INTERVIEW',
      appliedAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-05T00:00:00.000Z',
      opportunity: {
        id: 'job-1', slug: 'dev-role', title: 'Developer', company: 'Acme',
        locations: ['Pune'], expiresAt: '2026-12-20T00:00:00.000Z',
        url: 'https://fresherflow.in/jobs/dev-role',
      },
    },
  );
});

test('toApplication: missing opportunity stays null, blank stage defaults to APPLIED', () => {
  assert.deepEqual(toApplication({}, SITE), {
    id: '', stage: 'APPLIED', appliedAt: null, updatedAt: null, opportunity: null,
  });
  assert.equal(toApplication({ opportunity: null }, SITE).opportunity, null);
  assert.equal(toApplication({ stage: '   ' }, SITE).stage, 'APPLIED');
  assert.equal(toApplication({ stage: 42, id: 9 }, SITE).stage, 'APPLIED');
  assert.equal(toApplication({ id: 9 }, SITE).id, '9');
  assert.deepEqual(toApplication({ opportunity: {} }, SITE).opportunity, {
    id: '', slug: null, title: '', company: '', locations: [], expiresAt: null, url: null,
  });
});

test('toApplicationsPage: pagination numbers pass through and hasMore is page < pages', () => {
  const page = toApplicationsPage({
    data: [{ id: 'app-1', stage: 'APPLIED', opportunity: null }],
    pagination: { page: 2, pages: 3, total: 9 },
  }, SITE);
  assert.equal(page.applications.length, 1);
  assert.deepEqual([page.total, page.page, page.hasMore], [9, 2, true]);

  const last = toApplicationsPage({ data: [], pagination: { page: 3, pages: 3, total: 9 } }, SITE);
  assert.equal(last.hasMore, false);
});

test('toApplicationsPage: missing pagination defaults to page 1 of 1 with row-count total', () => {
  assert.deepEqual(toApplicationsPage({}, SITE), { applications: [], total: 0, page: 1, hasMore: false });
  const page = toApplicationsPage({ data: [{ id: 'a' }, { id: 'b' }] }, SITE);
  assert.deepEqual([page.total, page.page, page.hasMore], [2, 1, false]);
  // Non-numeric pagination fields fall back the same way, as implemented.
  const junk = toApplicationsPage({
    data: [{ id: 'a' }],
    pagination: { page: '2', pages: '3', total: '9' },
  }, SITE);
  assert.deepEqual([junk.total, junk.page, junk.hasMore], [1, 1, false]);
  assert.deepEqual(toApplicationsPage({ data: 'none' }, SITE).applications, []);
  // A numeric total of 0 is kept, not replaced by the row count.
  assert.equal(toApplicationsPage({ data: [{ id: 'a' }], pagination: { total: 0 } }, SITE).total, 0);
});
