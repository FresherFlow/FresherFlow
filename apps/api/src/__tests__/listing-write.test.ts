import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    adminCacheMock,
    feedRefreshMock,
    notificationServiceMock,
    publicOpportunityCacheMock,
    publishServiceMock,
    staticFeedServiceMock,
    webRevalidationServiceMock,
} from './helpers/listingWriteMocks';

/**
 * Branch-coverage suite for listingWrite.ts — the single home for every
 * full-listing write. mcp-listing-write.test.ts asserts the happy-path payloads;
 * this file targets the branches it leaves uncovered: slug collisions, date /
 * JSON coercion edges, contributor + raw-submission linkage, the null-block
 * delete semantics on update, institution targeting, transaction error
 * propagation, and getListing.
 *
 * Seam: the public exports (createListing / updateListing / getListing /
 * toJsonInput) observed at the Prisma boundary (spies record the exact payload
 * handed to tx.opportunity.create/update and the order of tx calls).
 */

const h = vi.hoisted(() => {
    const order: string[] = [];
    const createImpl = vi.fn();
    const updateImpl = vi.fn();
    const enqueueListingJson = vi.fn(async () => undefined);
    const refreshOpportunityOgImages = vi.fn(async () => undefined);
    const state = { updateStatus: 'DRAFT' as string };
    return {
        order,
        state,
        createImpl,
        updateImpl,
        enqueueListingJson,
        refreshOpportunityOgImages,
        createSpy: vi.fn(),
        updateSpy: vi.fn(),
        findFirstSpy: vi.fn(),
        findManySpy: vi.fn(),
        rawFindUniqueSpy: vi.fn(),
        txRawUpdateSpy: vi.fn(),
        driveDeleteManySpy: vi.fn(async () => ({ count: 1 })),
        govtDeleteManySpy: vi.fn(async () => ({ count: 1 })),
        eventDeleteManySpy: vi.fn(async () => ({ count: 1 })),
        instDeleteManySpy: vi.fn(async () => ({ count: 1 })),
        instCreateManySpy: vi.fn(async () => ({ count: 2 })),
        tx: {
            opportunity: {
                create: async (args: { data: Record<string, unknown> }) => {
                    order.push('opportunity.create');
                    h.createSpy(args);
                    return h.createImpl(args);
                },
                update: async (args: { data: Record<string, unknown> }) => {
                    order.push('opportunity.update');
                    h.updateSpy(args);
                    return h.updateImpl(args);
                },
            },
            driveDetails: {
                deleteMany: async (args: unknown) => {
                    order.push('driveDetails.deleteMany');
                    return h.driveDeleteManySpy(args);
                },
            },
            governmentJobDetails: {
                deleteMany: async (args: unknown) => {
                    order.push('governmentJobDetails.deleteMany');
                    return h.govtDeleteManySpy(args);
                },
            },
            eventDetails: {
                deleteMany: async (args: unknown) => {
                    order.push('eventDetails.deleteMany');
                    return h.eventDeleteManySpy(args);
                },
            },
            opportunityInstitution: {
                deleteMany: async (args: unknown) => {
                    order.push('opportunityInstitution.deleteMany');
                    return h.instDeleteManySpy(args);
                },
                createMany: async (args: unknown) => {
                    order.push('opportunityInstitution.createMany');
                    return h.instCreateManySpy(args);
                },
            },
            rawOpportunity: {
                update: async (args: unknown) => {
                    order.push('rawOpportunity.update');
                    return h.txRawUpdateSpy(args);
                },
            },
        },
    };
});

const {
    createSpy, updateSpy, findFirstSpy, findManySpy, rawFindUniqueSpy, txRawUpdateSpy,
    driveDeleteManySpy, govtDeleteManySpy, eventDeleteManySpy,
    instDeleteManySpy, instCreateManySpy, enqueueListingJson, refreshOpportunityOgImages,
} = h;

vi.mock('@fresherflow/database', async () => {
    const enums = await import('./helpers/dbEnums');
    const { Prisma } = await import('@prisma/client');
    return { ...enums, Prisma, prisma: {}, default: {} };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: {
        $transaction: async (fn: (t: typeof h.tx) => unknown) => fn(h.tx),
        opportunity: {
            findFirst: (args: unknown) => h.findFirstSpy(args),
            findMany: (args: unknown) => h.findManySpy(args),
        },
        rawOpportunity: { findUnique: (args: unknown) => h.rawFindUniqueSpy(args) },
    },
    OpportunityStatus: { DRAFT: 'DRAFT', PUBLISHED: 'PUBLISHED', ARCHIVED: 'ARCHIVED' },
}));

vi.mock('../infrastructure/services/alerts/notification.service', () => notificationServiceMock);
vi.mock('../infrastructure/services/opportunity/publish.service', () => publishServiceMock);
vi.mock('../infrastructure/services/opportunity/feedRefresh', () => feedRefreshMock);
vi.mock('../infrastructure/services/opportunity/staticFeed.service', () => staticFeedServiceMock);
vi.mock('../infrastructure/services/opportunity/webRevalidation.service', () => webRevalidationServiceMock);
vi.mock('../infrastructure/services/opportunity/publicOpportunityCache.service', () => publicOpportunityCacheMock);
vi.mock('../infrastructure/cache/adminCache', () => adminCacheMock);
vi.mock('@fresherflow/queue', () => ({ enqueueListingJson: h.enqueueListingJson }));
vi.mock('../infrastructure/services/opportunity/ogImage.service', () => ({
    refreshOpportunityOgImages: h.refreshOpportunityOgImages,
}));

import {
    createListing,
    updateListing,
    getListing,
    toJsonInput,
    LISTING_INCLUDE,
    ListingWriteError,
} from '../application/opportunity/listingWrite';
import { Prisma } from '@fresherflow/database';
import { logger } from '@fresherflow/utils';

const FULL_JOB_PAYLOAD = {
    title: 'Software Engineer',
    company: 'Acme Corp',
    companyWebsite: 'https://acme.test',
    category: 'job',
    description:
        'Build and maintain the Acme platform used by fresher teams. You will ship features across ' +
        'the React frontend and Node.js services, review code, write tests and work with design and ' +
        'product to turn requirements into working software. B.E/B.Tech or MCA graduates from ' +
        '2024-2026 are eligible; no prior experience is required.',
    allowedDegrees: ['DEGREE'],
    allowedCourses: ['B.Tech / B.E.'],
    allowedSpecializations: ['Computer Science'],
    allowedPassoutYears: [2025, 2026],
    requiredSkills: ['react', 'node.js'],
    locations: ['Bengaluru'],
    workMode: 'HYBRID',
    salaryRange: '6-8 LPA',
    salaryPeriod: 'YEARLY',
    employmentTypes: 'FULL_TIME, INTERNSHIP',
    jobFunction: 'Engineering',
    selectionProcess: 'Online Assessment > Technical Interview > HR',
    notesHighlights: 'Immediate joiners preferred.',
    experienceMin: 0,
    experienceMax: 2,
    applyLink: 'https://acme.test/careers/swe',
    sourceLink: 'https://boards.test/acme/swe',
    sector: 'PRIVATE',
};

