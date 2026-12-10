import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { AdminOpportunityRequest } from '../types/admin';

/**
 * Unit tests for the pure payload builders in
 * `application/opportunity/listingPayload.ts`.
 *
 * These functions decide what actually reaches Prisma on every listing write
 * (admin form, MCP, ingestion), so the cases below pin the *real* output for
 * the branchy inputs: legacy `type` aliases, walk-in date assembly, drive
 * discovery columns, government row construction and defaults, compensation
 * and event rows, and the Phase-5 provenance parsers.
 *
 * Where the current behaviour looks wrong (a guard that can never fire, a
 * missing venue check, a hardcoded tag), the test asserts the actual output
 * and is named as documenting current behaviour — the bug is reported to the
 * caller rather than silently fixed here, because these suites are tests-only.
 */

// ─── Module fakes ─────────────────────────────────────────────────────────────
// Same database fake as mcp-listing-write.test.ts: schema enums without a
// generated Prisma client, plus the real Prisma namespace for `DbNull` etc.

const h = vi.hoisted(() => {
    const sendNewJobAlerts = vi.fn();
    const loggerError = vi.fn();
    return { sendNewJobAlerts, loggerError };
});

vi.mock('@fresherflow/database', async () => {
    const enums = await import('./helpers/dbEnums');
    const { Prisma } = await import('@prisma/client');
    return { ...enums, Prisma, prisma: {}, default: {} };
});

vi.mock('../infrastructure/services/alerts/notification.service', () => ({
    sendNewJobAlerts: h.sendNewJobAlerts,
}));

// `listingPayload` imports both `normalizeEducationBuckets` and `logger` from
// `@fresherflow/utils`. Keep the real normaliser, fake only the logger so the
// alert-dispatch failure branch can be asserted exactly.
vi.mock('@fresherflow/utils', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@fresherflow/utils')>();
    return {
        ...actual,
        logger: {
            error: h.loggerError,
            warn: vi.fn(),
            info: vi.fn(),
            debug: vi.fn(),
        },
    } as unknown as typeof actual;
});

import {
    normalizeTypeParam,
    parseAdminStatusFilter,
    parseEventType,
    buildExpiredWhere,
    toDateOrNull,
    normalizeWalkInDates,
    deriveOpportunityExpiryDate,
    extractGovtDegrees,
    extractGovtLocations,
    normalizeEducationRequirements,
    buildDriveDiscoveryColumns,
    buildWalkInCreate,
    buildWalkInUpsert,
    buildGovernmentTags,
    buildGovernmentJobDetailsCreate,
    buildGovernmentJobDetailsUpsert,
    parseSourceKind,
    parseOrganizationId,
    parseInstitutionIds,
    buildCompensationCreates,
    buildEventDetailsCreate,
    buildEventDetailsUpsert,
    toCsvValue,
    queueNewJobAlerts,
    buildIdOrSlugWhere,
    resolveOpportunityDimensions,
} from '../application/opportunity/listingPayload';

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const UUID_A = '11111111-1111-1111-1111-111111111111';
const UUID_B = '22222222-2222-2222-2222-222222222222';
const UUID_C = 'abcdefab-cdef-abcd-efab-cdefabcdefab';

/** A minimal valid admin payload; overrides are cast (tests feed malformed shapes on purpose). */
function asData(overrides: Record<string, unknown> = {}): AdminOpportunityRequest {
    return {
        title: 'Listing',
        company: 'Acme',
        locations: ['Bengaluru'],
        ...overrides,
    } as unknown as AdminOpportunityRequest;
}

function govtCreate(details: unknown) {
    return buildGovernmentJobDetailsCreate(asData({ governmentJobDetails: details }))?.create;
}

async function flushMicrotasks() {
    await Promise.resolve();
    await Promise.resolve();
}

beforeEach(() => {
    h.sendNewJobAlerts.mockReset();
    h.sendNewJobAlerts.mockResolvedValue({});
    h.loggerError.mockClear();
});

// ─── Legacy type-param translation ────────────────────────────────────────────

describe('normalizeTypeParam', () => {
    it('returns undefined for missing or empty input', () => {
        expect(normalizeTypeParam()).toBeUndefined();
        expect(normalizeTypeParam(undefined)).toBeUndefined();
        expect(normalizeTypeParam('')).toBeUndefined();
    });

    it.each(['job', 'jobs', 'JOB', 'Jobs'])('maps %s to the EMPLOYMENT category only', (raw) => {
        expect(normalizeTypeParam(raw)).toEqual({ category: 'EMPLOYMENT' });
    });

    it.each(['internship', 'internships', 'INTERNSHIP'])(
        'maps %s to EMPLOYMENT plus the INTERNSHIP employment type',
        (raw) => {
            expect(normalizeTypeParam(raw)).toEqual({
                category: 'EMPLOYMENT',
                employmentType: 'INTERNSHIP',
            });
        },
    );

    it.each(['walk-in', 'walkin', 'walkins', 'walk-ins', 'WALK-IN'])(
        'maps %s to the WALK_IN recruitment method only',
        (raw) => {
            expect(normalizeTypeParam(raw)).toEqual({ recruitmentMethod: 'WALK_IN' });
        },
    );

    it.each(['scholarship', 'scholarships'])('maps %s to SCHOLARSHIP', (raw) => {
        expect(normalizeTypeParam(raw)).toEqual({ category: 'SCHOLARSHIP' });
    });

    it.each(['competition', 'competitions'])('maps %s to COMPETITION', (raw) => {
        expect(normalizeTypeParam(raw)).toEqual({ category: 'COMPETITION' });
    });

    it.each(['event', 'events'])('maps %s to EVENT', (raw) => {
        expect(normalizeTypeParam(raw)).toEqual({ category: 'EVENT' });
    });

    it.each(['government', 'govt', 'GOVT'])('maps %s to the GOVERNMENT sector only', (raw) => {
        expect(normalizeTypeParam(raw)).toEqual({ sector: 'GOVERNMENT' });
    });

    it('returns undefined for an unknown alias', () => {
        expect(normalizeTypeParam('banana')).toBeUndefined();
        expect(normalizeTypeParam('hackathon')).toBeUndefined();
    });

    it('trims surrounding whitespace before mapping (fixed)', () => {
        // Fix: input is trimmed like resolveOpportunityDimensions, so
        // ' job' / 'job ' map instead of falling through to undefined.
        expect(normalizeTypeParam(' job')).toEqual({ category: 'EMPLOYMENT' });
        expect(normalizeTypeParam('job ')).toEqual({ category: 'EMPLOYMENT' });
        expect(normalizeTypeParam('   ')).toBeUndefined();
    });
});

describe('parseAdminStatusFilter', () => {
    it('returns undefined for missing or empty input', () => {
        expect(parseAdminStatusFilter()).toBeUndefined();
        expect(parseAdminStatusFilter('')).toBeUndefined();
    });

    it.each([
        ['expired', 'EXPIRED'],
        ['EXPIRED', 'EXPIRED'],
        ['Deleted', 'DELETED'],
        ['live', 'LIVE'],
        ['LIVE', 'LIVE'],
        ['draft', 'DRAFT'],
        ['published', 'PUBLISHED'],
        ['archived', 'ARCHIVED'],
    ])('maps %s to %s', (raw, expected) => {
        expect(parseAdminStatusFilter(raw)).toBe(expected);
    });

    it('returns undefined for an unknown status, and trims input (fixed)', () => {
        // Fix: input is trimmed, so ' live' maps to LIVE instead of undefined.
        expect(parseAdminStatusFilter('banana')).toBeUndefined();
        expect(parseAdminStatusFilter(' live')).toBe('LIVE');
        expect(parseAdminStatusFilter('  ')).toBeUndefined();
    });
});

describe('parseEventType', () => {
    it.each([
        [undefined, 'OTHER'],
        ['', 'OTHER'],
        ['exam_date', 'EXAM_DATE'],
        ['RESULT', 'RESULT'],
        ['notification', 'NOTIFICATION'],
        ['reg_start', 'REG_START'],
        ['banana', 'OTHER'],
        // Fix: input is trimmed, so ' result' maps to RESULT (was OTHER).
        [' result', 'RESULT'],
    ])('maps %s to %s', (raw, expected) => {
        expect(parseEventType(raw)).toBe(expected);
    });
});

