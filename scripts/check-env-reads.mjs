#!/usr/bin/env node
/**
 * Env access guard.
 *
 * `process.env` is read directly only in the modules that own the environment.
 * Everything else reads the validated `env` proxy from `@fresherflow/utils`,
 * which trims values, treats empty as unset, coerces typed flags and refuses to
 * run production on a placeholder JWT secret.
 *
 * Two kinds of read stay raw on purpose, because moving them would break the
 * build rather than validate it:
 *
 * - `NEXT_PUBLIC_*` and `EXPO_PUBLIC_*` are inlined by Next and Expo at build
 *   time. A server-only proxy would read `undefined` in the browser bundle.
 * - Tooling that runs outside the application process (Next config, Playwright,
 *   Prisma CLI) cannot import the runtime proxy.
 *
 * This check exists so the migrated surface cannot silently regress: a new raw
 * read fails CI with the file and line that introduced it.
 *
 *   pnpm check:env:reads          # verify
 *   pnpm check:env:reads --list   # print every allowed raw read and why
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

/** Files whose whole job is to read the environment. */
const OWNER_FILES = new Set([
    // The proxy and its zod schema.
    'packages/utils/src/config.ts',
    // Server-side public origin resolver shared by API, feed, worker.
    'packages/feed/src/runtimeConfig.ts',
    // Web build-time constants (bundled into client components) and the
    // server-only env module for route handlers and server libs.
    'apps/web/src/lib/utils/runtimeConfig.ts',
    'apps/web/src/lib/server/env.ts',
]);

/**
 * Edge middleware. It runs before the Node runtime and cannot import the proxy
 * (which pulls in node:crypto for the JWT helpers), so host routing reads its
 * four host names here. This file is the single home for that fact.
 */
const EDGE_FILES = new Set(['apps/web/src/lib/config/hostResolution.ts', 'apps/web/src/proxy.ts']);

/** Tooling that runs before or outside the app process. */
const TOOLING_FILES = new Set([
    'apps/web/next.config.ts',
    'apps/web/playwright.config.ts',
    'apps/web/playwright.ci.config.ts',
    'apps/web/sentry.server.config.ts',
    'apps/web/sentry.edge.config.ts',
    'apps/web/src/instrumentation-client.ts',
    'packages/database/prisma.config.ts',
]);

/** Build-inlined names: raw reads are the only thing that works. */
const INLINED = /^(NEXT_PUBLIC_|EXPO_PUBLIC_)/;

/**
 * Server-only modules that a Client Component already imports (pre-existing
 * architecture debt, see docs/gaps.md). They keep a raw secret read because the
 * value must never be inlined into the browser bundle, and the read only runs
 * on the server. Remove an entry once the client stops importing the module.
 */
const SERVER_ONLY_MODULES = new Set(['apps/web/src/lib/api/cdnSigning.ts']);

const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', '.next', '.turbo', '.expo', 'coverage', '.repos']);

function walk(dir, out = []) {
    if (!fs.existsSync(dir)) return out;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (SKIP_DIRS.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            walk(full, out);
            continue;
        }
        if (!/\.(ts|tsx)$/.test(entry.name)) continue;
        out.push(full);
    }
    return out;
}

function isTestFile(file) {
    const rel = file.split(path.sep).join('/');
    return rel.includes('__tests__/') || /\.(test|spec)\.tsx?$/.test(rel);
}

const allowed = [];
const violations = [];

for (const group of ['apps', 'packages', 'scripts']) {
    for (const file of walk(path.join(ROOT, group))) {
        if (isTestFile(file)) continue;
        const rel = path.relative(ROOT, file).split(path.sep).join('/');

        const lines = fs.readFileSync(file, 'utf8').split('\n');
        lines.forEach((line, index) => {
            // Documentation that quotes a variable name is not a read.
            const trimmed = line.trim();
            if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return;

            const matches = line.matchAll(/process\.env\.([A-Z][A-Z0-9_]*)(\s*=)?/g);
            for (const match of matches) {
                const name = match[1];
                const at = `${rel}:${index + 1}`;
                // A write configures the process; there is nothing to validate.
                if (match[2] && !line.includes(`${name} ==`)) {
                    allowed.push({ at, reason: 'process configuration write' });
                } else if (INLINED.test(name)) {
                    allowed.push({ at, reason: 'build-inlined public value' });
                } else if (name === 'NODE_ENV' || name === 'NEXT_PHASE' || name === 'NEXT_RUNTIME') {
                    // Set by Next itself and statically replaced in every bundle;
                    // the proxy would see them too late during a build.
                    allowed.push({ at, reason: 'provided by the framework' });
                } else if (OWNER_FILES.has(rel)) {
                    allowed.push({ at, reason: 'environment owner module' });
                } else if (SERVER_ONLY_MODULES.has(rel)) {
                    allowed.push({ at, reason: 'server-only secret, never inlined' });
                } else if (EDGE_FILES.has(rel)) {
                    allowed.push({ at, reason: 'edge middleware (no Node runtime)' });
                } else if (TOOLING_FILES.has(rel)) {
                    allowed.push({ at, reason: 'tooling outside the app process' });
                } else {
                    violations.push({ at, name });
                }
            }
        });
    }
}

