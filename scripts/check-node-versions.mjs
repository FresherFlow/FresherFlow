#!/usr/bin/env node
/**
 * One Node major, everywhere.
 *
 * `package.json` `engines.node` is the source of truth. Every place that pins a
 * Node version separately - the Render blueprint and the CI workflow - must
 * agree with it. Render was pinned to 20 while the repo required 22, which is
 * the kind of drift that only shows up as a confusing production-only failure.
 *
 *   node scripts/check-node-versions.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

function majorOf(range) {
    const match = String(range).match(/(\d+)(?:\.(?:\d+|x|\*))*/);
    return match ? Number(match[1]) : null;
}

const engines = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).engines?.node ?? '';
const expected = majorOf(engines);
if (expected === null) {
    console.error('node-versions: package.json engines.node is missing or unparseable; it is the source of truth.');
    process.exit(1);
}

const failures = [];

/** Render blueprint: pair each service with its NODE_VERSION value. */
const renderPath = path.join(ROOT, 'render.yaml');
if (fs.existsSync(renderPath)) {
    const text = fs.readFileSync(renderPath, 'utf8');
    const blocks = text.split(/^\s*-\s+type:\s*/m).slice(1);
    for (const block of blocks) {
        const service = block.match(/name:\s*([\w-]+)/)?.[1] ?? 'unknown';
        const pinned = block.match(/key:\s*NODE_VERSION\s*\n\s*value:\s*["']?(\d+)/)?.[1];
        if (pinned && Number(pinned) !== expected) {
            failures.push(`render.yaml: ${service} NODE_VERSION=${pinned}, package.json requires ${expected}`);
        }
    }
}

/** CI: `node-version` in any workflow. */
const workflowsDir = path.join(ROOT, '.github', 'workflows');
if (fs.existsSync(workflowsDir)) {
    for (const file of fs.readdirSync(workflowsDir)) {
        if (!/\.ya?ml$/.test(file)) continue;
        const text = fs.readFileSync(path.join(workflowsDir, file), 'utf8');
        for (const match of text.matchAll(/node-version:\s*["']?(\d+)/g)) {
            if (Number(match[1]) !== expected) {
                failures.push(`.github/workflows/${file}: node-version=${match[1]}, package.json requires ${expected}`);
            }
        }
    }
}

if (failures.length > 0) {
    console.error(`node-versions: ${failures.length} mismatch(es) against engines.node "${engines}"`);
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exit(1);
}

console.log(`node-versions: ok (${expected}.x in package.json, render.yaml and CI)`);
