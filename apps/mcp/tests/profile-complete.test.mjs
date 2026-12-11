import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

const {
  setApiBaseUrl, runWithAccessToken,
  registerUpdateMyDemographics, registerGetPublicProfile,
  registerListMyProjects, registerAddProject, registerUpdateProject, registerDeleteProject,
  registerUpdateMyProfile, registerSearchColleges, planProfileUpdate,
} = await loadModule('tests/helpers/profile-entry.ts', '.');
setApiBaseUrl('https://api.example.com');

let projectsStore = [
  { id: 'p1', title: 'Chat App', description: 'Realtime chat', githubUrl: 'https://github.com/x/chat', liveUrl: null, skills: ['React'], order: 0 },
  { id: 'p2', title: 'Notes App', description: null, githubUrl: null, liveUrl: null, skills: [], order: 1 },
];
const counts = { demographicsPut: 0, projectPost: 0, projectPatch: 0, projectDelete: 0 };
let demographicsBody = null;

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

globalThis.fetch = async (url, options = {}) => {
  const path = String(url);
  const method = options.method ?? 'GET';
  if (path.includes('/api/profile/public/')) {
    const username = decodeURIComponent(path.split('/api/profile/public/')[1]).replace(/^@/, '');
    if (username === 'ghost') return jsonResponse({ error: { message: 'Candidate not found' } }, 404);
    return jsonResponse({
      user: { id: 'u-secret', fullName: 'Asha Rao', username: 'asha', createdAt: '2026-01-01T00:00:00.000Z' },
      profile: {
        id: 'prof-secret', userId: 'u-secret', headline: 'Full-stack developer', skills: ['React', 'Node.js'],
        gradCourse: 'B.Tech', gradSpecialization: 'Computer Science', gradYear: 2026,
        dob: '2004-01-01', gender: 'FEMALE', category: 'OBC', resumeUrl: 'https://example.com/r.pdf',
        visibility: 'PUBLIC', profilePublic: true,
      },
      projects: [{ id: 'p1', userId: 'u-secret', title: 'Chat App' }],
    });
  }
  if (path.includes('/api/profile/demographics')) {
    counts.demographicsPut += 1;
    demographicsBody = JSON.parse(options.body);
    return jsonResponse({ profile: { completionPercentage: 80 } });
  }
  if (path.includes('/api/internal/mcp/whoami')) {
    return jsonResponse({
      signedIn: true, mcpRole: 'user',
      user: { id: 'u1', username: 'asha', fullName: 'Old Name', firstName: 'Old', lastName: 'Name', email: null, role: 'user', trustLevel: null, status: 'ACTIVE' },
      permissions: [], capabilities: {},
    });
  }
  if (path.includes('/api/candidate/projects')) {
    if (method === 'GET') return jsonResponse({ success: true, data: projectsStore });
    if (method === 'POST') {
      counts.projectPost += 1;
      const body = JSON.parse(options.body);
      const created = { id: 'p-new', description: null, githubUrl: null, liveUrl: null, skills: [], order: 0, ...body };
      projectsStore.push(created);
      return jsonResponse({ success: true, data: created });
    }
    const id = decodeURIComponent(path.split('/api/candidate/projects/')[1] ?? '');
    if (method === 'PATCH') {
      counts.projectPatch += 1;
      const body = JSON.parse(options.body);
      projectsStore = projectsStore.map((p) => (p.id === id ? { ...p, ...body } : p));
      return jsonResponse({ success: true, message: 'Project updated successfully' });
    }
    if (method === 'DELETE') {
      counts.projectDelete += 1;
      projectsStore = projectsStore.filter((p) => p.id !== id);
      return jsonResponse({ success: true, message: 'Project deleted successfully' });
    }
  }
  if (path.includes('/api/profile')) {
    return jsonResponse({
      profile: {
        completionPercentage: 70, educationLevel: 'DEGREE', gradCourse: 'B.Tech', gradSpecialization: 'Computer Science',
        gradYear: 2026, pgCourse: null, pgSpecialization: null, pgYear: null, tenthYear: null, twelfthYear: 2022,
        interestedIn: ['EMPLOYMENT'], preferredCities: ['Bengaluru'], workModes: ['REMOTE'], availability: 'IMMEDIATE',
        skills: [], headline: null, about: null, githubUrl: null, linkedinUrl: null, portfolioUrl: null,
        expectedCtc: null, openToRecruiters: false, collegeName: null, collegeState: null,
        avatarUrl: null, profilePublishedAt: null, resumeUrl: null, willingToRelocate: true,
      },
    });
  }
  throw new Error(`unexpected fetch ${method} ${path}`);
};

const registered = new Map();
const server = { registerTool(name, config, handler) { registered.set(name, { config, handler }); } };
registerUpdateMyDemographics(server);
registerGetPublicProfile(server);
registerListMyProjects(server);
registerAddProject(server);
registerUpdateProject(server);
registerDeleteProject(server);
registerUpdateMyProfile(server);
registerSearchColleges(server, 'https://fresherflow.in');

const call = (name, args) => runWithAccessToken('token', () => registered.get(name).handler(args));

