import { describe, expect, it } from 'vitest';
import {
    getOpportunityPath,
    getOpportunityPathFromItem,
    normalizeOpportunitySlugOrId,
} from './opportunityPath';

/**
 * These URLs are what Google indexes and what every internal link points at.
 * A wrong namespace sends a job to a 404, and an unsanitized segment lets a
 * stored value escape its route.
 */
describe('normalizeOpportunitySlugOrId', () => {
    it('trims whitespace and keeps a plain slug', () => {
        expect(normalizeOpportunitySlugOrId('  acme-software-engineer  ')).toBe('acme-software-engineer');
    });

    it('returns an empty string for empty input', () => {
        expect(normalizeOpportunitySlugOrId('')).toBe('');
        expect(normalizeOpportunitySlugOrId('   ')).toBe('');
    });

    it('takes the last path segment of an absolute URL', () => {
        expect(normalizeOpportunitySlugOrId('https://fresherflow.in/jobs/acme-sde')).toBe('acme-sde');
    });

    it('takes the last path segment of a protocol-relative or www value', () => {
        expect(normalizeOpportunitySlugOrId('www.example.com/jobs/abc-123')).toBe('abc-123');
    });

    it('does not leave a trailing slash on a path-like value', () => {
        expect(normalizeOpportunitySlugOrId('jobs/acme-sde/')).toBe('acme-sde');
    });
});

describe('getOpportunityPath', () => {
    it('puts government listings under /govt', () => {
        expect(getOpportunityPath('GOVERNMENT', 'upsc-2026')).toBe('/govt/upsc-2026');
    });

    it('puts walk-ins under the drives namespace, not /jobs', () => {
        expect(getOpportunityPath('WALKIN', 'acme-walkin')).toBe('/drives/walk-in/acme-walkin');
    });

    it('defaults jobs and internships to /jobs', () => {
        expect(getOpportunityPath(undefined, 'acme-sde')).toBe('/jobs/acme-sde');
        expect(getOpportunityPath('INTERNSHIP', 'acme-intern')).toBe('/jobs/acme-intern');
    });

    it('percent-encodes a segment that would otherwise break the route', () => {
        expect(getOpportunityPath(undefined, 'a b')).toBe('/jobs/a%20b');
        expect(getOpportunityPath(undefined, 'x?y=1')).toBe('/jobs/x%3Fy%3D1');
    });

    it('never emits a protocol into the path', () => {
        expect(getOpportunityPath(undefined, 'https://evil.example/jobs/x')).toBe('/jobs/x');
    });
});

describe('getOpportunityPathFromItem', () => {
    it('detects government from the sector when no type field exists', () => {
        expect(getOpportunityPathFromItem({ id: '1', sector: 'GOVERNMENT' })).toBe('/govt/1');
    });

    it('detects a walk-in from the recruitment method', () => {
        expect(
            getOpportunityPathFromItem({ id: '2', recruitmentMethod: 'WALK_IN', slug: 'acme-drive' }),
        ).toBe('/drives/walk-in/acme-drive');
    });

    it('falls back to the id when no slug is present', () => {
        expect(getOpportunityPathFromItem({ id: 'job_123' })).toBe('/jobs/job_123');
    });
});