const INSTITUTION_A = '11111111-1111-4111-8111-111111111111';
const INSTITUTION_B = '22222222-2222-4222-8222-222222222222';
const ORG_ID = '33333333-3333-4333-8333-333333333333';

function createdData() {
    return createSpy.mock.calls.at(-1)?.[0]?.data as Record<string, unknown>;
}
function updatedData() {
    return updateSpy.mock.calls.at(-1)?.[0]?.data as Record<string, unknown>;
}

beforeEach(() => {
    vi.clearAllMocks();
    h.order.length = 0;
    h.state.updateStatus = 'DRAFT';
    h.createImpl.mockReset();
    h.createImpl.mockImplementation(async (args: { data: Record<string, unknown> }) => ({
        id: 'created-id',
        ...args.data,
    }));
    h.updateImpl.mockReset();
    h.updateImpl.mockImplementation(async (args: { data: Record<string, unknown> }) => ({
        id: 'existing-id',
        slug: 'existing-slug',
        status: h.state.updateStatus,
        ...args.data,
    }));
    h.txRawUpdateSpy.mockResolvedValue({ id: 'raw-1' });
    h.enqueueListingJson.mockReset();
    h.enqueueListingJson.mockResolvedValue(undefined);
    h.refreshOpportunityOgImages.mockReset();
    h.refreshOpportunityOgImages.mockResolvedValue(undefined);
    findManySpy.mockResolvedValue([]);
    findFirstSpy.mockResolvedValue(null);
    rawFindUniqueSpy.mockResolvedValue(null);
    vi.spyOn(logger, 'error').mockImplementation(() => undefined);
});

function existingListing(overrides: Record<string, unknown> = {}) {
    return {
        id: 'existing-id',
        slug: 'existing-slug',
        status: 'DRAFT',
        title: 'Old Title',
        company: 'Old Company',
        salaryPeriod: 'YEARLY',
        governmentJobDetails: null,
        driveDetails: null,
        ...overrides,
    };
}

// ─── Slice 1: getListing + toJsonInput + ListingWriteError ───────────────────

describe('getListing', () => {
    it('returns the listing found by slug with its detail rows included', async () => {
        const row = { id: 'existing-id', slug: 'my-slug', title: 'T' };
        findFirstSpy.mockResolvedValue(row);

        await expect(getListing('my-slug')).resolves.toBe(row);
        expect(findFirstSpy).toHaveBeenCalledWith({
            where: { slug: 'my-slug' },
            include: LISTING_INCLUDE,
        });
    });

    it('addresses a UUID by id-or-slug (buildIdOrSlugWhere)', async () => {
        findFirstSpy.mockResolvedValue({ id: 'x' });
        const uuid = '11111111-1111-4111-8111-111111111111';
        await getListing(uuid);
        expect(findFirstSpy).toHaveBeenCalledWith({
            where: { OR: [{ id: uuid }, { slug: uuid }] },
            include: LISTING_INCLUDE,
        });
    });

    it('throws a 404 ListingWriteError when nothing matches', async () => {
        findFirstSpy.mockResolvedValue(null);
        await expect(getListing('nope')).rejects.toMatchObject({
            status: 404,
            code: 'NOT_FOUND',
            message: 'Opportunity not found',
        });
        await expect(getListing('nope')).rejects.toBeInstanceOf(ListingWriteError);
    });
});

describe('toJsonInput', () => {
    it('passes values through untouched (object and array)', () => {
        const obj = { link: 'https://x.test' };
        expect(toJsonInput(obj)).toBe(obj);
        expect(toJsonInput([1, 2])).toEqual([1, 2]);
        expect(toJsonInput('text')).toBe('text');
        expect(toJsonInput(0)).toBe(0);
    });

    it('maps undefined to undefined and null to Prisma.DbNull', () => {
        expect(toJsonInput(undefined)).toBeUndefined();
        expect(toJsonInput(null)).toBe(Prisma.DbNull);
    });
});

describe('ListingWriteError', () => {
    it('carries status, code, message and optional details', () => {
        const err = new ListingWriteError(409, 'CONFLICT', 'dup', { id: '1' });
        expect(err).toBeInstanceOf(Error);
        expect(err.name).toBe('ListingWriteError');
        expect(err.status).toBe(409);
        expect(err.code).toBe('CONFLICT');
        expect(err.message).toBe('dup');
        expect(err.details).toEqual({ id: '1' });
        expect(new ListingWriteError(404, 'NOT_FOUND', 'x').details).toBeUndefined();
    });
});

// ─── Slice 2: slug resolution collisions (create + update) ───────────────────

describe('createListing slug resolution', () => {
    it('sanitizes a custom slug and suffixes -3 when base and -2 are taken', async () => {
        findManySpy.mockResolvedValue([
            { slug: 'my-custom-slug-2026' },
            { slug: 'my-custom-slug-2026-2' },
        ]);

        await createListing(
            { ...FULL_JOB_PAYLOAD, customSlug: 'My Custom Slug!! 2026' },
            { status: 'DRAFT', onDuplicate: 'reject' },
        );

        expect(findManySpy).toHaveBeenCalledWith({
            where: { slug: { startsWith: 'my-custom-slug-2026' } },
            select: { slug: true },
        });
        expect(createdData().slug).toBe('my-custom-slug-2026-3');
    });

    it('uses the sanitized custom slug as-is when it is free', async () => {
        findManySpy.mockResolvedValue([{ slug: 'unrelated-slug' }]);
        await createListing(
            { ...FULL_JOB_PAYLOAD, customSlug: '  Fresh Slug  ' },
            { status: 'DRAFT', onDuplicate: 'reject' },
        );
        expect(createdData().slug).toBe('fresh-slug');
    });

    it('resolves government slug collisions with a -2 suffix and no id suffix', async () => {
        findManySpy.mockResolvedValue([{ slug: 'ssc-cgl-recruitment-2026' }]);

        await createListing(
            {
                ...FULL_JOB_PAYLOAD,
                category: 'government',
                title: 'SSC CGL Recruitment',
                company: 'Staff Selection Commission',
            },
            { status: 'DRAFT', onDuplicate: 'reject' },
        );

        expect(findManySpy).toHaveBeenCalledWith({
            where: { slug: { startsWith: 'ssc-cgl-recruitment-2026' } },
            select: { slug: true },
        });
        expect(createdData().slug).toBe('ssc-cgl-recruitment-2026-2');
    });

    it('skips the collision lookup for a default private slug (fresh id embedded)', async () => {
        await createListing(FULL_JOB_PAYLOAD, { status: 'DRAFT', onDuplicate: 'reject' });
        expect(findManySpy).not.toHaveBeenCalled();
        // generateSlug(title, company, tempId): "<title>-at-<company>-<uuid head>"
        expect(createdData().slug).toMatch(/^software-engineer-at-acme-corp-[0-9a-f]{8}$/);
        expect(createdData().id).toBeTruthy();
        expect(String(createdData().slug).endsWith(String(createdData().id).slice(0, 8))).toBe(true);
    });
});

