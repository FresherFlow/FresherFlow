import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

/**
 * Characterization of the per-identity server surface built by
 * createFresherFlowMcpServer (src/server.ts).
 *
 * Seam: the same in-process harness as server-ui.test.mjs — the real server
 * over InMemoryTransport, driven by an SDK Client answering tools/list,
 * prompts/list and returning the session instructions. Identities are stub
 * ConnectionIdentity objects in exactly the shape worker/dispatch.ts hands
 * the factory (resolveConnectionIdentity -> toIdentity in src/identity.ts);
 * no network, token or API call is involved because construction only
 * registers tools/prompts.
 *
 * Every expected tool/prompt set below is a literal derived by reading
 * src/server/tool-surface.ts (TOOL_GROUPS), src/server/tools-registration.ts,
 * src/server/prompts.ts and src/server/instructions.ts as implemented.
 * Two tests are marked // Fix: they pin the corrected behaviour where the
 * instructions previously promised a tool that is not registered; they fail
 * against the pre-fix instructions.ts.
 */

const { createFresherFlowMcpServer, InMemoryTransport, Client } =
  await loadModule('tests/helpers/server-entry.ts', '.');

// --- Literal expected sets (sorted; registration order is not asserted) -----

const sorted = (names) => [...names].sort();

// TOOL_GROUPS.cdn + walkins.
const PUBLIC_TOOLS = sorted([
  'get_jobs',
  'get_job',
  'get_company_jobs',
  'find_walkins',
]);

// TOOL_GROUPS.account, as registered by registerAccountTools.
const ACCOUNT_TOOLS = [
  'whoami',
  'get_my_profile',
  'update_my_profile',
  'check_username',
  'claim_username',
  'publish_my_profile',
  'update_my_demographics',
  'search_colleges',
  'get_public_profile',
  'list_my_projects',
  'add_project',
  'update_project',
  'delete_project',
  'save_job',
  'list_saved_jobs',
  'list_my_applications',
  'submit_opportunity',
  'list_my_submissions',
  'withdraw_submission',
];

const USER_TOOLS = sorted([...PUBLIC_TOOLS, ...ACCOUNT_TOOLS]);

const ANON_PROMPTS = sorted(['find_jobs']);
const USER_PROMPTS = sorted(['find_jobs', 'find_jobs_for_me', 'find_walkins_for_me', 'submit_job']);
// prompts.ts adds review_submissions only when reviewSubmissions is true.
const REVIEW_PROMPTS = sorted([...USER_PROMPTS, 'review_submissions']);

// --- Identity stubs in the ConnectionIdentity shape dispatch passes ---------

// NO_PRIVILEGES-equivalent capability floor, written literally so these
// expectations do not depend on the implementation under test.
const BASE_CAPABILITIES = {
  browseJobs: true,
  submitOpportunity: true,
  submitPublishes: false,
  viewOwnSubmissions: true,
  withdrawOwnSubmission: true,
  reviewSubmissions: false,
  approveSubmissions: false,
  createFullListing: false,
  editFullListing: false,
};

function identity(role, capabilityOverrides = {}, username = 'asha') {
  return {
    userId: 'user-1',
    displayName: 'Asha Rao',
    username,
    role,
    capabilities: { ...BASE_CAPABILITIES, ...capabilityOverrides },
  };
}

const signedInUser = () => identity('user');
// The capability set the API computes for a full moderator
// (apps/api contributions.ts + application/mcp/identity.ts): publish,
// review and listing-write (edit) grants, no separate create grant.
const fullModerator = () =>
  identity('moderator', {
    submitPublishes: true,
    reviewSubmissions: true,
    approveSubmissions: true,
    editFullListing: true,
  });

// --- Surface capture through the established in-memory seam ------------------

async function surfaceFor(id) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createFresherFlowMcpServer(
    id,
    'https://fresherflow.in',
    'https://cdn.fresherflow.in',
    // Same protected-resource document dispatch.ts passes per request.
    'https://mcp.fresherflow.in/.well-known/oauth-protected-resource/mcp',
  );
  await server.connect(serverTransport);
  const client = new Client({ name: 'surface-test', version: '1.0.0' }, { capabilities: {} });
  await client.connect(clientTransport);
  try {
    const tools = (await client.listTools()).tools.map((t) => t.name);
    // A duplicate registration would surface here as a repeated name;
    // TOOL_GROUPS' module-load guard is what prevents it in the first place.
    assert.equal(new Set(tools).size, tools.length, 'duplicate tool names: ' + tools.join(', '));
    const prompts = (await client.listPrompts()).prompts.map((p) => p.name);
    return {
      tools: sorted(tools),
      prompts: sorted(prompts),
      instructions: client.getInstructions() ?? '',
    };
  } finally {
    await client.close().catch(() => {});
    await server.close().catch(() => {});
  }
}