test('demographics preview saves nothing; confirm sends only supplied fields', async () => {
  const empty = await call('update_my_demographics', {});
  assert.equal(empty.structuredContent.updated, false);
  assert.equal(empty.structuredContent.requiresConfirmation, false);

  const preview = await call('update_my_demographics', { dob: '2004-05-06', category: 'OBC' });
  assert.equal(preview.structuredContent.requiresConfirmation, true);
  assert.deepEqual(preview.structuredContent.changedFields, ['dob', 'category']);
  assert.equal(counts.demographicsPut, 0);

  const saved = await call('update_my_demographics', { dob: '2004-05-06', category: 'OBC', confirm: true });
  assert.equal(saved.structuredContent.updated, true);
  assert.deepEqual(demographicsBody, { dob: '2004-05-06', category: 'OBC' });
  assert.equal(counts.demographicsPut, 1);
});

test('public profile strips ids and demographics; missing user is found:false', async () => {
  const view = await call('get_public_profile', { username: '@asha' });
  assert.equal(view.structuredContent.found, true);
  assert.equal(view.structuredContent.fullName, 'Asha Rao');
  const profile = view.structuredContent.profile;
  assert.ok(!('id' in profile) && !('userId' in profile) && !('dob' in profile) && !('gender' in profile) && !('category' in profile) && !('resumeUrl' in profile) && !('visibility' in profile) && !('profilePublic' in profile));
  assert.ok(!('userId' in view.structuredContent.projects[0]));

  const ghost = await call('get_public_profile', { username: 'ghost' });
  assert.equal(ghost.structuredContent.found, false);
  assert.equal(ghost.structuredContent.profile, null);
});

test('projects: list, add preview/confirm, update preview/confirm/no-op, delete preview/confirm', async () => {
  const list = await call('list_my_projects', {});
  assert.equal(list.structuredContent.total, 2);

  const addPreview = await call('add_project', { title: 'New App', skills: ['Python'] });
  assert.equal(addPreview.structuredContent.requiresConfirmation, true);
  assert.equal(counts.projectPost, 0);
  const added = await call('add_project', { title: 'New App', skills: ['Python'], confirm: true });
  assert.equal(added.structuredContent.created, true);
  assert.equal(added.structuredContent.project.id, 'p-new');
  assert.equal(counts.projectPost, 1);

  const updPreview = await call('update_project', { id: 'p1', title: 'Chat App v2' });
  assert.equal(updPreview.structuredContent.requiresConfirmation, true);
  assert.deepEqual(updPreview.structuredContent.changedFields, ['title']);
  assert.equal(counts.projectPatch, 0);
  const updated = await call('update_project', { id: 'p1', title: 'Chat App v2', confirm: true });
  assert.equal(updated.structuredContent.updated, true);
  assert.equal(updated.structuredContent.project.title, 'Chat App v2');
  assert.equal(counts.projectPatch, 1);
  const noop = await call('update_project', { id: 'p1', title: 'Chat App v2', confirm: true });
  assert.equal(noop.structuredContent.updated, false);
  assert.equal(counts.projectPatch, 1);

  const missing = await call('update_project', { id: 'nope', title: 'X' });
  assert.equal(missing.structuredContent.found, false);

  const delPreview = await call('delete_project', { id: 'p2' });
  assert.equal(delPreview.structuredContent.requiresConfirmation, true);
  assert.equal(delPreview.structuredContent.title, 'Notes App');
  assert.equal(counts.projectDelete, 0);
  const deleted = await call('delete_project', { id: 'p2', confirm: true });
  assert.equal(deleted.structuredContent.deleted, true);
  assert.equal(counts.projectDelete, 1);
});

test('planner carries collegeId from search_colleges into the update payload', () => {
  const plan = planProfileUpdate(
    { collegeId: null, collegeName: null, collegeState: null, skills: [], preferredCities: [] },
    { collegeId: 'c1', collegeName: 'ABC Institute', collegeState: 'Maharashtra' },
  );
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.payload, { collegeId: 'c1', collegeName: 'ABC Institute', collegeState: 'Maharashtra' });
});

test('firstName preview diffs against whoami first/last name, not a false null', async () => {
  const preview = await call('update_my_profile', { firstName: 'New' });
  assert.equal(preview.structuredContent.requiresConfirmation, true);
  assert.deepEqual(preview.structuredContent.preview, [{ field: 'firstName', from: 'Old', to: 'New' }]);
});

test('search_colleges maps the website colleges dataset and forwards q/state/limit', async () => {
  let seenUrl = '';
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    seenUrl = String(url);
    return jsonResponse([
      { id: 'c1', name: 'ABC Institute', district: 'Pune', type: 'Engineering', state: 'Maharashtra' },
      { id: 'c2', name: 'Abc', district: 'Pune', type: 'College', state: 'Maharashtra' },
      { id: 'c3', name: 'Zeta College', district: 'Abc District', type: 'College', state: 'Goa' },
      { name: 'No Id College' },
      { bad: 1 },
    ]);
  };
  try {
    const result = await call('search_colleges', { q: 'abc', state: 'Maharashtra', limit: 5 });
    assert.equal(result.structuredContent.total, 4);
    assert.deepEqual(result.structuredContent.colleges[0], { id: 'c1', name: 'ABC Institute', district: 'Pune', type: 'Engineering', state: 'Maharashtra', match: 'prefix' });
    assert.equal(result.structuredContent.colleges[1].match, 'exact');
    assert.equal(result.structuredContent.colleges[2].match, 'district');
    assert.match(seenUrl, /\/api\/colleges\/search\?/);
    assert.match(seenUrl, /q=abc/);
    assert.match(seenUrl, /state=Maharashtra/);
    assert.match(seenUrl, /limit=5/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});