describe('updateListing slug resolution', () => {
    it('suffixes a colliding custom slug, excluding the row being edited', async () => {
        findFirstSpy.mockResolvedValue(existingListing());
        findManySpy.mockResolvedValue([{ slug: 'chosen-slug' }]);

        await updateListing('existing-id', {
            ...FULL_JOB_PAYLOAD,
            customSlug: 'Chosen Slug',
            status: 'DRAFT',
        });

        expect(findManySpy).toHaveBeenCalledWith({
            where: { slug: { startsWith: 'chosen-slug' }, id: { not: 'existing-id' } },
            select: { slug: true },
        });
        expect(updatedData().slug).toBe('chosen-slug-2');
    });

    it('regenerates a government slug on title change and resolves collisions', async () => {
        findFirstSpy.mockResolvedValue(existingListing({ title: 'Old Exam', company: 'Board' }));
        findManySpy.mockResolvedValue([{ slug: 'ssc-cgl-2026' }]);

        await updateListing('existing-id', {
            ...FULL_JOB_PAYLOAD,
            category: 'government',
            title: 'SSC CGL 2026',
            company: 'Staff Selection Commission',
            status: 'DRAFT',
        });

        expect(findManySpy).toHaveBeenCalledWith({
            where: { slug: { startsWith: 'ssc-cgl-2026' }, id: { not: 'existing-id' } },
            select: { slug: true },
        });
        expect(updatedData().slug).toBe('ssc-cgl-2026-2');
    });

    it('embeds the existing id when a private title/company changes, with no lookup', async () => {
        findFirstSpy.mockResolvedValue(existingListing());

        await updateListing('existing-id', {
            ...FULL_JOB_PAYLOAD,
            title: 'Data Analyst',
            company: 'Globex',
            status: 'DRAFT',
        });

        expect(findManySpy).not.toHaveBeenCalled();
        expect(updatedData().slug).toBe('data-analyst-at-globex-existing');
    });
});

describe('duplicate detection cross-matching (create)', () => {
    it('matches applyLink against both fields when only an apply link is sent', async () => {
        const { sourceLink, ...applyOnly } = FULL_JOB_PAYLOAD;
        await createListing(applyOnly, { status: 'DRAFT', onDuplicate: 'reject' });
        expect(findFirstSpy).toHaveBeenCalledWith({
            where: {
                deletedAt: null,
                OR: [
                    { applyLink: 'https://acme.test/careers/swe' },
                    { sourceLink: 'https://acme.test/careers/swe' },
                ],
            },
            select: { id: true, slug: true, status: true, title: true },
        });
    });

    it('builds all four cross-match filters when both links are sent', async () => {
        await createListing(FULL_JOB_PAYLOAD, { status: 'DRAFT', onDuplicate: 'reject' });
        expect(findFirstSpy).toHaveBeenCalledWith({
            where: {
                deletedAt: null,
                OR: [
                    { applyLink: 'https://acme.test/careers/swe' },
                    { sourceLink: 'https://acme.test/careers/swe' },
                    { sourceLink: 'https://boards.test/acme/swe' },
                    { applyLink: 'https://boards.test/acme/swe' },
                ],
            },
            select: { id: true, slug: true, status: true, title: true },
        });
    });
});

// ─── Slice 3: createListing scalar + nested-create branches ──────────────────

describe('createListing date coercion (toDateOrUndefined)', () => {
    it('parses a padded ISO string, keeps a valid Date, and drops invalid/blank/non-string values', async () => {
        const startsAt = new Date('2027-03-01T09:00:00.000Z');
        await createListing(
            {
                ...FULL_JOB_PAYLOAD,
                applicationDeadline: ' 2027-01-15T10:00:00.000Z ',
                registrationDeadline: 'not-a-date',
                startsAt,
                endsAt: '   ',
            } as unknown as typeof FULL_JOB_PAYLOAD,
            { status: 'DRAFT', onDuplicate: 'reject' },
        );
        const data = createdData();
        expect(data.applicationDeadline).toEqual(new Date('2027-01-15T10:00:00.000Z'));
        expect(data.registrationDeadline).toBeUndefined();
        expect(data.startsAt).toBe(startsAt);
        expect(data.endsAt).toBeUndefined();
    });

    it('drops an invalid Date object and a numeric deadline instead of sending them to Prisma', async () => {
        await createListing(
            {
                ...FULL_JOB_PAYLOAD,
                applicationDeadline: new Date(Number.NaN) as unknown as string,
                registrationDeadline: 12345 as unknown as string,
            } as unknown as typeof FULL_JOB_PAYLOAD,
            { status: 'DRAFT', onDuplicate: 'reject' },
        );
        expect(createdData().applicationDeadline).toBeUndefined();
        expect(createdData().registrationDeadline).toBeUndefined();
    });
});

describe('createListing scalar defaults', () => {
    it('parses salaryMin from the head of salaryRange when salaryMin is absent', async () => {
        const { salaryMin, ...rest } = FULL_JOB_PAYLOAD as Record<string, unknown>;
        await createListing(
            { ...rest, salaryRange: '600000-800000' } as unknown as typeof FULL_JOB_PAYLOAD,
            { status: 'DRAFT', onDuplicate: 'reject' },
        );
        expect(createdData().salaryMin).toBe(600000);
    });

    it('keeps an explicit salaryMin over the parsed range head', async () => {
        await createListing(
            { ...FULL_JOB_PAYLOAD, salaryMin: 450000, salaryRange: '600000-800000' },
            { status: 'DRAFT', onDuplicate: 'reject' },
        );
        expect(createdData().salaryMin).toBe(450000);
    });

    // Fix: explicit salaryMin 0 must win over the parsed range head (|| discarded 0).
    it('keeps an explicit salaryMin of 0 over the parsed range head', async () => {
        await createListing(
            { ...FULL_JOB_PAYLOAD, salaryMin: 0, salaryRange: '600000-800000' },
            { status: 'DRAFT', onDuplicate: 'reject' },
        );
        expect(createdData().salaryMin).toBe(0);
    });

    it('defaults salaryPeriod to YEARLY when the payload omits it', async () => {
        const { salaryPeriod, ...rest } = FULL_JOB_PAYLOAD;
        await createListing(rest as typeof FULL_JOB_PAYLOAD, { status: 'DRAFT', onDuplicate: 'reject' });
        expect(createdData().salaryPeriod).toBe('YEARLY');
    });

    it('preserves an explicit companyLogoUrl instead of deriving one', async () => {
        await createListing(
            { ...FULL_JOB_PAYLOAD, companyLogoUrl: 'https://cdn.test/logo.png' },
            { status: 'DRAFT', onDuplicate: 'reject' },
        );
        expect(createdData().companyLogoUrl).toBe('https://cdn.test/logo.png');
    });
});

