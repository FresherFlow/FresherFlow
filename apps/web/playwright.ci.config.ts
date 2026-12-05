import { defineConfig, devices } from '@playwright/test';

/**
 * CI smoke run: only the specs that need no backend.
 *
 * `tests/smoke/` mixes two kinds of test. `smoke.spec.ts` checks routing and
 * rendering (login page, auth redirects) and passes against a dev server with
 * no API. `public-feed.spec.ts` calls `/api/public/feed`, which proxies the API
 * — without that service it fails, so running the whole directory in CI would
 * be a permanent red check that people learn to ignore.
 *
 * Keep this list in sync when a spec stops needing the API.
 */
const port = Number(process.env.SMOKE_PORT || 3100);
const baseURL = process.env.SMOKE_BASE_URL || `http://127.0.0.1:${port}`;

export default defineConfig({
    testDir: './tests/smoke',
    testMatch: ['smoke.spec.ts'],
    timeout: 30_000,
    fullyParallel: true,
    retries: 1,
    reporter: 'list',
    use: {
        baseURL,
        trace: 'on-first-retry',
    },
    webServer: {
        // pnpm, not npm: the repo pins pnpm and has no package-lock.json.
        command: `pnpm exec next dev --hostname 127.0.0.1 --port ${port}`,
        url: baseURL,
        timeout: 240_000,
        reuseExistingServer: true,
    },
    projects: [
        {
            name: 'chromium',
            use: { ...devices['Desktop Chrome'] },
        },
    ],
});
