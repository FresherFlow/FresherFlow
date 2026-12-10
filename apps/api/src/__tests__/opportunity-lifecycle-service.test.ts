import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * OpportunityLifecycleService (opportunityLifecycle.service.ts):
 * create / publish / update / soft-delete / expire.
 *
 * Before this suite the file sat at 0% line coverage (0/30 lines,
 * 0/5 functions) in an isolated coverage run of the existing
 * opportunity-lifecycle.test.ts, which exercises the sibling
 * opportunityShared payload builder but never calls these methods.
 *
 * Seam: the public static methods observed at the mocked Prisma
 * boundary (infrastructure/database/prisma), as in
 * rooms-membership.test.ts. generateSlug /
 * generateCompanyLogoUrl from @fresherflow/utils and
 * buildOpportunityUpdateData run for real; every expected slug,
 * logo URL and payload field below is an independent literal.
 *
 * Fix notes (// Fix:): create strips non-allowlisted fields and
 * honors an explicit DRAFT/PUBLISHED status (default PUBLISHED);
 * publish/update/delete throw AppError (404/403/400); expire is
 * guarded by id + deletedAt:null with a 404 on missing/soft-deleted
 * rows; update no longer accepts a caller-supplied status.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        opportunity: {
            create: vi.fn(),
            findFirst: vi.fn(),
            update: vi.fn(),
        },
    };
    return { prismaMock };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
    prisma: h.prismaMock,
    Prisma: {},
}));

import { OpportunityLifecycleService } from '../infrastructure/services/opportunity/opportunityLifecycle.service';
import { AppError } from '../middleware/errorHandler';

// Fix: helper to assert both message and statusCode on a rejection
// without invoking the service twice (mock-call counts matter below).
async function rejectionOf(promise: Promise<unknown>): Promise<Error & { statusCode?: number }> {
    try {
        await promise;
    } catch (e) {
        return e as Error & { statusCode?: number };
    }
    throw new Error('expected rejection, but promise resolved');
}
import type { Opportunity } from '@fresherflow/types';

const { prismaMock } = h;

const OPP_ID = '12345678-2222-3333-4444-555555555555';
const ADMIN_ID = 'admin-1';
const OTHER_ADMIN_ID = 'admin-2';

function existingRow(overrides: Record<string, unknown> = {}) {
    return {
        id: OPP_ID,
        title: 'Old Title',
        company: 'Acme',
        postedByUserId: ADMIN_ID,
        status: 'DRAFT',
        ...overrides,
    };
}

function createArg() {
    return prismaMock.opportunity.create.mock.calls[0][0];
}

function updateArg() {
    return prismaMock.opportunity.update.mock.calls[0][0];
}

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.opportunity.create.mockResolvedValue({ id: 'created-row' });
    prismaMock.opportunity.update.mockResolvedValue({ id: OPP_ID });
    prismaMock.opportunity.findFirst.mockResolvedValue(existingRow());
});

