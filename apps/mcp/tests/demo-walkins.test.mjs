import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

const { loadDemoWalkinsIfEnabled } = await loadModule('worker/dispatch.ts', 'src');

test('FF_DEMO_WALKINS=true loads the demo walk-in fixture', async () => {
  const rows = await loadDemoWalkinsIfEnabled({ FF_DEMO_WALKINS: 'true' });
  assert.deepEqual(rows.map((row) => row.id), ['demo-walkin-1', 'demo-walkin-2']);
  assert.deepEqual(rows.map((row) => row.company), ['DemoCorp', 'ExampleWorks']);
});

test('FF_DEMO_WALKINS=false (the deployed value) loads nothing', async () => {
  assert.equal(await loadDemoWalkinsIfEnabled({ FF_DEMO_WALKINS: 'false' }), undefined);
});

test('an unset or non-"true" FF_DEMO_WALKINS loads nothing', async () => {
  assert.equal(await loadDemoWalkinsIfEnabled({}), undefined);
  assert.equal(await loadDemoWalkinsIfEnabled({ FF_DEMO_WALKINS: '1' }), undefined);
  assert.equal(await loadDemoWalkinsIfEnabled({ FF_DEMO_WALKINS: 'TRUE' }), undefined);
});