describe('buildExpiredWhere', () => {
    it('builds the published-and-expired/deleted-null where clause', () => {
        const now = new Date('2027-01-15T00:00:00.000Z');
        expect(buildExpiredWhere(now)).toEqual({
            status: 'PUBLISHED',
            deletedAt: null,
            OR: [{ expiredAt: { not: null } }, { expiresAt: { lte: now } }],
        });
    });
});

// ─── Date helpers ─────────────────────────────────────────────────────────────

describe('toDateOrNull', () => {
    it('parses valid ISO strings to the exact instant', () => {
        const parsed = toDateOrNull('2027-02-09T10:30:00.000Z');
        expect(parsed?.getTime()).toBe(Date.parse('2027-02-09T10:30:00.000Z'));
        expect(toDateOrNull('2027-02-09')?.getTime()).toBe(Date.parse('2027-02-09'));
    });

    it.each(['not-a-date', '', '   '])('returns null for unparseable string %j', (raw) => {
        expect(toDateOrNull(raw)).toBeNull();
    });

    it('returns null for every non-string input, including a Date instance', () => {
        expect(toDateOrNull(null)).toBeNull();
        expect(toDateOrNull(undefined)).toBeNull();
        expect(toDateOrNull(12345)).toBeNull();
        expect(toDateOrNull(true)).toBeNull();
        expect(toDateOrNull(new Date())).toBeNull();
        expect(toDateOrNull({})).toBeNull();
    });
});

describe('normalizeWalkInDates', () => {
    const times = (dates: Date[]) => dates.map((d) => d.getTime());

    it('collects driveDetails.dates then startDate then endDate, in order', () => {
        const dates = normalizeWalkInDates(
            asData({
                driveDetails: { dates: ['2027-02-09', '2027-02-10'] },
                startDate: '2027-02-11',
                endDate: '2027-02-12',
            }),
        );
        expect(times(dates)).toEqual([
            Date.parse('2027-02-09'),
            Date.parse('2027-02-10'),
            Date.parse('2027-02-11'),
            Date.parse('2027-02-12'),
        ]);
    });

    it('falls back to the singular driveDetails.date when dates is absent', () => {
        const dates = normalizeWalkInDates(asData({ driveDetails: { date: '2027-02-09' } }));
        expect(times(dates)).toEqual([Date.parse('2027-02-09')]);
    });

    it('falls back to the singular date when dates is an empty array (fixed)', () => {
        // Fix: an empty dates array must not block the singular fallback.
        const dates = normalizeWalkInDates(
            asData({ driveDetails: { dates: [], date: '2027-02-09' } }),
        );
        expect(times(dates)).toEqual([Date.parse('2027-02-09')]);
    });

    it('ignores a non-array dates value and uses the singular date', () => {
        const dates = normalizeWalkInDates(
            asData({ driveDetails: { dates: '2027-02-09', date: '2027-02-10' } }),
        );
        expect(times(dates)).toEqual([Date.parse('2027-02-10')]);
    });

    it('drops invalid date strings but keeps the valid ones', () => {
        const dates = normalizeWalkInDates(
            asData({ driveDetails: { dates: ['bad', '2027-02-09', ''] } }),
        );
        expect(times(dates)).toEqual([Date.parse('2027-02-09')]);
    });

    it('ignores non-string start/end dates', () => {
        const dates = normalizeWalkInDates(asData({ startDate: 20270209, endDate: '2027-02-10' }));
        expect(times(dates)).toEqual([Date.parse('2027-02-10')]);
    });

    it('works with no driveDetails at all, and returns [] when nothing is dated', () => {
        expect(times(normalizeWalkInDates(asData({ startDate: '2027-02-09' })))).toEqual([
            Date.parse('2027-02-09'),
        ]);
        expect(normalizeWalkInDates(asData())).toEqual([]);
    });

    it('preserves duplicates across sources', () => {
        const dates = normalizeWalkInDates(
            asData({ driveDetails: { dates: ['2027-02-09'] }, startDate: '2027-02-09' }),
        );
        expect(dates).toHaveLength(2);
        expect(dates[0].getTime()).toBe(dates[1].getTime());
    });
});

describe('deriveOpportunityExpiryDate', () => {
    it('prefers an explicit expiresAt for any recruitment method', () => {
        const data = asData({ expiresAt: '2027-03-01T00:00:00.000Z' });
        expect(deriveOpportunityExpiryDate(data, 'REGULAR')?.getTime()).toBe(
            Date.parse('2027-03-01T00:00:00.000Z'),
        );
        expect(deriveOpportunityExpiryDate(data, 'WALK_IN')?.getTime()).toBe(
            Date.parse('2027-03-01T00:00:00.000Z'),
        );
    });

    it('returns null for non-walk-in listings even when drive dates are present', () => {
        const data = asData({ driveDetails: { dates: ['2027-02-09T09:00:00'] } });
        expect(deriveOpportunityExpiryDate(data, 'REGULAR')).toBeNull();
        expect(deriveOpportunityExpiryDate(data)).toBeNull();
        expect(deriveOpportunityExpiryDate(data, 'ON_CAMPUS')).toBeNull();
    });

    it('falls through to the walk-in rule when expiresAt is unparseable', () => {
        const data = asData({
            expiresAt: 'not-a-date',
            driveDetails: { dates: ['2027-02-11T10:00:00'] },
        });
        const expiry = deriveOpportunityExpiryDate(data, 'WALK_IN');
        expect(expiry).not.toBeNull();
        expect(expiry?.getDate()).toBe(11);
        expect(deriveOpportunityExpiryDate(asData({ expiresAt: 'not-a-date' }), 'REGULAR')).toBeNull();
    });

    it('returns null for a walk-in with no usable dates', () => {
        expect(deriveOpportunityExpiryDate(asData(), 'WALK_IN')).toBeNull();
        expect(
            deriveOpportunityExpiryDate(asData({ driveDetails: { dates: ['bad'] } }), 'WALK_IN'),
        ).toBeNull();
        expect(
            deriveOpportunityExpiryDate(null as unknown as AdminOpportunityRequest, 'WALK_IN'),
        ).toBeNull();
    });

    it('expires a dated walk-in at the end of its latest drive day (local time)', () => {
        const data = asData({
            driveDetails: { dates: ['2027-02-09T10:00:00', '2027-02-11T10:00:00', '2027-02-10T10:00:00'] },
        });
        const expiry = deriveOpportunityExpiryDate(data, 'WALK_IN');
        expect(expiry?.getFullYear()).toBe(2027);
        expect(expiry?.getMonth()).toBe(1);
        expect(expiry?.getDate()).toBe(11);
        expect(expiry?.getHours()).toBe(23);
        expect(expiry?.getMinutes()).toBe(59);
        expect(expiry?.getSeconds()).toBe(59);
        expect(expiry?.getMilliseconds()).toBe(999);
    });

    it('uses start/end dates as the walk-in window when driveDetails has none', () => {
        const data = asData({ startDate: '2027-02-09T09:00:00', endDate: '2027-02-12T09:00:00' });
        const expiry = deriveOpportunityExpiryDate(data, 'WALK_IN');
        expect(expiry?.getDate()).toBe(12);
        expect(expiry?.getHours()).toBe(23);
    });
});

// ─── Govt education / location extraction ─────────────────────────────────────

describe('extractGovtDegrees', () => {
    it.each([
        ['B.Tech in Computer Science', 'DEGREE'],
        ['Any Graduate', 'DEGREE'],
        ['Bachelor of Commerce (B.Com)', 'DEGREE'],
        ['MBA', 'PG'],
        ['Master of Computer Applications', 'PG'],
        ['Post Graduate Diploma', 'PG'],
        ['Diploma in Engineering', 'DIPLOMA'],
        ['12th Pass', 'INTER'],
        ['Intermediate / HSC', 'INTER'],
        ['10th / SSC', 'TENTH'],
        ['Matriculation', 'TENTH'],
    ])('maps qualification %j to %s', (text, expected) => {
        expect(extractGovtDegrees([{ qualification: text }])).toEqual([expected]);
    });

    it('first matching pattern wins: a master-level phrase is PG only, not also DEGREE', () => {
        expect(extractGovtDegrees([{ qualification: 'Master degree required' }])).toEqual(['PG']);
    });

    it('reads requirement and eligibility keys when qualification is absent', () => {
        expect(extractGovtDegrees([{ requirement: '12th pass' }])).toEqual(['INTER']);
        expect(extractGovtDegrees([{ eligibility: 'Diploma in Engineering' }])).toEqual(['DIPLOMA']);
    });

    it('dedupes across entries while preserving first-seen order', () => {
        expect(
            extractGovtDegrees([
                { qualification: 'Post Graduate' },
                { qualification: '12th' },
                { qualification: 'M.Tech' },
            ]),
        ).toEqual(['PG', 'INTER']);
    });

    it('returns [] for empty, blank, and unrecognised entries', () => {
        expect(extractGovtDegrees([])).toEqual([]);
        expect(extractGovtDegrees([{}])).toEqual([]);
        expect(extractGovtDegrees([null, 'plain string', { qualification: 'Willing to learn' }])).toEqual([]);
    });
});