// --- Construction / duplicate guard ------------------------------------------

test('construction does not throw for anonymous, user or moderator identities', () => {
  for (const [label, id] of [
    ['anonymous', null],
    ['signed-in user', signedInUser()],
    ['moderator with no grants', identity('moderator')],
    ['full moderator', fullModerator()],
  ]) {
    assert.doesNotThrow(
      () =>
        createFresherFlowMcpServer(
          id,
          'https://fresherflow.in',
          'https://cdn.fresherflow.in',
          'https://mcp.fresherflow.in/.well-known/oauth-protected-resource/mcp',
        ),
      label + ' surface must construct (assertToolSurfaceHasNoDuplicates runs at module load)',
    );
  }
});

test('TOOL_GROUPS declaration is the literal surface the registrations are checked against', async () => {
  const { TOOL_GROUPS, assertToolSurfaceHasNoDuplicates } =
    await loadModule('server/tool-surface.ts', 'src');
  assert.deepEqual(TOOL_GROUPS, {
    cdn: ['get_jobs', 'get_job', 'get_company_jobs'],
    walkins: ['find_walkins'],
    account: [
      'whoami',
      'get_my_profile',
      'update_my_profile',
      'check_username',
      'claim_username',
      'publish_my_profile',
      'update_my_demographics',
      'search_colleges',
      'get_public_profile',
      'list_my_projects',
      'add_project',
      'update_project',
      'delete_project',
      'save_job',
      'list_saved_jobs',
      'list_my_applications',
      'submit_opportunity',
      'list_my_submissions',
      'withdraw_submission',
    ],
    moderation: ['review_queue', 'approve_submission', 'reject_submission'],
    listing: ['get_listing', 'update_listing'],
  });
  assert.doesNotThrow(() => assertToolSurfaceHasNoDuplicates());
});

// --- Anonymous / public surface ------------------------------------------------

test('anonymous: exact public tool set (CDN + find_walkins)', async () => {
  const { tools } = await surfaceFor(null);
  assert.deepEqual(tools, PUBLIC_TOOLS);
  assert.ok(!tools.includes('submit_opportunity'));
  assert.ok(!tools.includes('create_listing'), 'create_listing is never registered on MCP');
});

test('anonymous: only the find_jobs prompt, and public read-only instructions', async () => {
  const { prompts, instructions } = await surfaceFor(null);
  assert.deepEqual(prompts, ANON_PROMPTS);
  assert.match(instructions, /public, read-only job discovery without sign-in/);
  assert.match(instructions, /Connect a FresherFlow account to submit opportunities/);
  assert.doesNotMatch(instructions, /normal FresherFlow account/);
  assert.doesNotMatch(instructions, /staff account/);
  assert.doesNotMatch(instructions, /show_job_cards/, 'no widget tools are offered');
});

// --- Signed-in user --------------------------------------------------------------

test('signed-in user: public tools + all account tools, no moderation/listing tools', async () => {
  const { tools } = await surfaceFor(signedInUser());
  assert.deepEqual(tools, USER_TOOLS);
  for (const absent of ['review_queue', 'approve_submission', 'reject_submission', 'get_listing', 'update_listing', 'create_listing']) {
    assert.ok(!tools.includes(absent), absent + ' must not be offered to a normal account');
  }
});

test('signed-in user: account prompts (no review_submissions) and draft-only instructions', async () => {
  const { prompts, instructions } = await surfaceFor(signedInUser());
  assert.deepEqual(prompts, USER_PROMPTS);
  assert.match(instructions, /a normal FresherFlow account, not a moderator/);
  assert.match(instructions, /submit_opportunity saves the job as a DRAFT\. It is NOT live/);
  assert.match(instructions, /cannot create, edit or delete listings, and you cannot review submissions/);
  assert.doesNotMatch(instructions, /staff account/);
  assert.doesNotMatch(instructions, /publishes immediately/);
  assert.doesNotMatch(instructions, /Editing a listing \(moderator\):/);
});

// --- Moderator surfaces ------------------------------------------------------------

