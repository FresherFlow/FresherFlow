import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

const { setApiBaseUrl, runWithAccessToken, registerUpdateMyProfile, planProfileUpdate } =
  await loadModule('tests/helpers/profile-entry.ts', '.');
setApiBaseUrl('https://api.example.com');

const currentRaw = {
  completionPercentage: 70,
  educationLevel: 'DEGREE',
  gradCourse: 'B.Tech',
  gradSpecialization: 'Computer Science',
  gradYear: 2026,
  pgCourse: null, pgSpecialization: null, pgYear: null,
  tenthYear: null, twelfthYear: 2022,
  interestedIn: ['EMPLOYMENT'],
  preferredCities: ['Bengaluru'],
  workModes: ['REMOTE'],
  availability: 'IMMEDIATE',
  skills: ['JavaScript'],
  headline: 'Aspiring developer',
  about: null, githubUrl: null, linkedinUrl: null, portfolioUrl: null,
  expectedCtc: null, openToRecruiters: false, collegeName: null, collegeState: null,
  resumeUrl: null,
  willingToRelocate: true,
  // Demographics the API returns but the MCP layer must never surface.
  dob: '2004-01-01T00:00:00.000Z',
  gender: 'FEMALE',
  category: 'OBC',
};

const currentProfile = {
  completionPercentage: 70, educationLevel: 'DEGREE', gradCourse: 'B.Tech',
  gradSpecialization: 'Computer Science', gradYear: 2026, pgCourse: null,
  pgSpecialization: null, pgYear: null, tenthYear: null, twelfthYear: 2022,
  interestedIn: ['EMPLOYMENT'], preferredCities: ['Bengaluru'], workModes: ['REMOTE'],
  availability: 'IMMEDIATE', skills: ['JavaScript'], headline: 'Aspiring developer',
  about: null, githubUrl: null, linkedinUrl: null, portfolioUrl: null,
  expectedCtc: null, openToRecruiters: false, collegeName: null, collegeState: null,
  resumeUrl: null, willingToRelocate: true,
};

let mode = 'found';
const putBodies = [];
function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}
globalThis.fetch = async (url, options = {}) => {
  const path = String(url);
  if (!path.includes('/api/profile')) throw new Error(`unexpected fetch ${path}`);
  if (options.method === 'PUT') {
    const body = JSON.parse(options.body);
    putBodies.push(body);
    return jsonResponse({ profile: { ...currentRaw, ...body, completionPercentage: 80 } });
  }
  if (mode === 'missing') return jsonResponse({ error: { message: 'Profile not found' } }, 404);
  return jsonResponse({ profile: currentRaw });
};

const registered = new Map();
registerUpdateMyProfile({
  registerTool(name, config, handler) { registered.set(name, { config, handler }); },
});
const tool = registered.get('update_my_profile');
const call = (args) => runWithAccessToken('token', () => tool.handler(args));

test('annotations mark a confirmed overwrite bounded to FresherFlow', () => {
  assert.deepEqual(
    { readOnlyHint: tool.config.annotations.readOnlyHint, destructiveHint: tool.config.annotations.destructiveHint, openWorldHint: tool.config.annotations.openWorldHint },
    { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  );
});

test('first call previews only (nothing saved); confirm saves just the diff, demographics stripped', async () => {
  const before = putBodies.length;
  const preview = await call({ addSkills: ['Python', 'react'] });
  assert.equal(preview.structuredContent.requiresConfirmation, true);
  assert.equal(preview.structuredContent.updated, false);
  assert.deepEqual(preview.structuredContent.changedFields, ['skills']);
  assert.deepEqual(preview.structuredContent.preview[0].to, ['JavaScript', 'Python', 'react']);
  assert.equal(putBodies.length, before, 'preview must not PUT');

  const saved = await call({ addSkills: ['Python', 'react'], confirm: true });
  assert.equal(saved.structuredContent.updated, true);
  assert.deepEqual(saved.structuredContent.changedFields, ['skills']);
  assert.deepEqual(putBodies.at(-1), { skills: ['JavaScript', 'Python', 'react'] });
  assert.equal(saved.structuredContent.completionPercentage, 80);
  assert.deepEqual(saved.structuredContent.profile.skills, ['JavaScript', 'Python', 'react']);
  assert.ok(!('dob' in saved.structuredContent.profile), 'dob must not leak into MCP results');
  assert.ok(!('gender' in saved.structuredContent.profile), 'gender must not leak into MCP results');
});

test('no-op values save nothing and need no confirmation', async () => {
  const before = putBodies.length;
  const result = await call({ availability: 'IMMEDIATE' });
  assert.equal(result.structuredContent.updated, false);
  assert.equal(result.structuredContent.requiresConfirmation, false);
  assert.deepEqual(result.structuredContent.changedFields, []);
  assert.equal(putBodies.length, before);
});

test('planner conflicts and caps: skills modes, 10-skill cap, 5-city cap, case-insensitive removal', () => {
  const conflict = planProfileUpdate(currentProfile, { skills: ['Go'], removeSkills: ['JavaScript'] });
  assert.equal(conflict.ok, false);

  const ten = { ...currentProfile, skills: Array.from({ length: 10 }, (_, i) => `S${i}`) };
  assert.equal(planProfileUpdate(ten, { addSkills: ['OneMore'] }).ok, false);

  const cities = planProfileUpdate(currentProfile, { preferredCities: ['A', 'B', 'C', 'D', 'E', 'F'] });
  assert.equal(cities.ok, false);

  const removed = planProfileUpdate(
    { ...currentProfile, skills: ['JavaScript', 'Python'] },
    { removeSkills: ['javascript'] },
  );
  assert.equal(removed.ok, true);
  assert.deepEqual(removed.preview, [{ field: 'skills', from: ['JavaScript', 'Python'], to: ['Python'] }]);
});

test('resume-style extraction plans every professional field and ignores demographics', () => {
  const plan = planProfileUpdate(currentProfile, {
    about: 'Full-stack developer from Bengaluru',
    githubUrl: 'https://github.com/example',
    linkedinUrl: 'https://www.linkedin.com/in/example',
    expectedCtc: 6,
    openToRecruiters: true,
    collegeName: 'Example Institute',
    addSkills: ['Python'],
    dob: '2004-01-01',
    gender: 'FEMALE',
  });
  assert.equal(plan.ok, true);
  assert.deepEqual([...plan.changedFields].sort(), ['about', 'collegeName', 'expectedCtc', 'githubUrl', 'linkedinUrl', 'openToRecruiters', 'skills']);
  assert.ok(!('dob' in plan.payload) && !('gender' in plan.payload));
});

test('confirming a resume-style update sends only changed professional fields', async () => {
  const result = await call({ about: 'Full-stack developer from Bengaluru', expectedCtc: 6, addSkills: ['Python'], confirm: true });
  assert.equal(result.structuredContent.updated, true);
  const body = putBodies.at(-1);
  assert.deepEqual(Object.keys(body).sort(), ['about', 'expectedCtc', 'skills']);
  assert.equal(body.expectedCtc, 6);
  assert.ok(!('dob' in body));
  assert.equal(result.structuredContent.profile.about, 'Full-stack developer from Bengaluru');
});

test('missing profile returns found:false and never PUTs', async () => {
  mode = 'missing';
  const before = putBodies.length;
  const result = await call({ availability: 'DAYS_15', confirm: true });
  assert.equal(result.structuredContent.found, false);
  assert.equal(result.structuredContent.updated, false);
  assert.equal(putBodies.length, before);
  mode = 'found';
});