describe('extractGovtLocations', () => {
    it('returns admin-provided locations untouched (same array)', () => {
        const existing = ['Bengaluru'];
        expect(extractGovtLocations({ governmentLevel: 'CENTRAL' }, existing)).toBe(existing);
    });

    it.each([
        [undefined, 'no details at all'],
        [{}, 'empty details'],
        [{ governmentLevel: 'CENTRAL' }, 'central level'],
        [{ governmentLevel: 'STATE', examCenters: ['Hyderabad'] }, 'state level with exam centres'],
    ])('falls back to [All India] for %s (%s)', (details, _label) => {
        expect(extractGovtLocations(details as never, [])).toEqual(['All India']);
    });
});

describe('normalizeEducationRequirements', () => {
    it('keeps explicit allowedDegrees and passes courses/specialisations through the buckets', () => {
        const result = normalizeEducationRequirements(
            asData({
                allowedDegrees: ['PG'],
                allowedCourses: ['B.Tech / B.E.'],
                allowedSpecializations: ['Computer Science'],
            }),
            { qualificationDetails: [{ qualification: 'B.Tech' }] },
        );
        expect(result).toEqual({
            allowedDegrees: ['PG'],
            allowedCourses: ['B.Tech / B.E.'],
            allowedSpecializations: ['Computer Science'],
        });
    });

    it('auto-extracts degrees from govt qualificationDetails when none are explicit', () => {
        const result = normalizeEducationRequirements(asData({ allowedDegrees: [] }), {
            qualificationDetails: [{ qualification: 'B.Tech' }],
        });
        expect(result.allowedDegrees).toEqual(['DEGREE']);
        expect(result.allowedCourses).toEqual([]);
        expect(result.allowedSpecializations).toEqual([]);
    });

    it('extracts when allowedDegrees is undefined, via requirement text', () => {
        const result = normalizeEducationRequirements(asData(), {
            qualificationDetails: [{ requirement: '12th pass' }],
        });
        expect(result.allowedDegrees).toEqual(['INTER']);
    });

    it('treats a non-array allowedDegrees as absent and extracts instead', () => {
        const result = normalizeEducationRequirements(asData({ allowedDegrees: 'PG' }), {
            qualificationDetails: [{ qualification: 'B.Tech' }],
        });
        expect(result.allowedDegrees).toEqual(['DEGREE']);
    });

    it('extracts nothing without govt details or with empty qualificationDetails', () => {
        expect(normalizeEducationRequirements(asData()).allowedDegrees).toEqual([]);
        expect(
            normalizeEducationRequirements(asData(), { qualificationDetails: [] }).allowedDegrees,
        ).toEqual([]);
        expect(normalizeEducationRequirements(asData(), {}).allowedDegrees).toEqual([]);
    });

    it('routes a specialisation mistakenly filed as a course into the specialisation bucket', () => {
        const result = normalizeEducationRequirements(
            asData({ allowedCourses: ['Computer Science'], allowedSpecializations: [] }),
        );
        expect(result.allowedCourses).toEqual([]);
        expect(result.allowedSpecializations).toEqual(['Computer Science']);
    });

    it('routes a course mistakenly filed as a specialisation into the course bucket', () => {
        const result = normalizeEducationRequirements(
            asData({ allowedCourses: [], allowedSpecializations: ['B.Tech / B.E.'] }),
        );
        expect(result.allowedCourses).toEqual(['B.Tech / B.E.']);
        expect(result.allowedSpecializations).toEqual([]);
    });
});

// ─── Drive discovery columns ──────────────────────────────────────────────────

describe('buildDriveDiscoveryColumns', () => {
    const NOW = new Date(2027, 0, 10, 12, 0, 0);

    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(NOW);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs);
    const HOUR = 60 * 60 * 1000;

    it('picks the earliest upcoming date regardless of input order', () => {
        const later = at(2 * HOUR);
        const sooner = at(1 * HOUR);
        const columns = buildDriveDiscoveryColumns({ city: 'Bengaluru' }, [later, sooner]);
        expect(columns.nextDriveAt).toBe(sooner);
        expect(columns.driveCity).toBe('Bengaluru');
    });

    it('keeps a drive starting exactly now (>= boundary)', () => {
        const columns = buildDriveDiscoveryColumns(undefined, [at(-1000), NOW, at(HOUR)]);
        expect(columns.nextDriveAt).toBe(NOW);
    });

    it('ignores past, invalid, and non-Date entries', () => {
        const columns = buildDriveDiscoveryColumns(
            undefined,
            [
                at(-HOUR),
                new Date('not-a-date'),
                '2027-01-12T00:00:00' as unknown as Date,
                null as unknown as Date,
            ],
        );
        expect(columns.nextDriveAt).toBeNull();
    });

    it('returns null city for missing, blank, or whitespace-only city and trims real ones', () => {
        expect(buildDriveDiscoveryColumns(undefined, []).driveCity).toBeNull();
        expect(buildDriveDiscoveryColumns({}, []).driveCity).toBeNull();
        expect(buildDriveDiscoveryColumns({ city: null }, []).driveCity).toBeNull();
        expect(buildDriveDiscoveryColumns({ city: '   ' }, []).driveCity).toBeNull();
        expect(buildDriveDiscoveryColumns({ city: '  Hyderabad ' }, []).driveCity).toBe('Hyderabad');
    });

    it('returns null nextDriveAt for an empty date list', () => {
        expect(buildDriveDiscoveryColumns({ city: 'Pune' }, [])).toEqual({
            nextDriveAt: null,
            driveCity: 'Pune',
        });
    });
});

// ─── Walk-in row construction ─────────────────────────────────────────────────

describe('buildWalkInCreate', () => {
    it('returns undefined when there is no venue at all', () => {
        expect(buildWalkInCreate(asData())).toBeUndefined();
        expect(buildWalkInCreate(asData({ driveDetails: {} }))).toBeUndefined();
        expect(buildWalkInCreate(asData({ driveDetails: { city: 'Bengaluru' } }))).toBeUndefined();
    });

    it('falls back to the legacy venue field and defaults reporting time and documents', () => {
        const built = buildWalkInCreate(
            asData({ driveDetails: { venue: 'Legacy Hall', dates: ['2027-02-09'] } }),
        );
        expect(built?.create.venueAddress).toBe('Legacy Hall');
        expect(built?.create.reportingTime).toBe('Contact for timing');
        expect(built?.create.requiredDocuments).toEqual([]);
        expect(built?.create.dates.map((d) => d.getTime())).toEqual([Date.parse('2027-02-09')]);
    });

    it('prefers venueAddress over venue and reportingTime over startTime', () => {
        const built = buildWalkInCreate(
            asData({
                driveDetails: {
                    venueAddress: 'Hall A',
                    venue: 'Hall B',
                    reportingTime: '09:30',
                    startTime: '08:00',
                },
            }),
        );
        expect(built?.create.venueAddress).toBe('Hall A');
        expect(built?.create.reportingTime).toBe('09:30');
    });

    it('uses startTime when reportingTime is absent', () => {
        const built = buildWalkInCreate(
            asData({ driveDetails: { venueAddress: 'Hall A', startTime: '08:00' } }),
        );
        expect(built?.create.reportingTime).toBe('08:00');
    });

    it('passes through every drive field verbatim, including zero coordinates', () => {
        const built = buildWalkInCreate(
            asData({
                driveDetails: {
                    venueAddress: 'Hall A',
                    dates: ['2027-02-09'],
                    dateRange: '9 Feb',
                    timeRange: '9 AM - 12 PM',
                    venueLink: 'https://maps.test/hall',
                    latitude: 0,
                    longitude: 77.7,
                    clusterName: 'Whitefield',
                    city: 'Bengaluru',
                    landmark: 'Near metro',
                    transitInfo: 'Purple line',
                    selectionProcess: 'Interview',
                    expiryDate: '2027-02-08',
                    requiredDocuments: ['PAN card'],
                    contactPerson: 'Anitha Rao',
                    contactPhone: '+91 90000 00000',
                },
            }),
        );
        expect(built?.create).toMatchObject({
            dateRange: '9 Feb',
            timeRange: '9 AM - 12 PM',
            venueLink: 'https://maps.test/hall',
            latitude: 0,
            longitude: 77.7,
            clusterName: 'Whitefield',
            city: 'Bengaluru',
            landmark: 'Near metro',
            transitInfo: 'Purple line',
            selectionProcess: 'Interview',
            expiryDate: '2027-02-08',
            requiredDocuments: ['PAN card'],
            contactPerson: 'Anitha Rao',
            contactPhone: '+91 90000 00000',
        });
    });

    it('collects dates from driveDetails, startDate, and endDate together', () => {
        const built = buildWalkInCreate(
            asData({
                driveDetails: { venueAddress: 'Hall A', date: '2027-02-09' },
                endDate: '2027-02-11',
            }),
        );
        expect(built?.create.dates.map((d) => d.getTime())).toEqual([
            Date.parse('2027-02-09'),
            Date.parse('2027-02-11'),
        ]);
    });
});

