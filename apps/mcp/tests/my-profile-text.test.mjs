import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

/**
 * Characterization of the get_my_profile tool's inline text composition,
 * lifted verbatim from the handler in src/tools/get-my-profile.ts.
 *
 * Seam: toMyProfileText(profile) — pure shaping of the parsed MyProfile
 * (api/account.ts toMyProfile output) into the text preview. The handler
 * keeps the fetch, the 404/no-profile branch, registration and envelopes.
 *
 * Derivations as implemented:
 *   headline line  headline ?? 'FresherFlow profile', then completion %
 *   education      [gradCourse, gradSpecialization, gradYear ? 'graduating '+y : null]
 *                  .filter(Boolean).join(' ')   (Boolean, not typeof:
 *                  non-string truthy values survive and join-coerce)
 *   list lines     preferredCities / workModes / skills, each only when
 *                  .length is truthy, joined ', ' — no guard, so a null
 *                  list throws TypeError exactly as inline did (the API
 *                  mapper guarantees arrays today)
 *   availability   only when truthy, verbatim
 * Line order: headline, Education, Preferred cities, Work modes, Skills,
 * Availability; null lines dropped, joined '\n'.
 */

const { toMyProfileText } = await loadModule('tools/get-my-profile.ts', 'src');

const fullProfile = (overrides = {}) => ({
  completionPercentage: 80,
  educationLevel: 'GRADUATE',
  gradCourse: 'B.Tech',
  gradSpecialization: 'Computer Science',
  gradYear: 2026,
  pgCourse: null,
  pgSpecialization: null,
  pgYear: null,
  tenthYear: null,
  twelfthYear: null,
  interestedIn: [],
  preferredCities: ['Hyderabad', 'Bangalore'],
  workModes: ['Hybrid'],
  availability: 'Immediate',
  skills: ['React', 'Go'],
  headline: 'Frontend developer',
  about: null,
  githubUrl: null,
  linkedinUrl: null,
  portfolioUrl: null,
  expectedCtc: null,
  openToRecruiters: null,
  collegeName: null,
  collegeState: null,
  collegeId: null,
  firstName: 'Asha',
  lastName: 'Rao',
  currentCity: null,
  avatarUrl: null,
  profilePublishedAt: null,
  resumeUrl: null,
  willingToRelocate: null,
  ...overrides,
});

test('toMyProfileText: full profile composes all six lines in order', () => {
  assert.equal(
    toMyProfileText(fullProfile()),
    [
      'Frontend developer — 80% complete',
      'Education: B.Tech Computer Science graduating 2026',
      'Preferred cities: Hyderabad, Bangalore',
      'Work modes: Hybrid',
      'Skills: React, Go',
      'Availability: Immediate',
    ].join('\n'),
  );
});

test('toMyProfileText: headline falls back only on nullish (??), completion renders verbatim', () => {
  assert.equal(
    toMyProfileText(fullProfile({ headline: null })).split('\n')[0],
    'FresherFlow profile — 80% complete',
  );
  // '' is not nullish: it stays, leaving the separator-led first line.
  assert.equal(
    toMyProfileText(fullProfile({ headline: '' })).split('\n')[0],
    ' — 80% complete',
  );
  assert.equal(
    toMyProfileText(fullProfile({ headline: ' ', completionPercentage: 0 })).split('\n')[0],
    '  — 0% complete',
  );
  assert.equal(
    toMyProfileText(fullProfile({ completionPercentage: 42.5 })).split('\n')[0],
    'Frontend developer — 42.5% complete',
  );
});

test('toMyProfileText: education joins Boolean-filtered parts; gradYear 0 drops its fragment', () => {
  const textOf = (overrides) => toMyProfileText(fullProfile({
    gradCourse: null,
    gradSpecialization: null,
    gradYear: null,
    preferredCities: [],
    workModes: [],
    skills: [],
    availability: null,
    ...overrides,
  }));

  assert.equal(textOf({ gradYear: 2026 }), 'Frontend developer — 80% complete\nEducation: graduating 2026');
  assert.equal(textOf({ gradYear: 0 }), 'Frontend developer — 80% complete');
  assert.equal(textOf({ gradCourse: '' }), 'Frontend developer — 80% complete');
  // Whitespace course is truthy and kept verbatim after the label space.
  assert.equal(textOf({ gradCourse: ' ' }), 'Frontend developer — 80% complete\nEducation:  ');
  // filter(Boolean) is not a typeof filter: a numeric course survives and
  // join-coerces it (unreachable via toMyProfile, pinned as implemented).
  assert.equal(textOf({ gradCourse: 42 }), 'Frontend developer — 80% complete\nEducation: 42');
});

test('toMyProfileText: empty lists and falsy availability omit their lines; whitespace values are kept', () => {
  const bare = toMyProfileText(fullProfile({
    gradCourse: null,
    gradSpecialization: null,
    gradYear: null,
    preferredCities: [],
    workModes: [],
    skills: [],
    availability: '',
  }));
  assert.equal(bare, 'Frontend developer — 80% complete');

  const spaced = toMyProfileText(fullProfile({
    gradCourse: null,
    gradSpecialization: null,
    gradYear: null,
    preferredCities: [' '],
    workModes: [],
    skills: [''],
    availability: ' ',
  }));
  assert.equal(spaced, [
    'Frontend developer — 80% complete',
    'Preferred cities:  ',
    'Skills: ',
    'Availability:  ',
  ].join('\n'));
});

test('toMyProfileText: list elements join-coerce (null element renders empty), as Array.join does', () => {
  const text = toMyProfileText(fullProfile({
    gradCourse: null,
    gradSpecialization: null,
    gradYear: null,
    preferredCities: [],
    workModes: [],
    skills: ['React', null, 'Go'],
    availability: null,
  }));
  assert.equal(text, 'Frontend developer — 80% complete\nSkills: React, , Go');
});

test('toMyProfileText: a null/undefined list throws on .length, exactly as the inline block did', () => {
  // toMyProfile guarantees arrays via asTextList today; the shaping adds no
  // guard, as implemented inline.
  assert.throws(() => toMyProfileText(fullProfile({ preferredCities: null })), TypeError);
  assert.throws(() => toMyProfileText(fullProfile({ skills: undefined })), TypeError);
});