describe('createOpportunity', () => {
    it('creates with a generated uuid/slug, the caller as owner, explicit logo preserved, and driveDetails included', async () => {
        const result = await OpportunityLifecycleService.createOpportunity(
            {
                title: 'Software Engineer',
                company: 'Acme',
                description: 'Build things.',
                category: 'SCHOLARSHIP',
                employmentTypes: ['FULL_TIME', 'INTERNSHIP'],
                recruitmentMethod: 'REGULAR',
                companyWebsite: 'https://www.acme.com/about',
                companyLogoUrl: 'https://cdn.example.com/acme.png',
                applyLink: 'https://acme.example/jobs/1',
            } as Partial<Opportunity>,
            ADMIN_ID,
        );

        expect(result).toEqual({ id: 'created-row' });
        expect(prismaMock.opportunity.create).toHaveBeenCalledTimes(1);
        const arg = createArg();
        expect(arg.include).toEqual({ driveDetails: true });
        expect(arg.data.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        expect(arg.data.slug).toMatch(/^software-engineer-at-acme-[0-9a-f]{8}$/);
        expect(arg.data.slug).toBe('software-engineer-at-acme-' + arg.data.id.slice(0, 8));
        expect(arg.data).toMatchObject({
            title: 'Software Engineer',
            company: 'Acme',
            description: 'Build things.',
            category: 'SCHOLARSHIP',
            employmentTypes: ['FULL_TIME', 'INTERNSHIP'],
            recruitmentMethod: 'REGULAR',
            companyWebsite: 'https://www.acme.com/about',
            companyLogoUrl: 'https://cdn.example.com/acme.png',
            applyLink: 'https://acme.example/jobs/1',
            postedByUserId: ADMIN_ID,
            // Fix: no explicit status supplied -> defaults to PUBLISHED (today's value).
            status: 'PUBLISHED',
        });
    });

    // Fix: explicit DRAFT is honored; id/slug/owner are still server-overridden.
    it('overrides caller-supplied id, slug and owner, and honors an explicit DRAFT status', async () => {
        await OpportunityLifecycleService.createOpportunity(
            {
                id: 'attacker-id',
                slug: 'evil-slug',
                postedByUserId: OTHER_ADMIN_ID,
                status: 'DRAFT',
                title: 'Clerk',
                company: 'Zeta',
                description: 'Entry role.',
            } as unknown as Partial<Opportunity>,
            ADMIN_ID,
        );

        const arg = createArg();
        expect(arg.data.id).not.toBe('attacker-id');
        expect(arg.data.slug).toMatch(/^clerk-at-zeta-[0-9a-f]{8}$/);
        expect(arg.data.postedByUserId).toBe(ADMIN_ID);
        // Fix: explicit DRAFT is honored (was forced to PUBLISHED).
        expect(arg.data.status).toBe('DRAFT');
    });

    // Fix: only DRAFT/PUBLISHED are honored on create; anything else
    // (and unspecified, covered above) falls back to PUBLISHED.
    it('falls back to PUBLISHED for an explicit non-DRAFT/PUBLISHED status', async () => {
        await OpportunityLifecycleService.createOpportunity(
            { title: 'Clerk', company: 'Zeta', description: 'Entry role.', status: 'ARCHIVED' } as unknown as Partial<Opportunity>,
            ADMIN_ID,
        );
        expect(createArg().data.status).toBe('PUBLISHED');
    });

    // Fix: create must strip caller-supplied counters, deletedAt and
    // trust fields instead of spreading them into prisma.create.
    it('strips counters, deletedAt, trust and unknown fields from the create payload', async () => {
        await OpportunityLifecycleService.createOpportunity(
            {
                title: 'Clerk',
                company: 'Zeta',
                description: 'Entry role.',
                savesCount: 999,
                clicksCount: 5,
                trendingScore: 42,
                trustLevel: 'VERIFIED',
                deletedAt: new Date('2026-01-01T00:00:00.000Z'),
                expiredAt: new Date('2026-01-01T00:00:00.000Z'),
                someUnknownField: 'x',
            } as unknown as Partial<Opportunity>,
            ADMIN_ID,
        );
        const data = createArg().data;
        expect(data.title).toBe('Clerk');
        for (const key of ['savesCount', 'clicksCount', 'trendingScore', 'trustLevel', 'deletedAt', 'expiredAt', 'someUnknownField']) {
            expect(data).not.toHaveProperty(key);
        }
    });

    it('derives the logo from the company website when none is supplied', async () => {
        await OpportunityLifecycleService.createOpportunity(
            {
                title: 'Designer',
                company: 'Acme',
                companyWebsite: 'https://www.acme.com/careers',
            } as Partial<Opportunity>,
            ADMIN_ID,
        );

        expect(createArg().data.companyLogoUrl).toBe('https://logo.clearbit.com/acme.com');
    });

    it('defaults category, employment types and text fields when absent or empty', async () => {
        await OpportunityLifecycleService.createOpportunity(
            { employmentTypes: [] } as Partial<Opportunity>,
            ADMIN_ID,
        );

        const arg = createArg();
        expect(arg.data).toMatchObject({
            title: '',
            company: '',
            description: '',
            category: 'EMPLOYMENT',
            employmentTypes: ['FULL_TIME'],
            companyLogoUrl: null,
            postedByUserId: ADMIN_ID,
        });
        expect(arg.data.recruitmentMethod).toBeUndefined();
        // generateSlug('', '', id) yields '-at-' + '-' + id prefix.
        expect(arg.data.slug).toMatch(/^-at--[0-9a-f]{8}$/);
    });
});

describe('publishOpportunity', () => {
    it('throws "Opportunity not found" and updates nothing when no live row matches', async () => {
        prismaMock.opportunity.findFirst.mockResolvedValue(null);

        // Fix: AppError with 404 (message unchanged).
        const err = await rejectionOf(OpportunityLifecycleService.publishOpportunity(OPP_ID, ADMIN_ID));
        expect(err).toBeInstanceOf(AppError);
        expect(err).toMatchObject({ message: 'Opportunity not found', statusCode: 404 });
        expect(prismaMock.opportunity.findFirst).toHaveBeenCalledWith({
            where: { id: OPP_ID, deletedAt: null },
        });
        expect(prismaMock.opportunity.update).not.toHaveBeenCalled();
    });

    it('throws "Unauthorized" for a non-owner before any status check', async () => {
        prismaMock.opportunity.findFirst.mockResolvedValue(existingRow({ status: 'PUBLISHED' }));

        // Fix: AppError with 403 (message unchanged).
        const err = await rejectionOf(OpportunityLifecycleService.publishOpportunity(OPP_ID, OTHER_ADMIN_ID));
        expect(err).toBeInstanceOf(AppError);
        expect(err).toMatchObject({ message: 'Unauthorized', statusCode: 403 });
        expect(prismaMock.opportunity.update).not.toHaveBeenCalled();
    });

    it('throws "Can only publish draft opportunities" for PUBLISHED and ARCHIVED rows owned by the caller', async () => {
        for (const status of ['PUBLISHED', 'ARCHIVED']) {
            vi.clearAllMocks();
            prismaMock.opportunity.findFirst.mockResolvedValue(existingRow({ status }));

            // Fix: AppError with 400 (message unchanged).
            const err = await rejectionOf(OpportunityLifecycleService.publishOpportunity(OPP_ID, ADMIN_ID));
            expect(err).toBeInstanceOf(AppError);
            expect(err).toMatchObject({ message: 'Can only publish draft opportunities', statusCode: 400 });
            expect(prismaMock.opportunity.update).not.toHaveBeenCalled();
        }
    });

    it('publishes an owned DRAFT, stamping lastVerified with the current time', async () => {
        prismaMock.opportunity.update.mockResolvedValue({ id: OPP_ID, status: 'PUBLISHED' });

        const before = Date.now();
        const result = await OpportunityLifecycleService.publishOpportunity(OPP_ID, ADMIN_ID);
        const after = Date.now();

        expect(result).toEqual({ id: OPP_ID, status: 'PUBLISHED' });
        const arg = updateArg();
        expect(arg.where).toEqual({ id: OPP_ID });
        expect(arg.data.status).toBe('PUBLISHED');
        expect(arg.data.lastVerified).toBeInstanceOf(Date);
        const stamp = arg.data.lastVerified.getTime();
        expect(stamp).toBeGreaterThanOrEqual(before);
        expect(stamp).toBeLessThanOrEqual(after);
    });
});

describe('updateOpportunity', () => {
    it('throws "Opportunity not found" and updates nothing for a missing or soft-deleted row', async () => {
        prismaMock.opportunity.findFirst.mockResolvedValue(null);

        // Fix: AppError with 404 (message unchanged).
        const err = await rejectionOf(OpportunityLifecycleService.updateOpportunity(OPP_ID, { title: 'New' }, ADMIN_ID));
        expect(err).toBeInstanceOf(AppError);
        expect(err).toMatchObject({ message: 'Opportunity not found', statusCode: 404 });
        expect(prismaMock.opportunity.findFirst).toHaveBeenCalledWith({
            where: { id: OPP_ID, deletedAt: null },
        });
        expect(prismaMock.opportunity.update).not.toHaveBeenCalled();
    });

    it('throws "Unauthorized" for a non-owner and updates nothing', async () => {
        // Fix: AppError with 403 (message unchanged).
        const err = await rejectionOf(OpportunityLifecycleService.updateOpportunity(OPP_ID, { title: 'New' }, OTHER_ADMIN_ID));
        expect(err).toBeInstanceOf(AppError);
        expect(err).toMatchObject({ message: 'Unauthorized', statusCode: 403 });
        expect(prismaMock.opportunity.update).not.toHaveBeenCalled();
    });

    it('applies editable fields, regenerates the slug from the new title, and drops non-editable keys', async () => {
        const data = {
            title: 'New Title',
            savesCount: 999,
            clicksCount: 5,
            trendingScore: 42,
            deletedAt: new Date('2026-01-01T00:00:00.000Z'),
            postedByUserId: OTHER_ADMIN_ID,
            slug: 'evil-slug',
        } as unknown as Partial<Opportunity>;

        await OpportunityLifecycleService.updateOpportunity(OPP_ID, data, ADMIN_ID);

        expect(prismaMock.opportunity.update).toHaveBeenCalledTimes(1);
        const arg = updateArg();
        expect(arg.where).toEqual({ id: OPP_ID });
        expect(arg.include).toEqual({ driveDetails: true });
        expect(arg.data.title).toBe('New Title');
        // generateSlug('New Title', 'Acme', OPP_ID): id prefix is its first 8 chars.
        expect(arg.data.slug).toBe('new-title-at-acme-12345678');
        expect(arg.data.lastVerified).toBeInstanceOf(Date);
        for (const key of ['savesCount', 'clicksCount', 'trendingScore', 'deletedAt', 'postedByUserId']) {
            expect(arg.data).not.toHaveProperty(key);
        }
    });

    it('derives the logo from a changed company website and leaves the slug alone when title/company are absent', async () => {
        await OpportunityLifecycleService.updateOpportunity(
            OPP_ID,
            { companyWebsite: 'https://www.zoho.com/careers' } as Partial<Opportunity>,
            ADMIN_ID,
        );

        const arg = updateArg();
        expect(arg.data.companyLogoUrl).toBe('https://logo.clearbit.com/zoho.com');
        expect(arg.data).not.toHaveProperty('slug');
        expect(arg.data).not.toHaveProperty('title');
    });

    // Fix: status is not an editable field on update; a caller-supplied
    // status must be dropped so update cannot bypass publish checks.
    it('drops a caller-supplied status from the update payload', async () => {
        await OpportunityLifecycleService.updateOpportunity(
            OPP_ID,
            { title: 'New Title', status: 'PUBLISHED' } as Partial<Opportunity>,
            ADMIN_ID,
        );
        const arg = updateArg();
        expect(arg.data.title).toBe('New Title');
        expect(arg.data).not.toHaveProperty('status');
    });

    it('normalises an explicitly blank companyLogoUrl to null', async () => {
        await OpportunityLifecycleService.updateOpportunity(
            OPP_ID,
            { companyLogoUrl: '' } as Partial<Opportunity>,
            ADMIN_ID,
        );

        expect(updateArg().data.companyLogoUrl).toBeNull();
    });
});

describe('deleteOpportunity', () => {
    it('throws "Opportunity not found" when no live row matches (already-deleted rows included)', async () => {
        prismaMock.opportunity.findFirst.mockResolvedValue(null);

        // Fix: AppError with 404 (message unchanged).
        const err = await rejectionOf(OpportunityLifecycleService.deleteOpportunity(OPP_ID, ADMIN_ID, 'spam'));
        expect(err).toBeInstanceOf(AppError);
        expect(err).toMatchObject({ message: 'Opportunity not found', statusCode: 404 });
        expect(prismaMock.opportunity.findFirst).toHaveBeenCalledWith({
            where: { id: OPP_ID, deletedAt: null },
        });
        expect(prismaMock.opportunity.update).not.toHaveBeenCalled();
    });

    it('throws "Unauthorized" for a non-owner and updates nothing', async () => {
        // Fix: AppError with 403 (message unchanged).
        const err = await rejectionOf(OpportunityLifecycleService.deleteOpportunity(OPP_ID, OTHER_ADMIN_ID, 'spam'));
        expect(err).toBeInstanceOf(AppError);
        expect(err).toMatchObject({ message: 'Unauthorized', statusCode: 403 });
        expect(prismaMock.opportunity.update).not.toHaveBeenCalled();
    });

    it('soft-deletes by archiving, stamping deletedAt now, and recording the reason', async () => {
        prismaMock.opportunity.update.mockResolvedValue({ id: OPP_ID, status: 'ARCHIVED' });

        const before = Date.now();
        const result = await OpportunityLifecycleService.deleteOpportunity(OPP_ID, ADMIN_ID, 'duplicate listing');
        const after = Date.now();

        expect(result).toEqual({ id: OPP_ID, status: 'ARCHIVED' });
        const arg = updateArg();
        expect(arg.where).toEqual({ id: OPP_ID });
        expect(arg.data.status).toBe('ARCHIVED');
        expect(arg.data.deletionReason).toBe('duplicate listing');
        expect(arg.data.deletedAt).toBeInstanceOf(Date);
        const stamp = arg.data.deletedAt.getTime();
        expect(stamp).toBeGreaterThanOrEqual(before);
        expect(stamp).toBeLessThanOrEqual(after);
    });
});

describe('expireOpportunity', () => {
    // Fix: expire now guards on a live row (id + deletedAt:null), like
    // its siblings and the admin expire route. Missing or
    // soft-deleted rows surface AppError 404, never raw Prisma P2025.
    it('guards on a live row, then stamps expiredAt on that row', async () => {
        const before = Date.now();
        await OpportunityLifecycleService.expireOpportunity(OPP_ID);
        const after = Date.now();

        expect(prismaMock.opportunity.findFirst).toHaveBeenCalledWith({
            where: { id: OPP_ID, deletedAt: null },
        });
        const arg = updateArg();
        expect(arg.where).toEqual({ id: OPP_ID });
        expect(arg.data.expiredAt).toBeInstanceOf(Date);
        const stamp = arg.data.expiredAt.getTime();
        expect(stamp).toBeGreaterThanOrEqual(before);
        expect(stamp).toBeLessThanOrEqual(after);
        expect(arg.data).toEqual({ expiredAt: expect.any(Date) });
    });

    it('throws AppError 404 and updates nothing for a missing or soft-deleted row', async () => {
        prismaMock.opportunity.findFirst.mockResolvedValue(null);

        const err = await rejectionOf(OpportunityLifecycleService.expireOpportunity('missing-id'));
        expect(err).toBeInstanceOf(AppError);
        expect(err).toMatchObject({ message: 'Opportunity not found', statusCode: 404 });
        expect(prismaMock.opportunity.update).not.toHaveBeenCalled();
    });
});