describe('buildWalkInUpsert', () => {
    it('mirrors create and update with the same fields and reporting-time fallback', () => {
        const built = buildWalkInUpsert(
            asData({
                driveDetails: {
                    venueAddress: 'Hall A',
                    startTime: '08:00',
                    city: 'Pune',
                    requiredDocuments: ['Resume'],
                },
            }),
        );
        expect(built?.upsert.create).toEqual(built?.upsert.update);
        expect(built?.upsert.create.venueAddress).toBe('Hall A');
        expect(built?.upsert.create.reportingTime).toBe('08:00');
        expect(built?.upsert.create.city).toBe('Pune');
        expect(built?.upsert.create.requiredDocuments).toEqual(['Resume']);
    });

    it('returns undefined when no venue is given, mirroring create (fixed)', () => {
        // Fix: buildWalkInUpsert now has the same venue guard as
        // buildWalkInCreate instead of building a row with undefined venue.
        expect(buildWalkInUpsert(asData())).toBeUndefined();
        expect(buildWalkInUpsert(asData({ driveDetails: { city: 'Pune' } }))).toBeUndefined();
    });
});

// ─── Government tags ──────────────────────────────────────────────────────────

describe('buildGovernmentTags', () => {
    it('returns [] when there are no explicit tags and no government details', () => {
        expect(buildGovernmentTags(asData())).toEqual([]);
        expect(buildGovernmentTags(asData({ tags: [] }))).toEqual([]);
        expect(buildGovernmentTags(asData({ tags: ['', '  '] }))).toEqual([]);
    });

    it('dedupes and trims explicit tags even without government details', () => {
        const tags = buildGovernmentTags(
            asData({ tags: ['Delhi', 'Delhi', '  ', 'Mumbai'], jobFunction: 'Clerk' }),
        );
        expect(tags).toEqual(['Delhi', 'Mumbai', 'Government Job', 'CENTRAL', 'ONLINE', 'Clerk']);
    });

    it('merges explicit, SEO, and auto tags in order for a full government payload', () => {
        const tags = buildGovernmentTags(
            asData({
                tags: ['Custom'],
                jobFunction: 'Tax Assistant',
                governmentJobDetails: {
                    recruitingBody: 'SSC',
                    seoTags: ['Bank', 'Bank'],
                    applicationModes: ['OFFLINE'],
                },
            }),
        );
        expect(tags).toEqual([
            'Custom',
            'Bank',
            'Government Job',
            'SSC',
            'CENTRAL',
            'OFFLINE',
            'Tax Assistant',
        ]);
    });

    it('falls back to organization when recruitingBody is absent', () => {
        const tags = buildGovernmentTags(
            asData({ governmentJobDetails: { organization: 'Railways Board' } }),
        );
        expect(tags).toContain('Railways Board');
    });

    it('produces only the auto tags for an empty details object', () => {
        expect(buildGovernmentTags(asData({ governmentJobDetails: {} }))).toEqual([
            'Government Job',
            'CENTRAL',
            'ONLINE',
        ]);
    });

    it('derives the level auto-tag from governmentLevel (fixed)', () => {
        // Fix: the level tag now comes from the actual governmentLevel
        // instead of a hardcoded 'CENTRAL'; CENTRAL remains the fallback
        // for a missing/unknown level.
        const tags = buildGovernmentTags(
            asData({ governmentJobDetails: { governmentLevel: 'STATE' } }),
        );
        expect(tags).toContain('STATE');
        expect(tags).not.toContain('CENTRAL');
        expect(
            buildGovernmentTags(asData({ governmentJobDetails: { governmentLevel: 'bogus' } })),
        ).toContain('CENTRAL');
        expect(
            buildGovernmentTags(asData({ governmentJobDetails: { governmentLevel: ' PSU ' } })),
        ).toContain('PSU');
    });

    it('a whitespace recruitingBody does not block the organization fallback (fixed)', () => {
        // Fix: recruitingBody is trimmed before the fallback check, so a
        // whitespace-only value falls through to organization.
        const tags = buildGovernmentTags(
            asData({
                governmentJobDetails: { recruitingBody: '  ', organization: 'Railways Board' },
            }),
        );
        expect(tags).toContain('Railways Board');
    });

    it('a whitespace first application mode does not suppress later modes (fixed)', () => {
        // Fix: blank applicationModes entries are skipped, so a
        // whitespace-only first entry falls through to the next mode.
        const tags = buildGovernmentTags(
            asData({ governmentJobDetails: { applicationModes: ['  ', 'OFFLINE'] } }),
        );
        expect(tags).toContain('OFFLINE');
        expect(tags).not.toContain('ONLINE');
    });

    it('does not duplicate the Government Job auto-tag when supplied explicitly', () => {
        const tags = buildGovernmentTags(
            asData({ tags: ['Government Job'], governmentJobDetails: {} }),
        );
        expect(tags.filter((t) => t === 'Government Job')).toHaveLength(1);
    });
});

// ─── Government job-details row construction ──────────────────────────────────

