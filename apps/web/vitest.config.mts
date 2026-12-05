import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Unit tests for the web app's pure logic.
 *
 * Deliberately node-only: everything under test here runs on the server (SEO
 * metadata, URL construction, SERP truncation). Component rendering is covered
 * by the Playwright smoke suite in `tests/smoke/`, so there is no jsdom setup to
 * maintain.
 *
 * `include` is narrowed to `src/` so Vitest never picks up the Playwright specs
 * in `tests/`, which use a different runner.
 */
export default defineConfig({
    resolve: {
        alias: {
            '@': fileURLToPath(new URL('./src', import.meta.url)),
        },
    },
    test: {
        environment: 'node',
        include: ['src/**/*.test.ts'],
        passWithNoTests: false,
    },
});
