import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

/**
 * Characterization of the get_public_profile tool's inline text composition,
 * lifted verbatim from the handler in src/tools/get-public-profile.ts.
 *
 * Seam: toPublicProfileText(view, requestedUsername) — pure shaping of the
 * parsed PublicProfileView (api/account.ts) into the text preview. The
 * handler keeps the fetch, the 404 -> found:false branch, registration and
 * the structured/text return envelope.
 *
 * Derivations as implemented:
 *   heading  '# ' + (fullName ?? view.username ?? requestedUsername)
 *            + (view.username ? ' (@' + view.username + ')' : '')
 *   headline/about lines only when typeof string && truthy (verbatim)
 *   education = [gradCourse, gradSpecialization, gradYear ? 'graduating '+y : null]
 *            filtered to non-empty strings, joined with ' '
 *   skills   = string elements of profile.skills ('' kept), joined ', '
 *   projects = string non-empty row.title values, joined '; '
 * Lines keep their order and are joined with '\n', null lines dropped.
 * Malformed access semantics are preserved verbatim (projects is read with
 * .map directly): a null projects or null row throws TypeError, exactly as
 * the inline block did — the API mapper guarantees those inputs today.
 */

const { toPublicProfileText } = await loadModule('tools/get-public-profile.ts', 'src');

const fullView = () => ({
  username: 'asha',
  fullName: 'Asha Rao',
  profile: {
    headline: 'Frontend developer',
    about: 'Builds things.',
    gradCourse: 'B.Tech',
    gradSpecialization: 'Computer Science',
    gradYear: 2026,
    skills: ['React', 'TypeScript'],
  },
  projects: [{ title: 'Portfolio' }, { title: 'Chat App' }],
});

test('toPublicProfileText: full profile composes heading, headline, about, education, skills, projects in order', () => {
  assert.equal(
    toPublicProfileText(fullView(), 'asha'),
    [
      '# Asha Rao (@asha)',
      'Frontend developer',
      'Builds things.',
      'Education: B.Tech Computer Science graduating 2026',
      'Skills: React, TypeScript',
      'Projects: Portfolio; Chat App',
    ].join('\n'),
  );
});

test('toPublicProfileText: heading falls back fullName ?? view.username ?? requested username', () => {
  assert.equal(toPublicProfileText({ ...fullView(), fullName: null }, 'asha').split('\n')[0], '# asha (@asha)');
  assert.equal(
    toPublicProfileText({ username: null, fullName: null, profile: {}, projects: [] }, 'someone'),
    '# someone',
  );
  // The requested username is used verbatim, including a leading @.
  assert.equal(
    toPublicProfileText({ username: null, fullName: null, profile: {}, projects: [] }, '@someone'),
    '# @someone',
  );
  // ?? does not fall through on '': an empty fullName stays the heading name.
  assert.equal(
    toPublicProfileText({ ...fullView(), fullName: '', profile: {}, projects: [] }, 'asha').split('\n')[0],
    '#  (@asha)',
  );
});

test('toPublicProfileText: null profile and missing fields collapse to the heading only', () => {
  assert.equal(
    toPublicProfileText({ username: 'asha', fullName: 'Asha Rao', profile: null, projects: [] }, 'asha'),
    '# Asha Rao (@asha)',
  );
  assert.equal(
    toPublicProfileText({ username: null, fullName: null, profile: {}, projects: [] }, 'asha'),
    '# asha',
  );
});

test('toPublicProfileText: headline/about require a truthy string and pass through verbatim', () => {
  const text = toPublicProfileText({
    username: 'asha',
    fullName: 'Asha Rao',
    profile: { headline: ' ', about: 42 },
    projects: [],
  }, 'asha');
  // Whitespace headline is truthy and kept as its own line; numeric about drops.
  assert.equal(text, '# Asha Rao (@asha)\n ');
  assert.equal(
    toPublicProfileText({
      username: 'asha',
      fullName: 'Asha Rao',
      profile: { headline: '', about: '' },
      projects: [],
    }, 'asha'),
    '# Asha Rao (@asha)',
  );
});

test('toPublicProfileText: education joins non-empty string parts; gradYear uses truthiness', () => {
  const educationOf = (profile) =>
    toPublicProfileText({ username: 'asha', fullName: 'Asha Rao', profile, projects: [] }, 'asha');

  assert.equal(educationOf({ gradCourse: 'B.Tech' }), '# Asha Rao (@asha)\nEducation: B.Tech');
  assert.equal(educationOf({ gradYear: '2026' }), '# Asha Rao (@asha)\nEducation: graduating 2026');
  // gradYear 0 is falsy -> no graduating fragment, and no Education line alone.
  assert.equal(educationOf({ gradYear: 0 }), '# Asha Rao (@asha)');
  // Non-string parts and empty strings are filtered out.
  assert.equal(
    educationOf({ gradCourse: 42, gradSpecialization: '', gradYear: 2026 }),
    '# Asha Rao (@asha)\nEducation: graduating 2026',
  );
  // Whitespace-only course is a non-empty string and is kept verbatim.
  assert.equal(educationOf({ gradCourse: ' ' }), '# Asha Rao (@asha)\nEducation:  ');
});

test('toPublicProfileText: skills keeps string elements only (empty string kept), non-array -> no line', () => {
  const withSkills = (skills) =>
    toPublicProfileText({ username: 'asha', fullName: 'Asha Rao', profile: { skills }, projects: [] }, 'asha');

  assert.equal(withSkills(['React', 42, null, 'Go']), '# Asha Rao (@asha)\nSkills: React, Go');
  // '' passes the typeof filter, so it joins as an empty segment.
  assert.equal(withSkills(['', 'React']), '# Asha Rao (@asha)\nSkills: , React');
  assert.equal(withSkills('React'), '# Asha Rao (@asha)');
  assert.equal(withSkills([]), '# Asha Rao (@asha)');
});

test('toPublicProfileText: project titles require non-empty strings, joined with "; "', () => {
  const withProjects = (projects) =>
    toPublicProfileText({ username: 'asha', fullName: 'Asha Rao', profile: {}, projects }, 'asha');

  assert.equal(withProjects([{ title: 'Portfolio' }, { title: 42 }, { title: '' }, {}]), '# Asha Rao (@asha)\nProjects: Portfolio');
  assert.equal(withProjects([{ title: ' ' }]), '# Asha Rao (@asha)\nProjects:  ');
  assert.equal(withProjects([{}]), '# Asha Rao (@asha)');
});

test('toPublicProfileText: malformed projects access throws TypeError, exactly as the inline block did', () => {
  // The API mapper (toPublicProfile) guarantees an array of records today;
  // the shaping itself adds no guard, as implemented inline.
  assert.throws(
    () => toPublicProfileText({ username: 'asha', fullName: 'Asha Rao', profile: {}, projects: null }, 'asha'),
    TypeError,
  );
  assert.throws(
    () => toPublicProfileText({ username: 'asha', fullName: 'Asha Rao', profile: {}, projects: [null] }, 'asha'),
    TypeError,
  );
});