describe('buildGovernmentJobDetailsCreate', () => {
    it('returns undefined when governmentJobDetails is missing or null', () => {
        expect(buildGovernmentJobDetailsCreate(asData())).toBeUndefined();
        expect(govtCreate(undefined)).toBeUndefined();
        expect(govtCreate(null)).toBeUndefined();
    });

    it('returns undefined for an empty details object, and defaults once input is present (fixed)', () => {
        // Fix: presence is computed from the INPUT before enum defaults,
        // the constructed importantDates and extraMetadata are applied, so
        // an empty block no longer builds a defaults-only row — the old
        // payload-level hasValue guard could never fire.
        expect(govtCreate({})).toBeUndefined();
        expect(govtCreate({ department: '   ' })).toBeUndefined();
        const payload = govtCreate({ department: 'Revenue Dept' });
        expect(payload?.governmentLevel).toBe('CENTRAL');
        expect(payload?.vacancyNature).toBe('PERMANENT');
        expect(payload?.applicationStatus).toBe('UPCOMING');
        expect(payload?.applicationMode).toBe('ONLINE');
        expect(payload?.jobCategory).toEqual([]);
        expect(payload?.department).toBe('Revenue Dept');
        const extra = payload?.extraMetadata as Record<string, unknown>;
        expect(extra).toEqual({ seoTags: undefined });
        const importantDates = payload?.importantDates as Record<string, unknown>;
        expect(typeof importantDates).toBe('object');
        expect(Object.keys(importantDates)).toEqual(
            expect.arrayContaining([
                'applicationStartDate',
                'applicationEndDate',
                'examDate',
                'admitCardDate',
                'resultDate',
            ]),
        );
    });

    it('trims string fields and turns whitespace-only strings into undefined', () => {
        const payload = govtCreate({
            department: '  Revenue Dept  ',
            organization: '   ',
            officialWebsiteUrl: ' https://ssc.test ',
            notificationPdfUrl: ' ',
            advertisementNumber: ' HT-2027 ',
        });
        expect(payload?.department).toBe('Revenue Dept');
        expect(payload?.organization).toBeUndefined();
        expect(payload?.officialWebsiteUrl).toBe('https://ssc.test');
        expect(payload?.notificationPdfUrl).toBeUndefined();
        expect(payload?.advertisementNumber).toBe('HT-2027');
    });

    it('falls back recruitingBody to organization when recruitingBody is blank', () => {
        expect(govtCreate({ recruitingBody: ' ', organization: 'Org Name' })?.recruitingBody).toBe(
            'Org Name',
        );
        expect(
            govtCreate({ recruitingBody: ' SSC ', organization: 'Org Name' })?.recruitingBody,
        ).toBe('SSC');
        expect(govtCreate({ organization: ' ' })?.recruitingBody).toBeUndefined();
    });

    it('keeps valid enum values and defaults invalid or missing ones', () => {
        const valid = govtCreate({
            governmentLevel: 'STATE',
            vacancyNature: 'CONTRACT',
            applicationStatus: 'OPEN',
        });
        expect(valid?.governmentLevel).toBe('STATE');
        expect(valid?.vacancyNature).toBe('CONTRACT');
        expect(valid?.applicationStatus).toBe('OPEN');

        const invalid = govtCreate({
            governmentLevel: 'GALACTIC',
            vacancyNature: 'WHATEVER',
            applicationStatus: 'open',
        });
        expect(invalid?.governmentLevel).toBe('CENTRAL');
        expect(invalid?.vacancyNature).toBe('PERMANENT');
        expect(invalid?.applicationStatus).toBe('UPCOMING');
    });

    it('prefers importantDates, then examDates, then the constructed date object', () => {
        expect(
            govtCreate({
                importantDates: { examDate: '2027-01-01' },
                examDates: { admitCardDate: '2027-02-01' },
                applicationStartDate: '2026-12-01',
            })?.importantDates,
        ).toEqual({ examDate: '2027-01-01' });

        expect(
            govtCreate({
                examDates: { admitCardDate: '2027-02-01' },
                applicationStartDate: '2026-12-01',
            })?.importantDates,
        ).toEqual({ admitCardDate: '2027-02-01' });

        const constructed = govtCreate({
            applicationStartDate: '2027-01-01',
            examDate: '2027-02-01',
        })?.importantDates as Record<string, unknown>;
        expect(constructed.applicationStartDate).toBe('2027-01-01');
        expect(constructed.examDate).toBe('2027-02-01');
        expect(constructed.resultDate).toBeUndefined();
    });

    it('keeps numeric zero for vacancy and age fields but drops numeric strings', () => {
        const payload = govtCreate({ vacancyCount: 0, ageMin: 18, ageMax: 0 });
        expect(payload?.vacancyCount).toBe(0);
        expect(payload?.ageMin).toBe(18);
        expect(payload?.ageMax).toBe(0);

        const stringy = govtCreate({ vacancyCount: '500', ageMin: '18' });
        expect(stringy?.vacancyCount).toBeUndefined();
        expect(stringy?.ageMin).toBeUndefined();
    });

    it('prefers vacancyBreakdown over the legacy vacancies list', () => {
        expect(
            govtCreate({ vacancyBreakdown: { total: 10 }, vacancies: [{ post: 'Clerk' }] })
                ?.vacancyBreakdown,
        ).toEqual({ total: 10 });
        expect(govtCreate({ vacancies: [{ post: 'Clerk', total: 3 }] })?.vacancyBreakdown).toEqual([
            { post: 'Clerk', total: 3 },
        ]);
        expect(govtCreate({})?.vacancyBreakdown).toBeUndefined();
    });

    it('builds a General age-relaxation rule from the legacy ageRelaxation string', () => {
        expect(govtCreate({ ageRelaxation: '5 years for SC/ST' })?.ageRelaxationRules).toEqual([
            { category: 'General', rule: '5 years for SC/ST' },
        ]);
        expect(
            govtCreate({
                ageRelaxationRules: [{ category: 'OBC', rule: '3 years' }],
                ageRelaxation: '5 years for SC/ST',
            })?.ageRelaxationRules,
        ).toEqual([{ category: 'OBC', rule: '3 years' }]);
        expect(govtCreate({})?.ageRelaxationRules).toBeUndefined();
    });

    it('prefers qualificationDetails over eligibilityDetails', () => {
        expect(
            govtCreate({
                qualificationDetails: [{ qualification: 'B.Tech' }],
                eligibilityDetails: { degree: 'Any Graduate' },
            })?.qualificationDetails,
        ).toEqual([{ qualification: 'B.Tech' }]);
        expect(
            govtCreate({ eligibilityDetails: { degree: 'Any Graduate' } })?.qualificationDetails,
        ).toEqual({ degree: 'Any Graduate' });
    });

    it('keeps array selectionStages verbatim and yields [] for non-array or missing values', () => {
        expect(govtCreate({ selectionStages: ['Prelims', 'Mains'] })?.selectionStages).toEqual([
            'Prelims',
            'Mains',
        ]);
        expect(govtCreate({ selectionStages: 'Interview' })?.selectionStages).toEqual([]);
        // Fix: {} now yields no row, so the missing-value case uses a
        // meaningful sentinel field to reach the same default.
        expect(govtCreate({ department: 'Revenue Dept' })?.selectionStages).toEqual([]);
    });

    it('parses a numeric-string basicPay, stripping commas (fixed)', () => {
        // Fix: commas/thousand separators are stripped before parsing, so
        // '45,500' is 45500 rather than the parseInt-truncated 45.
        expect(govtCreate({ basicPay: 45000 })?.basicPay).toBe(45000);
        expect(govtCreate({ basicPay: '45000' })?.basicPay).toBe(45000);
        expect(govtCreate({ basicPay: '45,500' })?.basicPay).toBe(45500);
        expect(govtCreate({ basicPay: ' 45,500 ' })?.basicPay).toBe(45500);
        expect(govtCreate({})?.basicPay).toBeUndefined();
    });

    it('omits basicPay for a non-numeric string instead of storing NaN (fixed)', () => {
        // Fix: unparseable basicPay now yields undefined, not NaN.
        expect(govtCreate({ basicPay: 'competitive' })?.basicPay).toBeUndefined();
    });

    it('resolves applicationMode from the explicit field, then applicationModes, then ONLINE', () => {
        expect(govtCreate({ applicationMode: ' OFFLINE ' })?.applicationMode).toBe('OFFLINE');
        expect(
            govtCreate({ applicationMode: '  ', applicationModes: [' ONLINE '] })?.applicationMode,
        ).toBe('ONLINE');
        expect(govtCreate({ applicationModes: ['  ', 'OFFLINE'] })?.applicationMode).toBe('OFFLINE');
        // Fix: {} now yields no row; ONLINE default asserted via a sentinel field.
        expect(govtCreate({ department: 'Revenue Dept' })?.applicationMode).toBe('ONLINE');
    });

    it('compacts allowances, exam centres, and documents (trim, drop blanks, dedupe)', () => {
        const payload = govtCreate({
            allowances: [' DA ', 'DA', '', 'HRA'],
            examCenters: ['Delhi', ' Delhi ', 'Mumbai'],
            requiredDocuments: ['PAN', ' PAN '],
        });
        expect(payload?.allowances).toEqual(['DA', 'HRA']);
        expect(payload?.examCenters).toEqual(['Delhi', 'Mumbai']);
        expect(payload?.requiredDocuments).toEqual(['PAN']);
        expect(govtCreate({ allowances: 'DA' })?.allowances).toEqual([]);
    });

    it('passes through the JSON detail blocks when present and leaves them undefined when absent', () => {
        const payload = govtCreate({
            examStages: { prelims: 'October' },
            applicationFeeDetails: { general: 100 },
            feeBreakdown: [{ category: 'General', fee: 100 }],
            categoryVacancies: [{ category: 'General', count: 5 }],
            physicalStandards: { height: '157 cm' },
            reservationDetails: { horizontal: 'Women 33%' },
            referenceLinks: { syllabus: 'https://x.test' },
            cutOffMarks: { previousYear: 82 },
        });
        expect(payload?.examStages).toEqual({ prelims: 'October' });
        expect(payload?.applicationFeeDetails).toEqual({ general: 100 });
        expect(payload?.feeBreakdown).toEqual([{ category: 'General', fee: 100 }]);
        expect(payload?.categoryVacancies).toEqual([{ category: 'General', count: 5 }]);
        expect(payload?.physicalStandards).toEqual({ height: '157 cm' });
        expect(payload?.reservationDetails).toEqual({ horizontal: 'Women 33%' });
        expect(payload?.referenceLinks).toEqual({ syllabus: 'https://x.test' });
        expect(payload?.cutOffMarks).toEqual({ previousYear: 82 });

        const empty = govtCreate({});
        expect(empty?.examStages).toBeUndefined();
        expect(empty?.feeBreakdown).toBeUndefined();
        expect(empty?.physicalStandards).toBeUndefined();
    });

    it('merges seoTags into extraMetadata, with extraMetadata keys winning on collision', () => {
        expect(govtCreate({ seoTags: ['SSC'], extraMetadata: { foo: 'bar' } })?.extraMetadata).toEqual({
            seoTags: ['SSC'],
            foo: 'bar',
        });
        expect(
            govtCreate({ seoTags: ['Y'], extraMetadata: { seoTags: ['X'] } })?.extraMetadata,
        ).toEqual({ seoTags: ['X'] });
        expect(govtCreate({ seoTags: ['Y'], extraMetadata: 'junk' })?.extraMetadata).toEqual({
            seoTags: ['Y'],
        });
    });

    it('keeps a boolean officialSourceVerified (including false) and drops non-booleans', () => {
        expect(govtCreate({ officialSourceVerified: false })?.officialSourceVerified).toBe(false);
        expect(govtCreate({ officialSourceVerified: true })?.officialSourceVerified).toBe(true);
        expect(govtCreate({ officialSourceVerified: 'true' })?.officialSourceVerified).toBeUndefined();
    });

    it('parses sourceLastCheckedAt to a Date and omits it for garbage (fixed)', () => {
        // Fix: unparseable sourceLastCheckedAt now yields undefined, not an Invalid Date.
        const valid = govtCreate({ sourceLastCheckedAt: '2027-01-05T00:00:00.000Z' });
        expect(valid?.sourceLastCheckedAt?.getTime()).toBe(Date.parse('2027-01-05T00:00:00.000Z'));
        const invalid = govtCreate({ sourceLastCheckedAt: 'not-a-date' });
        expect(invalid?.sourceLastCheckedAt).toBeUndefined();
        expect(govtCreate({})?.sourceLastCheckedAt).toBeUndefined();
    });

    it('keeps numeric extractionConfidence including zero and drops strings', () => {
        expect(govtCreate({ extractionConfidence: 0 })?.extractionConfidence).toBe(0);
        expect(govtCreate({ extractionConfidence: 0.87 })?.extractionConfidence).toBe(0.87);
        expect(govtCreate({ extractionConfidence: '0.9' })?.extractionConfidence).toBeUndefined();
    });

    it('defaults jobCategory to [] and keeps provided values', () => {
        expect(govtCreate({ jobCategory: ['Banking'] })?.jobCategory).toEqual(['Banking']);
        // Fix: {} now yields no row; [] default asserted via a sentinel field.
        expect(govtCreate({ department: 'Revenue Dept' })?.jobCategory).toEqual([]);
    });
});

