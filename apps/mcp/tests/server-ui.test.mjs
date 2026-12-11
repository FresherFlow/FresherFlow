import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

const { createFresherFlowMcpServer, InMemoryTransport, Client } =
  await loadModule('tests/helpers/server-entry.ts', '.');

/**
 * Local MCP UI test (no wrangler/deploy needed): builds the real server
 * in-process and drives it with an SDK client over in-memory transport —
 * the same registration, tools/list, resources/read and tools/call paths a
 * ChatGPT Apps client uses. The server is created with supportsApps=false on
 * purpose: display tools must be registered regardless of per-request
 * capability advertisement, or the UI vanishes mid-conversation.
 */
test('widget tools + resource are served even without Apps re-advertisement', async () => {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createFresherFlowMcpServer(
    null,
    'https://fresherflow.in',
    'https://cdn.fresherflow.in',
    undefined,
    false,
  );
  await server.connect(serverTransport);
  const client = new Client({ name: 'local-ui-test', version: '1.0.0' }, { capabilities: {} });
  await client.connect(clientTransport);
  try {
    const listed = await client.listTools();
    const names = listed.tools.map((t) => t.name);
    for (const expected of ['get_jobs', 'show_job_cards', 'show_job_detail', 'show_company', 'show_profile_form']) {
      assert.ok(names.includes(expected), `missing tool ${expected}; got ${names.join(', ')}`);
    }
    assert.ok(!names.includes('show_submission_result'), 'submission result stays identity-gated on the public surface');

    const cardsTool = listed.tools.find((t) => t.name === 'show_job_cards');
    assert.equal(cardsTool._meta?.ui?.resourceUri, 'ui://fresherflow/job-cards-v2.html');

    const resource = await client.readResource({ uri: 'ui://fresherflow/job-cards-v2.html' });
    assert.equal(resource.contents[0].mimeType, 'text/html;profile=mcp-app');
    const html = resource.contents[0].text;
    assert.match(html, /job-card/);
    assert.match(html, /Submit profile/);

    const form = await client.callTool({
      name: 'show_profile_form',
      arguments: { firstName: 'Asha', lastName: 'Rao', usernameMissing: true, usernameSuggestions: ['asha_dev'] },
    });
    assert.equal(form._meta?.fresherflowWidget?.view, 'profile-form');

    const job = {
      id: 'probe-1', slug: 'probe', title: 'Software Developer', company: 'Acme',
      locations: ['Bengaluru'], employmentTypes: ['FULL_TIME'], workMode: 'HYBRID',
      category: 'EMPLOYMENT', recruitmentMethod: 'REGULAR', salaryRange: null, salaryPeriod: null,
      experienceMin: 0, experienceMax: null, postedAt: '2026-12-01T00:00:00.000Z', expiresAt: null,
      applyLink: 'https://example.com/apply', companyLogoUrl: null, requiredSkills: ['React'],
      allowedDegrees: [], allowedPassoutYears: [], url: 'https://fresherflow.in/jobs/probe',
    };
    const cards = await client.callTool({ name: 'show_job_cards', arguments: { jobs: [job], total: 1 } });
    assert.equal(cards._meta?.fresherflowWidget?.view, 'cards');
  } finally {
    await client.close().catch(() => {});
    await server.close().catch(() => {});
  }
});