import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Unit and component tests for the web app.
 *
 * Pure-logic tests (*.test.ts) stay on the default node environment: they run
 * on the server (SEO metadata, URL construction, SERP truncation) and need no
 * DOM. Component tests (*.test.tsx) opt into jsdom per file with a
 * `// @vitest-environment jsdom` docblock, so the node tests never pay for
 * (or get polluted by) a DOM global. Browser-level coverage stays in the
 * Playwright smoke suite in `tests/smoke/`.
 *
 * `include` is narrowed to `src/` so Vitest never picks up the Playwright specs
 * in `tests/`, which use a different runner.
 */
export default defineConfig({
    resolve: {
        // Array form, most-specific first: '@' would otherwise swallow
        // '@fresherflow/ui/...'. The ui entry mirrors the tsconfig path
        // ("@fresherflow/ui/*" -> packages/ui/src/*) that Next resolves but
        // Vite does not, and packages/ui's exports map has no ./utils/cn.
        alias: [
            {
                find: '@fresherflow/ui',
                replacement: fileURLToPath(new URL('../../packages/ui/src', import.meta.url)),
            },
            {
                find: '@',
                replacement: fileURLToPath(new URL('./src', import.meta.url)),
            },
        ],
    },
    test: {
        environment: 'node',
        include: ['src/**/*.test.{ts,tsx}'],
        passWithNoTests: false,
    },
});