describe('buildGovernmentJobDetailsUpsert', () => {
    it('returns undefined without government details', () => {
        expect(buildGovernmentJobDetailsUpsert(asData())).toBeUndefined();
    });

    it('mirrors the create payload into both upsert arms', () => {
        const built = buildGovernmentJobDetailsUpsert(
            asData({ governmentJobDetails: { department: 'Dept of Revenue' } }),
        );
        expect(built?.upsert.create).toEqual(built?.upsert.update);
        expect(built?.upsert.create.department).toBe('Dept of Revenue');
        expect(built?.upsert.create.governmentLevel).toBe('CENTRAL');
    });
});

// ─── Provenance parsers ───────────────────────────────────────────────────────

describe('parseSourceKind', () => {
    it.each([
        ['SCRAPED', 'SCRAPED'],
        [' user_submitted ', 'USER_SUBMITTED'],
        ['partner_feed', 'PARTNER_FEED'],
        ['Imported', 'IMPORTED'],
    ])('normalises %j to %s', (raw, expected) => {
        expect(parseSourceKind(raw)).toBe(expected);
    });

    it('returns undefined for unknown, empty, and non-string input', () => {
        expect(parseSourceKind('banana')).toBeUndefined();
        expect(parseSourceKind('')).toBeUndefined();
        expect(parseSourceKind(42)).toBeUndefined();
        expect(parseSourceKind(null)).toBeUndefined();
        expect(parseSourceKind(undefined)).toBeUndefined();
        expect(parseSourceKind({})).toBeUndefined();
    });
});

describe('parseOrganizationId', () => {
    it('accepts a well-formed UUID and returns it trimmed with case preserved', () => {
        expect(parseOrganizationId(UUID_C)).toBe(UUID_C);
        expect(parseOrganizationId(UUID_C.toUpperCase())).toBe(UUID_C.toUpperCase());
        expect(parseOrganizationId(`  ${UUID_A}  `)).toBe(UUID_A);
    });

    it('rejects malformed and non-string input', () => {
        expect(parseOrganizationId('not-a-uuid')).toBeUndefined();
        expect(parseOrganizationId('11111111-1111-1111-1111-11111111111')).toBeUndefined();
        expect(parseOrganizationId('gggggggg-1111-1111-1111-111111111111')).toBeUndefined();
        expect(parseOrganizationId('11111111111111111111111111111111')).toBeUndefined();
        expect(parseOrganizationId('')).toBeUndefined();
        expect(parseOrganizationId(42)).toBeUndefined();
        expect(parseOrganizationId(null)).toBeUndefined();
    });
});

describe('parseInstitutionIds', () => {
    it('keeps valid UUIDs in order and dedupes repeats', () => {
        expect(parseInstitutionIds([UUID_A, UUID_B, UUID_A])).toEqual([UUID_A, UUID_B]);
    });

    it('skips invalid strings and non-string entries', () => {
        expect(parseInstitutionIds([UUID_A, 'junk', 42, null, UUID_B])).toEqual([UUID_A, UUID_B]);
    });

    it('accepts a comma-separated string', () => {
        expect(parseInstitutionIds(`${UUID_A}, ${UUID_B}`)).toEqual([UUID_A, UUID_B]);
        expect(parseInstitutionIds('junk')).toEqual([]);
    });

    it('returns [] for missing and wrongly-typed input', () => {
        expect(parseInstitutionIds(undefined)).toEqual([]);
        expect(parseInstitutionIds(null)).toEqual([]);
        expect(parseInstitutionIds(42)).toEqual([]);
        expect(parseInstitutionIds({})).toEqual([]);
        expect(parseInstitutionIds([])).toEqual([]);
    });

    it('caps the result at 25 institutions', () => {
        const ids = Array.from({ length: 30 }, (_, i) =>
            `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`,
        );
        const result = parseInstitutionIds(ids);
        expect(result).toHaveLength(25);
        expect(result[0]).toBe(ids[0]);
        expect(result[24]).toBe(ids[24]);
    });

    it('dedupes upper- and lower-case forms of one UUID, keeping first casing (fixed)', () => {
        // Fix: dedupe is now case-insensitive, keeping the first occurrence.
        expect(parseInstitutionIds([UUID_C, UUID_C.toUpperCase()])).toEqual([UUID_C]);
        expect(parseInstitutionIds([UUID_C.toUpperCase(), UUID_C])).toEqual([
            UUID_C.toUpperCase(),
        ]);
    });
});

// ─── Compensation rows ────────────────────────────────────────────────────────