describe('createListing provenance fields', () => {
    it('stores a normalized sourceKind and a valid organization UUID', async () => {
        await createListing(
            { ...FULL_JOB_PAYLOAD, sourceKind: 'partner_feed', organizationId: ORG_ID },
            { status: 'DRAFT', onDuplicate: 'reject' },
        );
        expect(createdData().sourceKind).toBe('PARTNER_FEED');
        expect(createdData().organizationId).toBe(ORG_ID);
    });

    it('omits sourceKind/organizationId keys for unrecognized or malformed values', async () => {
        await createListing(
            { ...FULL_JOB_PAYLOAD, sourceKind: 'bogus-kind', organizationId: 'not-a-uuid' },
            { status: 'DRAFT', onDuplicate: 'reject' },
        );
        expect('sourceKind' in createdData()).toBe(false);
        expect('organizationId' in createdData()).toBe(false);
    });
});

describe('createListing nested creates', () => {
    it('builds eventDetails, compensations and ELIGIBLE institution rows', async () => {
        await createListing(
            {
                ...FULL_JOB_PAYLOAD,
                eventDetails: { organizerName: 'HackOrg', prizeAmount: 100000.9, teamSizeMax: 4 },
                compensations: [
                    { type: 'salary', minAmount: '500000', currency: 'inr', period: 'yearly' },
                    { type: 'bogus', minAmount: 1 },
                ],
                institutionIds: [INSTITUTION_A, 'not-a-uuid', INSTITUTION_B, INSTITUTION_A.toUpperCase()],
            } as unknown as typeof FULL_JOB_PAYLOAD,
            { status: 'DRAFT', onDuplicate: 'reject' },
        );
        const data = createdData();
        const event = (data.eventDetails as { create: Record<string, unknown> }).create;
        expect(event.organizerName).toBe('HackOrg');
        expect(event.prizeAmount).toBe(100000);
        expect(event.isTeamEvent).toBe(true);
        expect(data.compensations).toEqual({
            create: [
                expect.objectContaining({
                    type: 'SALARY',
                    minAmount: 500000,
                    currency: 'INR',
                    period: 'YEARLY',
                }),
            ],
        });
        expect(data.institutions).toEqual({
            create: [
                { institutionId: INSTITUTION_A, targeting: 'ELIGIBLE' },
                { institutionId: INSTITUTION_B, targeting: 'ELIGIBLE' },
            ],
        });
    });

    it('omits nested-create keys when the blocks carry no meaningful values', async () => {
        await createListing(
            {
                ...FULL_JOB_PAYLOAD,
                eventDetails: {},
                compensations: [{ type: 'bogus' }],
                institutionIds: [],
            } as unknown as typeof FULL_JOB_PAYLOAD,
            { status: 'DRAFT', onDuplicate: 'reject' },
        );
        const data = createdData();
        expect('eventDetails' in data).toBe(false);
        expect('compensations' in data).toBe(false);
        expect('institutions' in data).toBe(false);
    });

    it('marks institutions TARGETED and denormalizes drive discovery columns for a walk-in', async () => {
        await createListing(
            {
                ...FULL_JOB_PAYLOAD,
                category: 'walk-in',
                applyLink: undefined,
                sourceLink: undefined,
                institutionIds: [INSTITUTION_A],
                driveDetails: {
                    dates: ['2027-02-09'],
                    venueAddress: 'Whitefield, Bengaluru 560066',
                    city: 'Bengaluru',
                },
            } as unknown as typeof FULL_JOB_PAYLOAD,
            { status: 'DRAFT', onDuplicate: 'reject' },
        );
        const data = createdData();
        expect(data.institutions).toEqual({
            create: [{ institutionId: INSTITUTION_A, targeting: 'TARGETED' }],
        });
        expect(data.driveCity).toBe('Bengaluru');
        expect(data.nextDriveAt).toEqual(new Date('2027-02-09'));
    });

    it('writes no driveDetails row when a walk-in has dates but no venue', async () => {
        await createListing(
            {
                ...FULL_JOB_PAYLOAD,
                category: 'walk-in',
                applyLink: undefined,
                sourceLink: undefined,
                driveDetails: { dates: ['2027-02-09'], city: 'Bengaluru' },
            } as unknown as typeof FULL_JOB_PAYLOAD,
            { status: 'DRAFT', onDuplicate: 'reject' },
        );
        const data = createdData();
        expect('driveDetails' in data).toBe(false);
        expect('nextDriveAt' in data).toBe(false);
        expect('driveCity' in data).toBe(false);
    });
});

describe('createListing government education + locations', () => {
    it('extracts allowedDegrees from qualificationDetails when none are explicit', async () => {
        await createListing(
            {
                ...FULL_JOB_PAYLOAD,
                category: 'government',
                allowedDegrees: [],
                governmentJobDetails: {
                    department: 'Board',
                    qualificationDetails: [{ qualification: '12th pass' }],
                },
            } as unknown as typeof FULL_JOB_PAYLOAD,
            { status: 'DRAFT', onDuplicate: 'reject' },
        );
        expect(createdData().allowedDegrees).toEqual(['INTER']);
    });

    it('falls back to [All India] locations for a government listing with none sent', async () => {
        const { locations, ...rest } = FULL_JOB_PAYLOAD;
        await createListing(
            {
                ...rest,
                category: 'government',
                governmentJobDetails: { department: 'Board', examCenters: ['Hyderabad'] },
            } as unknown as typeof FULL_JOB_PAYLOAD,
            { status: 'DRAFT', onDuplicate: 'reject' },
        );
        expect(createdData().locations).toEqual(['All India']);
    });

    it('treats a null governmentJobDetails block as no details (no row, no extraction)', async () => {
        await createListing(
            {
                ...FULL_JOB_PAYLOAD,
                category: 'government',
                allowedDegrees: [],
                governmentJobDetails: null,
            } as unknown as typeof FULL_JOB_PAYLOAD,
            { status: 'DRAFT', onDuplicate: 'reject' },
        );
        const data = createdData();
        expect(data.allowedDegrees).toEqual([]);
        expect('governmentJobDetails' in data).toBe(false);
        expect(data.locations).toEqual(['Bengaluru']);
    });

    it('defaults locations to [] for a non-government listing that sends none', async () => {
        const { locations, ...rest } = FULL_JOB_PAYLOAD;
        await createListing(rest as typeof FULL_JOB_PAYLOAD, { status: 'DRAFT', onDuplicate: 'reject' });
        expect(createdData().locations).toEqual([]);
    });
});