test('full moderator: user tools + moderation trio + listing read/edit, review prompt, publish instructions', async () => {
  const { tools, prompts, instructions } = await surfaceFor(fullModerator());
  assert.deepEqual(
    tools,
    sorted([...USER_TOOLS, 'review_queue', 'approve_submission', 'reject_submission', 'get_listing', 'update_listing']),
  );
  assert.ok(!tools.includes('create_listing'), 'even a moderator gets no second creation tool');
  assert.deepEqual(prompts, REVIEW_PROMPTS);
  assert.match(instructions, /a FresherFlow staff account/);
  assert.match(instructions, /submit_opportunity publishes immediately/);
  // Fix: full moderator (review + approve) is unchanged — all three named.
  assert.match(instructions, /review_queue, approve_submission and reject_submission are available/);
  assert.match(instructions, /update_listing is available for fixing an existing listing/);
  assert.match(instructions, /Editing a listing \(moderator\):/);
  assert.doesNotMatch(instructions, /a normal FresherFlow account/);
});

test('moderator role with no grants: capability-filtered to the user surface, instructions say so', async () => {
  // Registration keys off identity.capabilities, not the role label
  // (server.ts: "Register from the capability the API enforced").
  const { tools, prompts, instructions } = await surfaceFor(identity('moderator'));
  assert.deepEqual(tools, USER_TOOLS);
  assert.deepEqual(prompts, USER_PROMPTS);
  assert.match(instructions, /a FresherFlow staff account/);
  assert.match(instructions, /none of the moderation grants, so no moderation or listing tools are available/);
  assert.doesNotMatch(instructions, /publishes immediately/);
  assert.doesNotMatch(instructions, /Editing a listing \(moderator\):/);
});

test('review-only moderator: review_queue + reject_submission only (no approve), review prompt present', async () => {
  const { tools, prompts, instructions } = await surfaceFor(
    identity('moderator', { reviewSubmissions: true }),
  );
  assert.deepEqual(tools, sorted([...USER_TOOLS, 'review_queue', 'reject_submission']));
  assert.ok(!tools.includes('approve_submission'));
  assert.deepEqual(prompts, REVIEW_PROMPTS);
  assert.match(instructions, /review_queue and reject_submission are available; approve_submission is not/);
  // Fix: review-only must not claim approve_submission is available (the
  // preserved line names it only in the "; approve_submission is not" negation).
  assert.doesNotMatch(instructions, /approve_submission are available/);
  assert.doesNotMatch(instructions, /review_queue, approve_submission and reject_submission are available/);
  // No publish grant: submissions are still drafts for this staff account.
  assert.match(instructions, /submit_opportunity saves the job as a DRAFT/);
});

test('Fix: approve-only moderator instructions name only approve_submission, not review_queue/reject_submission', async () => {
  // Fix: Reachable from the API: opportunity.publish without opportunity.review
  // gives approveSubmissions=true, reviewSubmissions=false
  // (apps/api contributions.ts). Registration (tools-registration.ts
  // registerModerationTools) gates review_queue/reject_submission on
  // reviewSubmissions alone and approve_submission on approveSubmissions
  // alone, so instructions must enumerate exactly that: approve only.
  const { tools, prompts, instructions } = await surfaceFor(
    identity('moderator', { submitPublishes: true, approveSubmissions: true }),
  );
  assert.deepEqual(tools, sorted([...USER_TOOLS, 'approve_submission']));
  assert.ok(!tools.includes('review_queue'));
  assert.ok(!tools.includes('reject_submission'));
  assert.deepEqual(prompts, USER_PROMPTS);
  assert.match(instructions, /approve_submission is available/);
  assert.doesNotMatch(instructions, /review_queue/, 'approve-only instructions must not claim review_queue');
  assert.doesNotMatch(instructions, /reject_submission/, 'approve-only instructions must not claim reject_submission');
  assert.doesNotMatch(instructions, /review_queue, approve_submission and reject_submission are available/);
});

test('createFullListing-only identity: listing read/edit tools registered (OR gate), listing instructions present', async () => {
  const { tools, prompts, instructions } = await surfaceFor(
    identity('moderator', { createFullListing: true }),
  );
  assert.deepEqual(tools, sorted([...USER_TOOLS, 'get_listing', 'update_listing']));
  assert.deepEqual(prompts, USER_PROMPTS);
  assert.match(instructions, /update_listing is available for fixing an existing listing/);
  assert.match(instructions, /Editing a listing \(moderator\):/);
});