describe('buildCompensationCreates', () => {
    it('returns undefined for non-array input and for an empty array', () => {
        expect(buildCompensationCreates(undefined)).toBeUndefined();
        expect(buildCompensationCreates(null)).toBeUndefined();
        expect(buildCompensationCreates('salary')).toBeUndefined();
        expect(buildCompensationCreates({ type: 'SALARY' })).toBeUndefined();
        expect(buildCompensationCreates([])).toBeUndefined();
    });

    it('returns undefined when no entry survives validation', () => {
        expect(
            buildCompensationCreates([null, 'str', { type: 'FOO' }, { minAmount: 5 }]),
        ).toBeUndefined();
    });

    it('builds a fully-populated row with truncation and normalisation', () => {
        const rows = buildCompensationCreates([
            {
                type: ' salary ',
                minAmount: 600000.9,
                maxAmount: '900000.75',
                currency: ' inr ',
                period: 'yearly',
                note: '  negotiable  ',
                isNegotiable: true,
            },
        ]);
        expect(rows).toEqual([
            {
                type: 'SALARY',
                minAmount: 600000,
                maxAmount: 900000,
                currency: 'INR',
                period: 'YEARLY',
                note: 'negotiable',
                isNegotiable: true,
            },
        ]);
    });

    it('defaults currency to INR and isNegotiable to false, leaving other fields undefined', () => {
        const rows = buildCompensationCreates([{ type: 'STIPEND' }]);
        expect(rows).toHaveLength(1);
        expect(rows?.[0].currency).toBe('INR');
        expect(rows?.[0].isNegotiable).toBe(false);
        expect(rows?.[0].minAmount).toBeUndefined();
        expect(rows?.[0].maxAmount).toBeUndefined();
        expect(rows?.[0].period).toBeUndefined();
        expect(rows?.[0].note).toBeUndefined();
    });

    it('rejects grouped, non-numeric, NaN, and infinite amounts', () => {
        const rows = buildCompensationCreates([
            { type: 'SALARY', minAmount: '25,000', maxAmount: Number.NaN },
            { type: 'SALARY', minAmount: 'abc', maxAmount: Number.POSITIVE_INFINITY },
        ]);
        expect(rows?.[0].minAmount).toBeUndefined();
        expect(rows?.[0].maxAmount).toBeUndefined();
        expect(rows?.[1].minAmount).toBeUndefined();
        expect(rows?.[1].maxAmount).toBeUndefined();
    });

    it('accepts negative numeric strings and truncates toward zero', () => {
        const rows = buildCompensationCreates([{ type: 'BONUS', minAmount: '-5000.5' }]);
        expect(rows?.[0].minAmount).toBe(-5000);
    });

    it('only allows MONTHLY/YEARLY periods (case-insensitive)', () => {
        const rows = buildCompensationCreates([
            { type: 'SALARY', period: 'monthly' },
            { type: 'SALARY', period: 'WEEKLY' },
            { type: 'SALARY', period: 12 },
        ]);
        expect(rows?.[0].period).toBe('MONTHLY');
        expect(rows?.[1].period).toBeUndefined();
        expect(rows?.[2].period).toBeUndefined();
    });

    it('truncates currency to 8 chars, defaults blank currency to INR, and slices notes at 500 chars', () => {
        const rows = buildCompensationCreates([
            { type: 'SALARY', currency: 'ABCDEFGHIJ', note: 'x'.repeat(600) },
            { type: 'SALARY', currency: '   ', note: '   ' },
        ]);
        expect(rows?.[0].currency).toBe('ABCDEFGH');
        expect(rows?.[0].note).toHaveLength(500);
        expect(rows?.[1].currency).toBe('INR');
        expect(rows?.[1].note).toBeUndefined();
    });

    it('requires isNegotiable to be strictly boolean true', () => {
        const rows = buildCompensationCreates([
            { type: 'SALARY', isNegotiable: 'true' },
            { type: 'SALARY', isNegotiable: 1 },
        ]);
        expect(rows?.[0].isNegotiable).toBe(false);
        expect(rows?.[1].isNegotiable).toBe(false);
    });

    it('caps processing at the first 10 entries, invalid entries included', () => {
        const many = Array.from({ length: 12 }, (_, i) => ({ type: 'STIPEND', minAmount: i }));
        const rows = buildCompensationCreates(many);
        expect(rows).toHaveLength(10);
        expect(rows?.[9].minAmount).toBe(9);

        const buried = [
            ...Array.from({ length: 10 }, () => ({ type: 'NOPE' })),
            { type: 'SALARY' },
        ];
        expect(buildCompensationCreates(buried)).toBeUndefined();
    });

    it('skips invalid entries in the middle while preserving order', () => {
        const rows = buildCompensationCreates([
            { type: 'SALARY' },
            { type: 'BAD' },
            { type: 'BONUS' },
        ]);
        expect(rows?.map((r) => r.type)).toEqual(['SALARY', 'BONUS']);
    });
});

// ─── Event-details rows ───────────────────────────────────────────────────────

describe('buildEventDetailsCreate', () => {
    it('returns undefined for non-object input', () => {
        expect(buildEventDetailsCreate(undefined)).toBeUndefined();
        expect(buildEventDetailsCreate(null)).toBeUndefined();
        expect(buildEventDetailsCreate('hackathon')).toBeUndefined();
        expect(buildEventDetailsCreate(42)).toBeUndefined();
    });

    it('returns undefined for an empty object (fixed)', () => {
        // Fix: presence is computed from the INPUT fields before the
        // isTeamEvent default is synthesised, so {} yields no row instead
        // of a nulls row whose always-defined isTeamEvent defeated hasValue.
        expect(buildEventDetailsCreate({})).toBeUndefined();
        expect(buildEventDetailsUpsert({})).toBeUndefined();
        expect(buildEventDetailsCreate({ eligibilityNotes: '   ' })).toBeUndefined();
        // An explicitly supplied isTeamEvent still builds a row.
        expect(buildEventDetailsCreate({ isTeamEvent: false })?.create.isTeamEvent).toBe(false);
    });

    it('builds a fully-populated event row with truncation and trimming', () => {
        const when = new Date('2027-03-01T00:00:00.000Z');
        const built = buildEventDetailsCreate({
            prizeAmount: '150000.9',
            prizeCurrency: ' usd ',
            teamSizeMin: '2',
            teamSizeMax: 4,
            participantLimit: 100.9,
            tracks: [' AI ', '', 'ML', 42, 'AI'],
            eligibilityNotes: '  open to all  ',
            rulesUrl: ' https://x.test/rules ',
            registrationUrl: 'https://x.test/register',
            platformUrl: 'https://x.test',
            supportEmail: 'help@x.test',
            resultAnnouncementDate: '2027-03-01T00:00:00.000Z',
            organizerName: 'o'.repeat(201),
        });
        expect(built?.create.prizeAmount).toBe(150000);
        expect(built?.create.prizeCurrency).toBe('USD');
        expect(built?.create.teamSizeMin).toBe(2);
        expect(built?.create.teamSizeMax).toBe(4);
        expect(built?.create.participantLimit).toBe(100);
        expect(built?.create.isTeamEvent).toBe(true);
        expect(built?.create.tracks).toEqual(['AI', 'ML', 'AI']);
        expect(built?.create.eligibilityNotes).toBe('open to all');
        expect(built?.create.rulesUrl).toBe('https://x.test/rules');
        expect(built?.create.registrationUrl).toBe('https://x.test/register');
        expect(built?.create.platformUrl).toBe('https://x.test');
        expect(built?.create.supportEmail).toBe('help@x.test');
        expect(built?.create.resultAnnouncementDate?.getTime()).toBe(when.getTime());
        expect(built?.create.organizerName).toHaveLength(200);
    });

    it('infers a team event from an explicit flag or any teamSizeMax, including zero', () => {
        expect(buildEventDetailsCreate({ isTeamEvent: true })?.create.isTeamEvent).toBe(true);
        expect(buildEventDetailsCreate({ teamSizeMax: 0 })?.create.isTeamEvent).toBe(true);
        expect(buildEventDetailsCreate({ teamSizeMax: 0 })?.create.teamSizeMax).toBe(0);
        expect(buildEventDetailsCreate({ isTeamEvent: 'true' })?.create.isTeamEvent).toBe(false);
    });

    it('drops grouped prize amounts and blank prize currency', () => {
        const built = buildEventDetailsCreate({ prizeAmount: '1,000', prizeCurrency: '  ' });
        expect(built?.create.prizeAmount).toBeUndefined();
        expect(built?.create.prizeCurrency).toBeUndefined();
    });

    it('truncates prize currency to 8 chars and caps tracks at 20, non-array tracks to undefined', () => {
        const tracks = Array.from({ length: 25 }, (_, i) => `Track ${i}`);
        const built = buildEventDetailsCreate({ prizeCurrency: 'ABCDEFGHIJ', tracks });
        expect(built?.create.prizeCurrency).toBe('ABCDEFGH');
        expect(built?.create.tracks).toHaveLength(20);
        expect(buildEventDetailsCreate({ tracks: 'AI' })?.create.tracks).toBeUndefined();
    });

    it('passes a valid Date instance through by reference and drops unparseable dates', () => {
        const when = new Date('2027-03-01T00:00:00.000Z');
        expect(
            buildEventDetailsCreate({ resultAnnouncementDate: when })?.create
                .resultAnnouncementDate,
        ).toBe(when);
        expect(
            buildEventDetailsCreate({ resultAnnouncementDate: 'not-a-date' })?.create
                .resultAnnouncementDate,
        ).toBeUndefined();
        expect(
            buildEventDetailsCreate({ resultAnnouncementDate: 12345 })?.create
                .resultAnnouncementDate,
        ).toBeUndefined();
    });

    it('slices eligibility notes at 5000 chars and drops whitespace-only notes', () => {
        expect(
            buildEventDetailsCreate({ eligibilityNotes: 'y'.repeat(5001) })?.create
                .eligibilityNotes,
        ).toHaveLength(5000);
        expect(
            buildEventDetailsCreate({ eligibilityNotes: '   ' })?.create.eligibilityNotes,
        ).toBeUndefined();
    });
});

