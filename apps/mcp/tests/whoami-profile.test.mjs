import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

/**
 * Characterization of the whoami tool's inline profile shaping, lifted
 * verbatim from the handler in src/tools/whoami.ts.
 *
 * Seam: toWhoamiProfile(fields) — pure shaping of the parsed identity
 * fields into the OpenAI profile contract { id, name?, email?, nickname? }.
 * The handler keeps the whoami() fetch and the structured/text return.
 * Derivations as implemented:
 *   displayName = [firstName, lastName].filter(Boolean).join(' ') || fullName
 *     (filter(Boolean) drops null/'' but keeps whitespace-only, untrimmed)
 *   handle      = username ? '@' + username : displayName ?? id
 *     (?? means an empty-string displayName stays the handle)
 *   name/email  present only when displayName/email are truthy
 *   nickname    handle + ' — ' + mcpRole, always
 */

const { toWhoamiProfile } = await loadModule('tools/whoami.ts', 'src');

const baseFields = () => ({
  id: 'user-1',
  username: 'asha',
  fullName: 'Asha Rao',
  firstName: 'Asha',
  lastName: 'Rao',
  email: 'asha@example.com',
  mcpRole: 'user',
});

test('toWhoamiProfile: full fields compose first + last name, @handle, email and key order', () => {
  const profile = toWhoamiProfile(baseFields());
  assert.deepEqual(profile, {
    id: 'user-1',
    name: 'Asha Rao',
    email: 'asha@example.com',
    nickname: '@asha — user',
  });
  assert.deepEqual(Object.keys(profile), ['id', 'name', 'email', 'nickname']);
});

test('toWhoamiProfile: first-only and last-only names compose without the missing half', () => {
  assert.equal(
    toWhoamiProfile({ ...baseFields(), firstName: 'Asha', lastName: null, fullName: null }).name,
    'Asha',
  );
  assert.equal(
    toWhoamiProfile({ ...baseFields(), firstName: null, lastName: 'Rao', fullName: null }).name,
    'Rao',
  );
});

test('toWhoamiProfile: no first/last name falls back to fullName as implemented', () => {
  assert.equal(
    toWhoamiProfile({ ...baseFields(), firstName: null, lastName: null }).name,
    'Asha Rao',
  );
  assert.equal(
    toWhoamiProfile({ ...baseFields(), firstName: '', lastName: '' }).name,
    'Asha Rao',
  );
});

test('toWhoamiProfile: whitespace is kept untrimmed (filter(Boolean) drops only falsy)', () => {
  // Whitespace-only first name is truthy, so it wins over fullName and is
  // included as name verbatim.
  const spaced = toWhoamiProfile({ ...baseFields(), firstName: ' ', lastName: null, username: null });
  assert.equal(spaced.name, ' ');
  // Handle is the whitespace displayName (?? does not fall through on it).
  assert.equal(spaced.nickname, '  — user');

  const padded = toWhoamiProfile({ ...baseFields(), firstName: ' Asha ', lastName: ' Rao ' });
  assert.equal(padded.name, ' Asha   Rao ');
});

test('toWhoamiProfile: empty everything omits name and email; handle falls back to id', () => {
  const profile = toWhoamiProfile({
    id: 'user-9',
    username: null,
    fullName: null,
    firstName: null,
    lastName: null,
    email: null,
    mcpRole: 'moderator',
  });
  assert.deepEqual(profile, { id: 'user-9', nickname: 'user-9 — moderator' });
  assert.equal('name' in profile, false);
  assert.equal('email' in profile, false);
  assert.deepEqual(Object.keys(profile), ['id', 'nickname']);
});

test('toWhoamiProfile: empty-string username/displayName edges follow ?? as implemented', () => {
  // username '' is falsy -> handle is the displayName.
  const named = toWhoamiProfile({ ...baseFields(), username: '' });
  assert.equal(named.nickname, 'Asha Rao — user');

  // displayName '' (no names, fullName '') is not nullish, so ?? keeps it:
  // the handle is '' and the nickname is just the separator plus role.
  const empty = toWhoamiProfile({
    ...baseFields(),
    username: '',
    firstName: null,
    lastName: null,
    fullName: '',
    email: null,
  });
  assert.equal(empty.nickname, ' — user');
  assert.equal('name' in empty, false);
});

test('toWhoamiProfile: an already-@ username gets a second @, as implemented (no stripping)', () => {
  const profile = toWhoamiProfile({ ...baseFields(), username: '@asha' });
  assert.equal(profile.nickname, '@@asha — user');
});

test('toWhoamiProfile: email is included only when truthy, verbatim', () => {
  assert.equal('email' in toWhoamiProfile({ ...baseFields(), email: '' }), false);
  assert.equal('email' in toWhoamiProfile({ ...baseFields(), email: null }), false);
  assert.equal(toWhoamiProfile({ ...baseFields(), email: ' ' }).email, ' ');
});

test('toWhoamiProfile: nickname always carries the role; id passes through verbatim', () => {
  assert.equal(toWhoamiProfile({ ...baseFields(), mcpRole: 'moderator' }).nickname, '@asha — moderator');
  // Shaping passes id through untouched; the tool outputSchema (min 1,
  // non-whitespace) is what rejects an empty id downstream, not this function.
  assert.equal(toWhoamiProfile({ ...baseFields(), id: '' }).id, '');
});
