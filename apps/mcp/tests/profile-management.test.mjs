import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

const {
  setApiBaseUrl, runWithAccessToken,
  registerCheckUsername, registerClaimUsername,
  registerPublishMyProfile,
} = await loadModule('tests/helpers/profile-entry.ts', '.');
setApiBaseUrl('https://api.example.com');

let alreadyPublished = false;
let currentUsername = null;
const calls = { claim: [], publish: 0 };

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const currentRaw = {
  completionPercentage: 70, educationLevel: 'DEGREE', gradCourse: 'B.Tech',
  gradSpecialization: 'Computer Science', gradYear: 2026, pgCourse: null,
  pgSpecialization: null, pgYear: null, tenthYear: null, twelfthYear: 2022,
  interestedIn: ['EMPLOYMENT'], preferredCities: ['Bengaluru'], workModes: ['REMOTE'],
  availability: 'IMMEDIATE', skills: ['JavaScript'], headline: 'Aspiring developer',
  about: null, githubUrl: null, linkedinUrl: null, portfolioUrl: null,
  expectedCtc: null, openToRecruiters: false, collegeName: null, collegeState: null,
  profilePublishedAt: null, resumeUrl: null, willingToRelocate: true,
  dob: '2004-01-01T00:00:00.000Z', gender: 'FEMALE',
};

globalThis.fetch = async (url, options = {}) => {
  const path = String(url);
  if (path.includes('/api/internal/mcp/whoami')) {
    return jsonResponse({
      signedIn: true, mcpRole: 'user',
      user: { id: 'u1', username: currentUsername, fullName: 'Asha Rao', firstName: 'Asha', lastName: 'Rao', email: null, role: 'user', trustLevel: null, status: 'ACTIVE' },
      permissions: [], capabilities: {},
    });
  }
  if (path.includes('/api/profile/username/check')) {
    const username = new URL(path).searchParams.get('username') ?? '';
    const available = username !== 'taken_name';
    return jsonResponse(available ? { available: true } : { available: false });
  }
  if (path.includes('/api/profile/username/claim')) {
    const body = JSON.parse(options.body);
    calls.claim.push(body);
    currentUsername = body.username;
    return jsonResponse({ username: body.username, message: 'Username claimed successfully' });
  }
  if (path.includes('/api/profile/publish')) {
    calls.publish += 1;
    return jsonResponse({ publishedAt: '2026-12-08T00:00:00.000Z', boostedUntil: '2027-01-07T00:00:00.000Z' });
  }
  if (path.includes('/api/profile')) {
    return jsonResponse({
      profile: {
        ...currentRaw,
        profilePublishedAt: alreadyPublished ? '2026-12-01T00:00:00.000Z' : null,
      },
    });
  }
  throw new Error(`unexpected fetch ${path}`);
};

const registered = new Map();
const server = {
  registerTool(name, config, handler) { registered.set(name, { config, handler }); },
};
registerCheckUsername(server);
registerClaimUsername(server);
registerPublishMyProfile(server);

const call = (name, args) => runWithAccessToken('token', () => registered.get(name).handler(args));

test('check_username reports availability', async () => {
  const free = await call('check_username', { username: 'free_name' });
  assert.equal(free.structuredContent.available, true);
  assert.equal(free.structuredContent.reason, null);
  const taken = await call('check_username', { username: 'taken_name' });
  assert.equal(taken.structuredContent.available, false);
});

test('claim_username previews without claiming, then confirm claims exactly once', async () => {
  const preview = await call('claim_username', { username: 'free_name' });
  assert.equal(preview.structuredContent.requiresConfirmation, true);
  assert.equal(preview.structuredContent.claimed, false);
  assert.equal(calls.claim.length, 0);

  const claimed = await call('claim_username', { username: 'free_name', confirm: true });
  assert.equal(claimed.structuredContent.claimed, true);
  assert.equal(claimed.structuredContent.username, 'free_name');
  assert.deepEqual(calls.claim.at(-1), { username: 'free_name' });

  const taken = await call('claim_username', { username: 'taken_name', confirm: true });
  assert.equal(taken.structuredContent.claimed, false);
  assert.equal(taken.structuredContent.requiresConfirmation, false);
  assert.equal(calls.claim.length, 1, 'taken username must never POST');

  const again = await call('claim_username', { username: 'other_name', confirm: true });
  assert.equal(again.structuredContent.claimed, false);
  assert.equal(again.structuredContent.username, 'free_name');
  assert.match(again.structuredContent.message, /already set/i);
  assert.equal(calls.claim.length, 1, 'already-claimed account must never POST again');
});


test('publish_my_profile previews, publishes once, then no-ops when already published', async () => {
  const preview = await call('publish_my_profile', {});
  assert.equal(preview.structuredContent.requiresConfirmation, true);
  assert.equal(preview.structuredContent.published, false);
  assert.equal(calls.publish, 0);

  const published = await call('publish_my_profile', { confirm: true });
  assert.equal(published.structuredContent.published, true);
  assert.equal(published.structuredContent.publishedAt, '2026-12-08T00:00:00.000Z');
  assert.equal(published.structuredContent.boostedUntil, '2027-01-07T00:00:00.000Z');
  assert.equal(calls.publish, 1);

  alreadyPublished = true;
  const again = await call('publish_my_profile', { confirm: true });
  assert.equal(again.structuredContent.published, true);
  assert.equal(again.structuredContent.requiresConfirmation, false);
  assert.equal(calls.publish, 1, 'already-published must not POST again');
});