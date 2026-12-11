import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

/**
 * Tool annotation contracts from the OpenAI plugin docs: every tool declares
 * readOnlyHint/destructiveHint/openWorldHint accurately, and read-only tools
 * are idempotent (same arguments, no extra effect).
 */

function captureServer() {
    const registered = new Map();
    return {
        registered,
        server: {
            registerTool(name, config, handler) {
                registered.set(name, { config, handler });
            },
        },
    };
}

const noopHandler = async () => ({ content: [] });

test('read-only tools gain idempotentHint through the metadata wrapper', async () => {
    const { withOAuthToolMetadata } = await loadModule('oauthMetadata.ts', 'src');
    const { registered, server } = captureServer();
    withOAuthToolMetadata(server, {
        resourceMetadataUrl: 'https://mcp.example.test/.well-known/oauth-protected-resource/mcp',
        anonymousAllowed: false,
    });

    server.registerTool('read_thing', { annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false } }, noopHandler);
    server.registerTool('read_explicit', { annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: false } }, noopHandler);
    server.registerTool('write_thing', { annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false } }, noopHandler);

    assert.equal(registered.get('read_thing').config.annotations.idempotentHint, true);
    // An explicit hint in the tool file is never overridden.
    assert.equal(registered.get('read_explicit').config.annotations.idempotentHint, false);
    assert.equal(registered.get('write_thing').config.annotations.idempotentHint, undefined);
});

test('approve_submission is destructive but not open-world', async () => {
    const { registerApproveSubmission } = await loadModule('tools/approve-submission.ts', 'src');
    const { registered, server } = captureServer();
    registerApproveSubmission(server);

    const { annotations } = registered.get('approve_submission').config;
    assert.equal(annotations.readOnlyHint, false);
    assert.equal(annotations.destructiveHint, true);
    // Publishing a FresherFlow submission touches only FresherFlow's bounded
    // service; openWorldHint is for the public internet / open-ended entities.
    assert.equal(annotations.openWorldHint, false);
});