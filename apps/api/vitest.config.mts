import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const feedSource = fileURLToPath(new URL('../../packages/feed/src/index.ts', import.meta.url));

export default defineConfig({
    resolve: {
        alias: {
            // Test the feed implementation from source, not the built package:
            // otherwise Vitest loads it through Node and the AWS/R2 mocks in the
            // feed tests never see it (they reached the real bucket).
            '@fresherflow/feed': feedSource,
        },
    },
    test: {
        globals: true,
        environment: 'node',
        include: ['src/**/*.test.ts'],
        // One place supplies the JWT pair and disables Redis; suites set only
        // the variables they actually vary.
        setupFiles: ['src/__tests__/setup-env.ts'],
        // Baseline only: no thresholds yet, so this reports coverage
        // without failing the suite.
        coverage: {
            provider: 'v8',
            reporter: ['text', 'json-summary'],
            reportsDirectory: 'coverage',
            // Emit the baseline report even when a suite fails.
            reportOnFailure: true,
            include: ['src/**/*.ts'],
            exclude: [
                'src/__tests__/**',
                'src/**/*.test.ts',
                // Type-only files carry no runtime code to cover.
                'src/**/*.d.ts',
                'src/types/**',
                'src/**/types.ts',
            ],
        },
        // Route modules are imported dynamically inside each test, so the first
        // case in a file pays cold module-graph resolution (~6s under parallel
        // load) before its assertions run. The 5s default made that suite flaky.
        testTimeout: 20000,
        hookTimeout: 20000,
        server: {
            deps: {
                inline: ['@fresherflow/feed', '@aws-sdk/client-s3'],
            },
        },
    },
});
