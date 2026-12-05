/**
 * Default test environment, applied once per test file before its module graph
 * loads.
 *
 * Every suite used to repeat the same three assignments — a JWT pair and
 * `REDIS_ENABLED=false` — and they drifted: some secrets were 20 characters,
 * others 40. One home removes that drift and keeps the difference signal in a
 * test file limited to the variable that test actually varies.
 *
 * Values are only filled when unset, so a test that deliberately configures a
 * variable still wins. Suites that assert *missing* configuration delete the
 * variable themselves.
 */

const DEFAULTS: Record<string, string> = {
    // Long enough to satisfy the production guard, so a suite that flips
    // NODE_ENV=production does not fail on length.
    JWT_ACCESS_SECRET: 'test-access-secret-min-32-chars-long-enough',
    JWT_REFRESH_SECRET: 'test-refresh-secret-min-32-chars-long-enough',
    JWT_ADMIN_SECRET: 'test-admin-secret-min-32-chars-long-enough',
    // Tests run against in-memory rate limiting, never a real Redis server.
    REDIS_ENABLED: 'false',
};

for (const [name, value] of Object.entries(DEFAULTS)) {
    if (!process.env[name]) process.env[name] = value;
}