describe('createListing contributor + raw linkage', () => {
    it('prefers the raw contributor over actorId and links the raw row back after create', async () => {
        rawFindUniqueSpy.mockResolvedValue({ createdByUserId: 'contributor-1' });

        const result = await createListing(
            { ...FULL_JOB_PAYLOAD, rawOpportunityId: 'raw-1' },
            { status: 'DRAFT', onDuplicate: 'reject', actorId: 'actor-1' },
        );

        expect(rawFindUniqueSpy).toHaveBeenCalledWith({
            where: { id: 'raw-1' },
            select: { createdByUserId: true },
        });
        expect(createdData().postedByUserId).toBe('contributor-1');
        expect(txRawUpdateSpy).toHaveBeenCalledWith({
            where: { id: 'raw-1' },
            data: { status: 'DRAFT_CREATED', mappedOpportunityId: createdData().id },
        });
        expect(h.order).toEqual(['opportunity.create', 'rawOpportunity.update']);
        expect(result.updatedExisting).toBe(false);
    });

    it('falls back to actorId when the raw row has no contributor', async () => {
        rawFindUniqueSpy.mockResolvedValue({ createdByUserId: null });
        await createListing(
            { ...FULL_JOB_PAYLOAD, rawOpportunityId: 'raw-2' },
            { status: 'DRAFT', onDuplicate: 'reject', actorId: 'actor-9' },
        );
        expect(createdData().postedByUserId).toBe('actor-9');
    });

    it('omits postedByUserId entirely with neither contributor nor actorId', async () => {
        rawFindUniqueSpy.mockResolvedValue(null);
        await createListing(
            { ...FULL_JOB_PAYLOAD, rawOpportunityId: 'raw-3' },
            { status: 'DRAFT', onDuplicate: 'reject' },
        );
        expect('postedByUserId' in createdData()).toBe(false);
    });

    it('skips the contributor lookup for a non-string rawOpportunityId but still stringifies the link-back', async () => {
        await createListing(
            { ...FULL_JOB_PAYLOAD, rawOpportunityId: 42 } as unknown as typeof FULL_JOB_PAYLOAD,
            { status: 'DRAFT', onDuplicate: 'reject' },
        );
        expect(rawFindUniqueSpy).not.toHaveBeenCalled();
        expect(txRawUpdateSpy).toHaveBeenCalledWith({
            where: { id: '42' },
            data: { status: 'DRAFT_CREATED', mappedOpportunityId: createdData().id },
        });
    });
});

// ─── Slice 4: updateListing branches ─────────────────────────────────────────

