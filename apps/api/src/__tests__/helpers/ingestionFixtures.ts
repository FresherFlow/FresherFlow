import type { RawItem } from '../../application/ingestion/types';

// Shared RawItem fixture for the ingestion and trust suites.
//
// ingestion-normalize.test.ts and trust-pipeline.test.ts both drive
// normalizeRawItem with the same minimal valid item and override only the
// field under test, so the base shape lives here once.

/** A minimal valid RawItem; pass overrides for the field under test. */
export function makeItem(overrides: Partial<RawItem> = {}): RawItem {
    return {
        sourceExternalId: 'job-1',
        title: 'Backend Engineer',
        company: 'Acme Corp',
        sourceLink: 'https://acme.com/careers/backend',
        applyLink: 'https://acme.com/apply/1',
        description: 'Build things.',
        locations: ['Bengaluru'],
        requiredSkills: [],
        allowedDegrees: [],
        allowedCourses: [],
        allowedSpecializations: [],
        allowedPassoutYears: [],
        raw: {},
        ...overrides,
    };
}