describe('buildEventDetailsUpsert', () => {
    it('returns undefined for non-object input and mirrors a built row otherwise', () => {
        expect(buildEventDetailsUpsert(null)).toBeUndefined();
        const built = buildEventDetailsUpsert({ prizeAmount: 1000, prizeCurrency: 'INR' });
        expect(built?.upsert.create.prizeAmount).toBe(1000);
        expect(built?.upsert.create.prizeCurrency).toBe('INR');
        expect(built?.upsert.update).toEqual(built?.upsert.create);
    });
});

// ─── CSV, id/slug lookup, and alert dispatch ──────────────────────────────────

describe('toCsvValue', () => {
    it('returns an empty string for null and undefined', () => {
        expect(toCsvValue(null)).toBe('');
        expect(toCsvValue(undefined)).toBe('');
    });

    it('always quotes and doubles embedded quotes', () => {
        expect(toCsvValue('plain')).toBe('"plain"');
        expect(toCsvValue('say "hi"')).toBe('"say ""hi"""');
        expect(toCsvValue('')).toBe('""');
    });

    it('joins arrays with " | " before quoting', () => {
        expect(toCsvValue(['a', 'b'])).toBe('"a | b"');
        expect(toCsvValue([1, 2])).toBe('"1 | 2"');
        expect(toCsvValue([])).toBe('""');
    });

    it('stringifies numbers and booleans, including falsy ones', () => {
        expect(toCsvValue(0)).toBe('"0"');
        expect(toCsvValue(false)).toBe('"false"');
    });
});

describe('buildIdOrSlugWhere', () => {
    it('matches both id and slug columns for a UUID', () => {
        expect(buildIdOrSlugWhere(UUID_A)).toEqual({
            OR: [{ id: UUID_A }, { slug: UUID_A }],
        });
        expect(buildIdOrSlugWhere(UUID_C.toUpperCase())).toEqual({
            OR: [{ id: UUID_C.toUpperCase() }, { slug: UUID_C.toUpperCase() }],
        });
    });

    it('matches only slug for non-UUID values, including near-miss UUIDs', () => {
        expect(buildIdOrSlugWhere('backend-engineer-2027')).toEqual({
            slug: 'backend-engineer-2027',
        });
        expect(buildIdOrSlugWhere('11111111-1111-1111-1111-11111111111')).toEqual({
            slug: '11111111-1111-1111-1111-11111111111',
        });
    });
});

describe('queueNewJobAlerts', () => {
    it('dispatches alerts for the opportunity and logs nothing on success', async () => {
        queueNewJobAlerts('op-1');
        await flushMicrotasks();
        expect(h.sendNewJobAlerts).toHaveBeenCalledWith('op-1');
        expect(h.loggerError).not.toHaveBeenCalled();
    });

    it('logs the opportunity id and error message when dispatch rejects with an Error', async () => {
        h.sendNewJobAlerts.mockRejectedValueOnce(new Error('smtp down'));
        queueNewJobAlerts('op-2');
        await vi.waitFor(() => expect(h.loggerError).toHaveBeenCalledTimes(1));
        expect(h.loggerError).toHaveBeenCalledWith('Failed to dispatch new job alerts', {
            opportunityId: 'op-2',
            error: 'smtp down',
        });
    });

    it('stringifies non-Error rejections', async () => {
        h.sendNewJobAlerts.mockRejectedValueOnce('boom');
        queueNewJobAlerts('op-3');
        await vi.waitFor(() => expect(h.loggerError).toHaveBeenCalledTimes(1));
        expect(h.loggerError).toHaveBeenCalledWith('Failed to dispatch new job alerts', {
            opportunityId: 'op-3',
            error: 'boom',
        });
    });
});

// ─── Taxonomy dimension resolution ────────────────────────────────────────────

describe('resolveOpportunityDimensions', () => {
    const defaults = {
        category: 'EMPLOYMENT',
        recruitmentMethod: 'REGULAR',
        employmentTypes: [],
        isWalkIn: false,
        isGovt: false,
    };

    it('defaults an empty payload to a regular employment listing', () => {
        expect(resolveOpportunityDimensions({})).toEqual(defaults);
        expect(resolveOpportunityDimensions({ category: null, type: null })).toEqual(defaults);
    });

    it('falls back to type when category is absent, and category wins when both are given', () => {
        expect(resolveOpportunityDimensions({ type: 'Scholarship' }).category).toBe('SCHOLARSHIP');
        expect(
            resolveOpportunityDimensions({ category: 'event', type: 'scholarship' }).category,
        ).toBe('EVENT');
    });

    it.each([
        ['scholarship', 'SCHOLARSHIP'],
        ['  COMPETITION ', 'COMPETITION'],
        ['event', 'EVENT'],
        ['education', 'EDUCATION'],
        ['course', 'EDUCATION'],
        ['job', 'EMPLOYMENT'],
        ['banana', 'EMPLOYMENT'],
    ])('maps category %j to %s', (raw, expected) => {
        expect(resolveOpportunityDimensions({ category: raw }).category).toBe(expected);
    });

    it.each(['walk-in', 'walkin', 'walk_in', ' WALK-IN '])(
        'resolves %j as a walk-in recruitment method',
        (raw) => {
            const resolved = resolveOpportunityDimensions({ category: raw });
            expect(resolved.recruitmentMethod).toBe('WALK_IN');
            expect(resolved.isWalkIn).toBe(true);
            expect(resolved.isGovt).toBe(false);
        },
    );

    it.each(['government', 'govt', 'government-job'])(
        'flags %j as government while staying a regular employment listing',
        (raw) => {
            const resolved = resolveOpportunityDimensions({ category: raw });
            expect(resolved.isGovt).toBe(true);
            expect(resolved.isWalkIn).toBe(false);
            expect(resolved.category).toBe('EMPLOYMENT');
            expect(resolved.recruitmentMethod).toBe('REGULAR');
        },
    );

    it('adds INTERNSHIP employment for the internship alias instead of dropping it', () => {
        const resolved = resolveOpportunityDimensions({ category: 'internship' });
        expect(resolved.category).toBe('EMPLOYMENT');
        expect(resolved.employmentTypes).toEqual(['INTERNSHIP']);
    });

    it('does not duplicate INTERNSHIP when already supplied', () => {
        const resolved = resolveOpportunityDimensions({
            category: 'internship',
            employmentTypes: 'INTERNSHIP, FULL_TIME',
        });
        expect(resolved.employmentTypes).toEqual(['INTERNSHIP', 'FULL_TIME']);
    });

    it('parses employment types from a mixed-separator string, normalising case, spaces, and hyphens', () => {
        const resolved = resolveOpportunityDimensions({
            employmentTypes: 'FULL_TIME|part-time/CONTRACT, internship',
        });
        expect(resolved.employmentTypes).toEqual([
            'FULL_TIME',
            'PART_TIME',
            'CONTRACT',
            'INTERNSHIP',
        ]);
    });

    it('parses employment type arrays, skipping non-strings, unknowns, and duplicates', () => {
        const resolved = resolveOpportunityDimensions({
            employmentTypes: ['full time', 42, 'PERMANENT', 'VOLUNTEER', 'volunteer'],
        });
        expect(resolved.employmentTypes).toEqual(['FULL_TIME', 'VOLUNTEER']);
    });

    it('yields no employment types for wrongly-typed input', () => {
        expect(resolveOpportunityDimensions({ employmentTypes: 42 }).employmentTypes).toEqual([]);
        expect(resolveOpportunityDimensions({ employmentTypes: {} }).employmentTypes).toEqual([]);
        expect(resolveOpportunityDimensions({ employmentTypes: undefined }).employmentTypes).toEqual(
            [],
        );
    });
});