describe('updateListing validation boundaries', () => {
    it('rejects a non-walk-in update with no apply link before any transaction', async () => {
        findFirstSpy.mockResolvedValue(existingListing());
        const { applyLink, sourceLink, ...noLinks } = FULL_JOB_PAYLOAD;
        await expect(
            updateListing('existing-id', { ...noLinks, status: 'DRAFT' }),
        ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
        expect(updateSpy).not.toHaveBeenCalled();
        expect(h.order).toEqual([]);
    });

    it('omits status from updateData when neither arg nor payload carries one', async () => {
        findFirstSpy.mockResolvedValue(existingListing());
        const { salaryPeriod, ...rest } = FULL_JOB_PAYLOAD;
        await updateListing('existing-id', rest as typeof FULL_JOB_PAYLOAD);
        expect('status' in updatedData()).toBe(false);
        expect('expiredAt' in updatedData()).toBe(false);
    });

    it('lets the explicit status argument win over payload status and clears expiry markers on publish', async () => {
        findFirstSpy.mockResolvedValue(existingListing());
        h.state.updateStatus = 'PUBLISHED';
        await updateListing(
            'existing-id',
            { ...FULL_JOB_PAYLOAD, status: 'DRAFT' },
            'PUBLISHED' as never,
        );
        const data = updatedData();
        expect(data.status).toBe('PUBLISHED');
        expect(data.expiredAt).toBeNull();
        expect(data.deletedAt).toBeNull();
    });

    it('stores sourceKind/organizationId and an explicit logo on update', async () => {
        findFirstSpy.mockResolvedValue(existingListing({ title: FULL_JOB_PAYLOAD.title, company: FULL_JOB_PAYLOAD.company }));
        await updateListing('existing-id', {
            ...FULL_JOB_PAYLOAD,
            status: 'DRAFT',
            sourceKind: 'imported',
            organizationId: ORG_ID,
            companyLogoUrl: 'https://cdn.test/new-logo.png',
        });
        expect(updatedData().sourceKind).toBe('IMPORTED');
        expect(updatedData().organizationId).toBe(ORG_ID);
        expect(updatedData().companyLogoUrl).toBe('https://cdn.test/new-logo.png');
    });
});

describe('updateListing detail-row lifecycle', () => {
    it('deletes govt + event rows and omits their upserts when the blocks are explicit null', async () => {
        findFirstSpy.mockResolvedValue(existingListing());
        await updateListing('existing-id', {
            ...FULL_JOB_PAYLOAD,
            status: 'DRAFT',
            governmentJobDetails: null,
            eventDetails: null,
        } as unknown as typeof FULL_JOB_PAYLOAD);

        expect(govtDeleteManySpy).toHaveBeenCalledWith({ where: { opportunityId: 'existing-id' } });
        expect(eventDeleteManySpy).toHaveBeenCalledWith({ where: { opportunityId: 'existing-id' } });
        // Non-walk-in: the stale drive row is deleted first.
        expect(driveDeleteManySpy).toHaveBeenCalledWith({ where: { opportunityId: 'existing-id' } });
        expect(h.order.slice(0, 4)).toEqual([
            'driveDetails.deleteMany',
            'governmentJobDetails.deleteMany',
            'eventDetails.deleteMany',
            'opportunity.update',
        ]);
        expect('governmentJobDetails' in updatedData()).toBe(false);
        expect('eventDetails' in updatedData()).toBe(false);
    });

    it('upserts government details when the block is present and deletes nothing', async () => {
        findFirstSpy.mockResolvedValue(existingListing());
        await updateListing('existing-id', {
            ...FULL_JOB_PAYLOAD,
            category: 'government',
            status: 'DRAFT',
            governmentJobDetails: {
                department: 'Staff Selection Commission',
                advertisementNumber: 'CGL-2026-001',
                vacancyCount: 100,
            },
        } as unknown as typeof FULL_JOB_PAYLOAD);

        expect(govtDeleteManySpy).not.toHaveBeenCalled();
        const govt = updatedData().governmentJobDetails as {
            upsert: { create: Record<string, unknown>; update: Record<string, unknown> };
        };
        expect(govt.upsert.create.advertisementNumber).toBe('CGL-2026-001');
        expect(govt.upsert.create.vacancyCount).toBe(100);
        expect(govt.upsert.update).toEqual(govt.upsert.create);
    });

    it('upserts event details when the block is present', async () => {
        findFirstSpy.mockResolvedValue(existingListing());
        await updateListing('existing-id', {
            ...FULL_JOB_PAYLOAD,
            category: 'event',
            status: 'DRAFT',
            eventDetails: { organizerName: 'HackOrg', prizeAmount: 5000 },
        } as unknown as typeof FULL_JOB_PAYLOAD);

        expect(eventDeleteManySpy).not.toHaveBeenCalled();
        const event = updatedData().eventDetails as {
            upsert: { create: Record<string, unknown> };
        };
        expect(event.upsert.create.organizerName).toBe('HackOrg');
        expect(event.upsert.create.prizeAmount).toBe(5000);
    });

    it('upserts drive details with discovery columns for a walk-in edit and keeps the drive row', async () => {
        findFirstSpy.mockResolvedValue(existingListing());
        await updateListing('existing-id', {
            ...FULL_JOB_PAYLOAD,
            category: 'walk-in',
            applyLink: undefined,
            sourceLink: undefined,
            status: 'DRAFT',
            institutionIds: [INSTITUTION_A],
            driveDetails: {
                dates: ['2027-02-09'],
                venueAddress: 'Whitefield, Bengaluru 560066',
                city: 'Bengaluru',
            },
        } as unknown as typeof FULL_JOB_PAYLOAD);

        expect(driveDeleteManySpy).not.toHaveBeenCalled();
        const data = updatedData();
        const drive = data.driveDetails as {
            upsert: { create: Record<string, unknown>; update: Record<string, unknown> };
        };
        expect(drive.upsert.create.venueAddress).toBe('Whitefield, Bengaluru 560066');
        expect(drive.upsert.update).toEqual(drive.upsert.create);
        expect(data.driveCity).toBe('Bengaluru');
        expect(data.nextDriveAt).toEqual(new Date('2027-02-09'));
        expect(instCreateManySpy).toHaveBeenCalledWith({
            data: [{ opportunityId: 'existing-id', institutionId: INSTITUTION_A, targeting: 'TARGETED' }],
        });
    });

    // Fix: a venue-less walk-in edit must delete the stale drive row, not leave it in place.
    it('writes no drive upsert for a walk-in edit without a venue, and deletes the old row', async () => {
        findFirstSpy.mockResolvedValue(existingListing());
        await updateListing('existing-id', {
            ...FULL_JOB_PAYLOAD,
            category: 'walk-in',
            applyLink: undefined,
            sourceLink: undefined,
            status: 'DRAFT',
            driveDetails: { dates: ['2027-02-09'], city: 'Bengaluru' },
        } as unknown as typeof FULL_JOB_PAYLOAD);

        expect('driveDetails' in updatedData()).toBe(false);
        expect(driveDeleteManySpy).toHaveBeenCalledWith({
            where: { opportunityId: 'existing-id' },
        });
    });
});

describe('updateListing institution replacement semantics', () => {
    it('leaves institution rows untouched when institutionIds is undefined', async () => {
        findFirstSpy.mockResolvedValue(existingListing());
        await updateListing('existing-id', { ...FULL_JOB_PAYLOAD, status: 'DRAFT' });
        expect(instDeleteManySpy).not.toHaveBeenCalled();
        expect(instCreateManySpy).not.toHaveBeenCalled();
    });

    it('deletes without recreating when institutionIds is an empty array', async () => {
        findFirstSpy.mockResolvedValue(existingListing());
        await updateListing('existing-id', {
            ...FULL_JOB_PAYLOAD,
            status: 'DRAFT',
            institutionIds: [],
        } as unknown as typeof FULL_JOB_PAYLOAD);
        expect(instDeleteManySpy).toHaveBeenCalledWith({ where: { opportunityId: 'existing-id' } });
        expect(instCreateManySpy).not.toHaveBeenCalled();
    });

    it('replaces institution rows with ELIGIBLE targeting for a non-walk-in', async () => {
        findFirstSpy.mockResolvedValue(existingListing());
        await updateListing('existing-id', {
            ...FULL_JOB_PAYLOAD,
            status: 'DRAFT',
            institutionIds: [INSTITUTION_A, INSTITUTION_B],
        } as unknown as typeof FULL_JOB_PAYLOAD);
        expect(instCreateManySpy).toHaveBeenCalledWith({
            data: [
                { opportunityId: 'existing-id', institutionId: INSTITUTION_A, targeting: 'ELIGIBLE' },
                { opportunityId: 'existing-id', institutionId: INSTITUTION_B, targeting: 'ELIGIBLE' },
            ],
        });
        expect(h.order).toContain('opportunityInstitution.deleteMany');
        expect(h.order.indexOf('opportunityInstitution.createMany'))
            .toBeLessThan(h.order.indexOf('opportunity.update'));
    });
});

describe('updateListing government education/locations + raw linkage', () => {
    it('extracts degrees and All-India location for a government edit with neither sent', async () => {
        findFirstSpy.mockResolvedValue(existingListing());
        const { locations, allowedDegrees, ...rest } = FULL_JOB_PAYLOAD;
        await updateListing('existing-id', {
            ...rest,
            category: 'government',
            status: 'DRAFT',
            governmentJobDetails: {
                department: 'Board',
                qualificationDetails: [{ qualification: 'B.Tech' }],
            },
        } as unknown as typeof FULL_JOB_PAYLOAD);
        expect(updatedData().allowedDegrees).toEqual(['DEGREE']);
        expect(updatedData().locations).toEqual(['All India']);
    });

    it('links the raw row back after the update, inside the same transaction order', async () => {
        findFirstSpy.mockResolvedValue(existingListing());
        await updateListing('existing-id', {
            ...FULL_JOB_PAYLOAD,
            status: 'DRAFT',
            rawOpportunityId: 'raw-9',
        });
        expect(txRawUpdateSpy).toHaveBeenCalledWith({
            where: { id: 'raw-9' },
            data: { status: 'DRAFT_CREATED', mappedOpportunityId: 'existing-id' },
        });
        expect(h.order.at(-1)).toBe('rawOpportunity.update');
        expect(h.order.at(-2)).toBe('opportunity.update');
    });

    // Fix: a blank id must not trigger the tx link-back update on update either.
    it('skips the raw link-back for a blank rawOpportunityId on update', async () => {
        findFirstSpy.mockResolvedValue(existingListing());
        await updateListing('existing-id', {
            ...FULL_JOB_PAYLOAD,
            status: 'DRAFT',
            rawOpportunityId: '   ',
        });
        expect(txRawUpdateSpy).not.toHaveBeenCalled();
    });
});

describe('updateListing live-set side effects', () => {
    it('invalidates with the old slug included when a published listing leaves the live set after a rename', async () => {
        findFirstSpy.mockResolvedValue(existingListing({ status: 'PUBLISHED', slug: 'old-slug' }));
        const result = await updateListing('old-slug', {
            ...FULL_JOB_PAYLOAD,
            title: 'Renamed Role',
            status: 'DRAFT',
        });

        expect(result.previousSlug).toBe('old-slug');
        expect(result.previousStatus).toBe('PUBLISHED');
        expect(result.becamePublished).toBe(false);
        expect(publicOpportunityCacheMock.invalidatePublicOpportunityCache).toHaveBeenCalledWith(
            expect.objectContaining({
                idsOrSlugs: ['existing-id', result.listing.slug, 'old-slug'],
                purgeFeed: true,
                type: result.listing.category,
                tags: [],
            }),
        );
        expect(feedRefreshMock.refreshFeedsAndAnnounce).toHaveBeenCalledWith('listing-unpublish');
    });

    it('survives queue and OG-image failures on a live edit (fire-and-forget, logged)', async () => {
        findFirstSpy.mockResolvedValue(existingListing({
            status: 'PUBLISHED',
            title: FULL_JOB_PAYLOAD.title,
            company: FULL_JOB_PAYLOAD.company,
        }));
        h.state.updateStatus = 'PUBLISHED';
        enqueueListingJson.mockRejectedValueOnce(new Error('redis down'));
        refreshOpportunityOgImages.mockRejectedValueOnce(new Error('r2 down'));

        const result = await updateListing('existing-id', { ...FULL_JOB_PAYLOAD, status: 'PUBLISHED' });
        expect(result.becamePublished).toBe(false);

        await vi.waitFor(() => expect(enqueueListingJson).toHaveBeenCalledWith('existing-id'));
        await vi.waitFor(() => expect(refreshOpportunityOgImages).toHaveBeenCalledWith(
            expect.objectContaining({ id: 'existing-id' }),
        ));
        await vi.waitFor(() => {
            expect(logger.error).toHaveBeenCalledWith(
                '[listingWrite] Failed to enqueue job shard upload',
                expect.objectContaining({ opportunityId: 'existing-id', error: 'redis down' }),
            );
            expect(logger.error).toHaveBeenCalledWith(
                '[listingWrite] OG image refresh failed',
                expect.objectContaining({ opportunityId: 'existing-id', error: 'r2 down' }),
            );
        });
        // Slug unchanged => old slug is not duplicated into the invalidation set.
        expect(publicOpportunityCacheMock.invalidatePublicOpportunityCache).toHaveBeenCalledWith(
            expect.objectContaining({ idsOrSlugs: ['existing-id', 'existing-slug'] }),
        );
        expect(feedRefreshMock.refreshFeedsAndAnnounce).toHaveBeenCalledWith('listing-edit');
    });

    it('reports a null previous slug/status and only invalidates the id cache entry', async () => {
        findFirstSpy.mockResolvedValue(existingListing({ slug: null, status: null }));
        const result = await updateListing('existing-id', { ...FULL_JOB_PAYLOAD, status: 'DRAFT' });
        expect(result.previousSlug).toBeNull();
        expect(result.previousStatus).toBeNull();
        expect(adminCacheMock.adminCache.invalidate).toHaveBeenCalledTimes(1);
        expect(adminCacheMock.adminCache.invalidate).toHaveBeenCalledWith('existing-id');
    });
});

// ─── Slice 5: error propagation + transaction ordering ───────────────────────

describe('createListing error propagation', () => {
    it('surfaces a Prisma create rejection unchanged and runs no post-write side effects', async () => {
        const boom = new Error('unique constraint failed');
        h.createImpl.mockRejectedValueOnce(boom);

        await expect(
            createListing(FULL_JOB_PAYLOAD, { status: 'PUBLISHED', onDuplicate: 'reject' }),
        ).rejects.toBe(boom);
        expect(txRawUpdateSpy).not.toHaveBeenCalled();
        expect(publishServiceMock.handleOpportunityPublished).not.toHaveBeenCalled();
        expect(adminCacheMock.adminCache.invalidateLists).not.toHaveBeenCalled();
    });

    it('surfaces a duplicate-lookup rejection before any create is attempted', async () => {
        const boom = new Error('connection lost');
        findFirstSpy.mockRejectedValueOnce(boom);
        await expect(
            createListing(FULL_JOB_PAYLOAD, { status: 'DRAFT', onDuplicate: 'reject' }),
        ).rejects.toBe(boom);
        expect(createSpy).not.toHaveBeenCalled();
    });

    it('surfaces a slug-collision lookup rejection before any create is attempted', async () => {
        const boom = new Error('findMany failed');
        findManySpy.mockRejectedValueOnce(boom);
        await expect(
            createListing(
                { ...FULL_JOB_PAYLOAD, customSlug: 'chosen-slug' },
                { status: 'DRAFT', onDuplicate: 'reject' },
            ),
        ).rejects.toBe(boom);
        expect(createSpy).not.toHaveBeenCalled();
    });

    it('publishes via the publish hook only for a PUBLISHED create', async () => {
        await createListing(FULL_JOB_PAYLOAD, { status: 'PUBLISHED', onDuplicate: 'reject' });
        expect(publishServiceMock.handleOpportunityPublished).toHaveBeenCalledWith(
            expect.objectContaining({ title: 'Software Engineer' }),
            { isNew: true },
        );
        expect(adminCacheMock.adminCache.invalidateLists).toHaveBeenCalledTimes(1);
    });

    it('routes a duplicate DRAFT into updateListing as PUBLISHED when the caller asked to publish', async () => {
        findFirstSpy
            .mockResolvedValueOnce({ id: 'existing-id', slug: 'existing-slug', status: 'DRAFT', title: 'Old' })
            .mockResolvedValue(existingListing());
        const result = await createListing(FULL_JOB_PAYLOAD, {
            status: 'PUBLISHED',
            onDuplicate: 'update-existing',
        });
        expect(result.updatedExisting).toBe(true);
        expect(createSpy).not.toHaveBeenCalled();
        expect(updatedData().status).toBe('PUBLISHED');
    });

    it('skips the contributor lookup for a blank rawOpportunityId', async () => {
        await createListing(
            { ...FULL_JOB_PAYLOAD, rawOpportunityId: '   ' },
            { status: 'DRAFT', onDuplicate: 'reject', actorId: 'actor-1' },
        );
        expect(rawFindUniqueSpy).not.toHaveBeenCalled();
        expect(createdData().postedByUserId).toBe('actor-1');
        // Fix: a blank id must not trigger the tx link-back update either (P2025 would roll back the create).
        expect(txRawUpdateSpy).not.toHaveBeenCalled();
    });
});

describe('updateListing error propagation', () => {
    it('runs prior tx deletes before a failing update, then stops: no raw link-back, no cache/publish side effects', async () => {
        findFirstSpy.mockResolvedValue(existingListing());
        const boom = new Error('update failed');
        h.updateImpl.mockRejectedValueOnce(boom);

        await expect(
            updateListing('existing-id', {
                ...FULL_JOB_PAYLOAD,
                status: 'DRAFT',
                governmentJobDetails: null,
                institutionIds: [INSTITUTION_A],
            } as unknown as typeof FULL_JOB_PAYLOAD),
        ).rejects.toBe(boom);

        expect(h.order).toEqual([
            'driveDetails.deleteMany',
            'governmentJobDetails.deleteMany',
            'opportunityInstitution.deleteMany',
            'opportunityInstitution.createMany',
            'opportunity.update',
        ]);
        expect(txRawUpdateSpy).not.toHaveBeenCalled();
        expect(adminCacheMock.adminCache.invalidate).not.toHaveBeenCalled();
        expect(publicOpportunityCacheMock.invalidatePublicOpportunityCache).not.toHaveBeenCalled();
    });

    it('surfaces a tx deleteMany rejection and never reaches opportunity.update', async () => {
        findFirstSpy.mockResolvedValue(existingListing());
        const boom = new Error('delete failed');
        govtDeleteManySpy.mockRejectedValueOnce(boom);
        await expect(
            updateListing('existing-id', {
                ...FULL_JOB_PAYLOAD,
                status: 'DRAFT',
                governmentJobDetails: null,
            } as unknown as typeof FULL_JOB_PAYLOAD),
        ).rejects.toBe(boom);
        expect(updateSpy).not.toHaveBeenCalled();
        expect(h.order).toEqual(['driveDetails.deleteMany', 'governmentJobDetails.deleteMany']);
    });

    it('calls the publish hook (not the live-edit path) when an update newly publishes', async () => {
        findFirstSpy.mockResolvedValue(existingListing());
        h.state.updateStatus = 'PUBLISHED';
        const result = await updateListing('existing-id', { ...FULL_JOB_PAYLOAD, status: 'PUBLISHED' });
        expect(result.becamePublished).toBe(true);
        expect(publishServiceMock.handleOpportunityPublished).toHaveBeenCalledWith(
            expect.objectContaining({ title: 'Software Engineer' }),
            { isNew: true },
        );
        expect(feedRefreshMock.refreshFeedsAndAnnounce).not.toHaveBeenCalled();
    });

    it('stringifies non-Error queue/OG rejections in the logged error field', async () => {
        findFirstSpy.mockResolvedValue(existingListing({
            status: 'PUBLISHED',
            title: FULL_JOB_PAYLOAD.title,
            company: FULL_JOB_PAYLOAD.company,
        }));
        h.state.updateStatus = 'PUBLISHED';
        enqueueListingJson.mockRejectedValueOnce('redis-down-string');
        refreshOpportunityOgImages.mockRejectedValueOnce(42);

        await updateListing('existing-id', { ...FULL_JOB_PAYLOAD, status: 'PUBLISHED' });

        await vi.waitFor(() => {
            expect(logger.error).toHaveBeenCalledWith(
                '[listingWrite] Failed to enqueue job shard upload',
                expect.objectContaining({ error: 'redis-down-string' }),
            );
            expect(logger.error).toHaveBeenCalledWith(
                '[listingWrite] OG image refresh failed',
                expect.objectContaining({ error: '42' }),
            );
        });
    });
});

describe('getListing error propagation', () => {
    it('passes a Prisma rejection through unwrapped', async () => {
        const boom = new Error('db down');
        findFirstSpy.mockRejectedValueOnce(boom);
        await expect(getListing('existing-id')).rejects.toBe(boom);
    });
});

// ─── Slice 6: residual branches ──────────────────────────────────────────────

describe('createListing residual scalar branches', () => {
    it('leaves salaryMin undefined when neither salaryMin nor salaryRange is sent', async () => {
        const { salaryRange, ...rest } = FULL_JOB_PAYLOAD;
        await createListing(rest as typeof FULL_JOB_PAYLOAD, { status: 'DRAFT', onDuplicate: 'reject' });
        expect(createdData().salaryMin).toBeUndefined();
    });
});

describe('updateListing residual branches', () => {
    it('derives All-India locations for a government edit that omits locations entirely', async () => {
        findFirstSpy.mockResolvedValue(existingListing());
        const { locations, ...rest } = FULL_JOB_PAYLOAD;
        await updateListing('existing-id', {
            ...rest,
            category: 'government',
            status: 'DRAFT',
        } as unknown as typeof FULL_JOB_PAYLOAD);
        expect(updatedData().locations).toEqual(['All India']);
    });

    it('defaults locations to [] for a non-government update that sends none', async () => {
        findFirstSpy.mockResolvedValue(existingListing());
        const { locations, ...rest } = FULL_JOB_PAYLOAD;
        await updateListing('existing-id', { ...rest, status: 'DRAFT' } as typeof FULL_JOB_PAYLOAD);
        expect(updatedData().locations).toEqual([]);
    });

    it('does not duplicate the slug in the unpublish invalidation set when the slug is unchanged', async () => {
        findFirstSpy.mockResolvedValue(existingListing({
            status: 'PUBLISHED',
            title: FULL_JOB_PAYLOAD.title,
            company: FULL_JOB_PAYLOAD.company,
        }));
        await updateListing('existing-id', { ...FULL_JOB_PAYLOAD, status: 'DRAFT' });
        expect(publicOpportunityCacheMock.invalidatePublicOpportunityCache).toHaveBeenCalledWith(
            expect.objectContaining({ idsOrSlugs: ['existing-id', 'existing-slug'], tags: [] }),
        );
        expect(feedRefreshMock.refreshFeedsAndAnnounce).toHaveBeenCalledWith('listing-unpublish');
    });
});
