#!/usr/bin/env node
/**
 * Env contract check.
 *
 * The problem this exists for: an app can read an environment variable that no
 * deployment sets, and nothing fails. The worker shipped exactly that way - it
 * registered the notifications queue while RESEND_API_KEY and the VAPID keys
 * were absent from its service, so every email and push job logged "skipping"
 * and the deploy reported success.
 *
 * Each deployable service owns a contract file (`apps/<service>/env.contract.json`)
 * listing every variable it may read, including the ones it inherits from the
 * shared packages it depends on. This script derives the real read set from
 * source (transitively through workspace dependencies) and fails when the two
 * disagree, so adding a new variable means declaring it in the same PR.
 *
 *   node scripts/check-env-contract.mjs           # verify (CI)
 *   node scripts/check-env-contract.mjs --update  # rewrite contracts
 *
 * Deliberately dependency-free: it runs before `pnpm install` completes in CI
 * and needs no YAML/TS parser.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

/** Services whose config surface must be declared. */
const SERVICES = ['apps/api', 'apps/web', 'apps/worker'];

/** Directories that never contain runtime source. */
const SKIP_DIRS = new Set([
    'node_modules',
    'dist',
    'build',
    '.next',
    '.expo',
    '.turbo',
    'coverage',
    '__tests__',
    '__mocks__',
    '__e2e__',
    'public',
]);

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs']);

const ENV_PATTERNS = [
    // process.env.NAME
    /process\.env\.([A-Z][A-Z0-9_]*)/g,
    // process.env['NAME']
    /process\.env\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\]/g,
    // const { NAME, OTHER } = process.env
    /const\s*\{([^}]+)\}\s*=\s*process\.env\b/g,
];

/** `env` from @fresherflow/utils is a validated proxy, not the raw object. */
const PROXY_IMPORT = /import\s*\{[^}]*\benv\b[^}]*\}\s*from\s*['"]@fresherflow\/utils['"]/;
const PROXY_ACCESS = /\benv\.([A-Z][A-Z0-9_]{2,})\b/g;
/**
 * The module that defines the proxy reads its own names as `env.NAME` without
 * importing `env`, so its accesses count too. Without this, moving a read from
 * `process.env` onto the shared accessor made the variable look unread and the
 * contract dropped it, even though the deployment still has to set it.
 */
const PROXY_DEFINITION = /export\s+const\s+env\s*=\s*new\s+Proxy/;

function readJson(file) {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function workspacePackages() {
    const map = new Map();
    for (const group of ['apps', 'packages', 'scripts']) {
        const dir = path.join(ROOT, group);
        if (!fs.existsSync(dir)) continue;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            if (!entry.isDirectory()) continue;
            const pkgFile = path.join(dir, entry.name, 'package.json');
            if (!fs.existsSync(pkgFile)) continue;
            const pkg = readJson(pkgFile);
            if (pkg.name) map.set(pkg.name, path.join(dir, entry.name));
        }
    }
    return map;
}

/** Every workspace package a service pulls in, transitively. */
function workspaceClosure(serviceDir, packages) {
    const pkgFile = path.join(serviceDir, 'package.json');
    if (!fs.existsSync(pkgFile)) return [serviceDir];

    const queue = [serviceDir];
    const seen = new Set();
    const dirs = [];

    while (queue.length > 0) {
        const dir = queue.shift();
        if (seen.has(dir)) continue;
        seen.add(dir);
        dirs.push(dir);

        const pkg = readJson(path.join(dir, 'package.json'));
        for (const name of Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies })) {
            const depDir = packages.get(name);
            if (depDir && !seen.has(depDir)) queue.push(depDir);
        }
    }

    return dirs;
}

function walk(dir, files = []) {
    if (!fs.existsSync(dir)) return files;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (SKIP_DIRS.has(entry.name)) continue;
            walk(full, files);
            continue;
        }
        if (!entry.isFile()) continue;
        if (!SOURCE_EXTENSIONS.has(path.extname(entry.name))) continue;
        // Tests declare their own inputs; they are not deployment config.
        if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(entry.name) || /\.d\.ts$/.test(entry.name)) continue;
        files.push(full);
    }
    return files;
}

function extractNames(source, file) {
    const names = [];

    for (const pattern of ENV_PATTERNS) {
        for (const match of source.matchAll(pattern)) {
            const captured = match[1];
            if (match[0].startsWith('const')) {
                for (const part of captured.split(',')) {
                    const key = part.split(':').pop().trim();
                    if (/^[A-Z][A-Z0-9_]*$/.test(key)) names.push(key);
                }
                continue;
            }
            names.push(captured);
        }
    }

    if (PROXY_IMPORT.test(source) || PROXY_DEFINITION.test(source)) {
        for (const match of source.matchAll(PROXY_ACCESS)) names.push(match[1]);
    }

    return names.map((name) => ({ name, file }));
}

function collect(serviceDir, packages) {
    const found = new Map();
    for (const dir of workspaceClosure(serviceDir, packages)) {
        for (const file of walk(path.join(dir, 'src'))) {
            const source = fs.readFileSync(file, 'utf8');
            for (const { name } of extractNames(source, file)) {
                if (!found.has(name)) found.set(name, path.relative(ROOT, file).split(path.sep).join('/'));
            }
        }
    }
    return found;
}

function contractPath(serviceDir) {
    return path.join(serviceDir, 'env.contract.json');
}

function readContract(serviceDir) {
    const file = contractPath(serviceDir);
    if (!fs.existsSync(file)) return [];
    const parsed = readJson(file);
    return Array.isArray(parsed.vars) ? parsed.vars : [];
}

function writeContract(serviceDir, vars) {
    const file = contractPath(serviceDir);
    const pkgName = readJson(path.join(serviceDir, 'package.json')).name;
    const payload = {
        $comment:
            'Every environment variable this service may read at runtime, including shared packages. ' +
            'Generated by `pnpm check:env --update`; declare a new variable by updating this file in the same PR. ' +
            'The deployment must set the required subset - see docs/deploy.md.',
        service: pkgName,
        vars,
    };
    fs.writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`);
}

const update = process.argv.includes('--update');
const packages = workspacePackages();
let failures = 0;

for (const serviceDir of SERVICES) {
    const abs = path.join(ROOT, serviceDir);
    if (!fs.existsSync(path.join(abs, 'package.json'))) continue;

    const found = collect(abs, packages);
    const declared = readContract(abs);
    const foundNames = [...found.keys()].sort();
    const declaredSet = new Set(declared);

    const added = foundNames.filter((name) => !declaredSet.has(name));
    const removed = declared.filter((name) => !found.has(name));

    if (update) {
        writeContract(abs, foundNames);
        console.log(`env-contract: ${serviceDir} updated (${foundNames.length} variables)`);
        continue;
    }

    if (added.length === 0 && removed.length === 0) {
        console.log(`env-contract: ${serviceDir} ok (${foundNames.length} variables)`);
        continue;
    }

    failures += 1;
    console.error(`\nenv-contract: ${serviceDir} does not match its contract`);
    for (const name of added) {
        console.error(`  + ${name}  (${found.get(name)})`);
    }
    for (const name of removed) {
        console.error(`  - ${name}  (no longer read; remove it from the contract)`);
    }
}

if (failures > 0) {
    console.error(
        '\nA variable read in code must be declared for the service that reads it.\n' +
            'If the addition is intentional, run `pnpm check:env --update` and add the key to\n' +
            'the service environment (render.yaml for Render, Vercel project settings for web).',
    );
    process.exit(1);
}