if (process.argv.includes('--list')) {
    for (const entry of allowed) console.log(`${entry.at}  (${entry.reason})`);
    console.log(`\n${allowed.length} allowed raw reads, ${violations.length} violations`);
}

/**
 * A module the browser bundle can reach must not import the server proxy: it
 * pulls zod and node builtins into the client graph, and its reads would be
 * `undefined` there anyway. Client-reachable code uses the build-inlined
 * `process.env.NEXT_PUBLIC_*` names directly.
 */
function checkClientBoundary() {
    const src = path.join(ROOT, 'apps/web/src');
    const files = walk(src).filter((file) => !isTestFile(file));
    const client = new Set();
    const envUsers = new Set();
    const importers = new Map();

    const resolveSpecifier = (from, spec) => {
        const base = spec.startsWith('@/')
            ? path.join(src, spec.slice(2))
            : path.resolve(path.dirname(from), spec);
        for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
            if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
        }
        return null;
    };

    for (const file of files) {
        const source = fs.readFileSync(file, 'utf8');
        if (/^\s*['"]use client['"]/m.test(source)) client.add(file);
        if (/import\s*\{[^}]*\benv\b[^}]*\}\s*from\s*['"]@fresherflow\/utils['"]/.test(source)) envUsers.add(file);
        // A type-only import is erased at compile time and cannot pull code
        // (or the server proxy) into the client bundle.
        for (const match of source.matchAll(/(?<!import\s+type[^;]*)\bfrom\s+['"](@\/[^'"]+|\.\.?\/[^'"]+)['"]/g)) {
            const target = resolveSpecifier(file, match[1]);
            if (!target) continue;
            if (!importers.has(target)) importers.set(target, []);
            importers.get(target).push(file);
        }
    }

        /** Known pre-existing client -> server imports; new ones are failures. */
    const KNOWN = new Set([
        'apps/web/src/lib/api/cdnSigning.ts',
        'apps/web/src/lib/api/feedCache.ts',
    ]);

    const leaks = [];
    for (const user of envUsers) {
        if (KNOWN.has(path.relative(ROOT, user).split(path.sep).join('/'))) continue;
        const queue = [...(importers.get(user) ?? [])];
        const seen = new Set(queue);
        while (queue.length > 0) {
            const importer = queue.shift();
            if (client.has(importer)) {
                leaks.push(`${path.relative(ROOT, user)} <- client ${path.relative(ROOT, importer)}`);
                break;
            }
            for (const next of importers.get(importer) ?? []) {
                if (seen.has(next)) continue;
                seen.add(next);
                queue.push(next);
            }
        }
    }

    if (leaks.length > 0) {
        console.error('env reads: server env proxy reachable from a Client Component:\n');
        for (const leak of leaks) console.error(`  ${leak}`);
        console.error('\nRead the build-inlined NEXT_PUBLIC_* value directly in that module instead.');
        process.exit(1);
    }
}

checkClientBoundary();

if (violations.length > 0) {
    console.error('env reads: raw process.env access outside the owning modules:\n');
    for (const violation of violations) console.error(`  ${violation.at}  ${violation.name}`);
    console.error(
        '\nRead the value through `env` from @fresherflow/utils instead, or add the' +
            '\nfile to scripts/check-env-reads.mjs when it is a genuine owner.'
    );
    process.exit(1);
}

if (!process.argv.includes('--list')) {
    console.log(`env reads: ok (${allowed.length} allowed raw reads)`);
}
