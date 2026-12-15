import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';
import { z } from 'zod';

const { jobSchema } = await loadModule('tools/get-job.ts', 'src');

test('get_job jobSchema accepts the additive companyLogoUrl field', () => {
  assert.ok(Object.keys(jobSchema.shape).includes('companyLogoUrl'));
});

test('get_job output schema converts to JSON Schema for tools/list', () => {
  assert.doesNotThrow(() => z.toJSONSchema(jobSchema));
});
