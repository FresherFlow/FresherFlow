import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Direct-service slice of fresherNeedsReferrals.service.ts, complementing the
 * HTTP-level coverage in fresherNeeds.test.ts.
 *
 * Before this suite (serial coverage run, --no-file-parallelism):
 *   fresherNeedsReferrals.service.ts  lines 75.75% (25/33), branches 61.53%,
 *   functions 77.77% (7/9), statements 67.56%.
 * The uncovered functions were closeReferralRequest and deleteReferralResponse,
 * plus the respond-edit (prior response) and not-found branches.
 *
 * Seam: the public exports observed at the mocked Prisma boundary
 * (infrastructure/database/prisma, the same object handed to $transaction),
 * exactly as in rooms-crud.test.ts. Expected values are independent literals.
 * NotificationType.REFERRAL_RESPONSE comes from helpers/dbEnums.ts (mirrors
 * schema.prisma); the first-response test below pins that enum value to the
 * literal and asserts the created notification carries it.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        referralRequest: {
            findMany: vi.fn(),
            count: vi.fn(),
            findUnique: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
        },
        referralResponse: {
            findUnique: vi.fn(),
            upsert: vi.fn(),
            update: vi.fn(),
            delete: vi.fn(),
        },
        notification: {
            create: vi.fn(),
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        $transaction: vi.fn() as any,
    };
    prismaMock.$transaction.mockImplementation(async (arg: unknown) =>
        typeof arg === 'function'
            ? (arg as (tx: typeof prismaMock) => unknown)(prismaMock)
            : Promise.all(arg as Array<unknown>)
    );
    return { prismaMock };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
    prisma: h.prismaMock,
}));

vi.mock('@fresherflow/database', async () => {
    const enums = await import('./helpers/dbEnums');
    return {
        ...enums,
        prisma: h.prismaMock,
        redis: {},
    };
});

import { NotificationType, ReferralRequestStatus } from '@fresherflow/database';
import {
    closeReferralRequest,
    createReferralRequest,
    deleteReferralResponse,
    listReferralFeed,
    listReferralRequests,
    respondToReferralRequest,
} from '../infrastructure/services/community/fresherNeedsReferrals.service';

const { prismaMock } = h;

const REQUEST_ID = 'rr-1';
const AUTHOR_ID = 'user-2';
const RESPONDER_ID = 'user-1';
const CREATED = new Date('2026-01-02T03:04:05.000Z');

const POST_USER_SELECT = {
    id: true,
    fullName: true,
    username: true,
    profile: { select: { avatarUrl: true } },
};

function authorRow(id: string, avatarUrl: string | null = null) {
    return { id, fullName: 'Name ' + id, username: 'user_' + id, profile: { avatarUrl } };
}

function mappedAuthor(id: string, avatarUrl: string | null = null) {
    return { id, fullName: 'Name ' + id, username: 'user_' + id, avatarUrl };
}

function feedRow(overrides: Record<string, unknown> = {}) {
    return {
        id: REQUEST_ID,
        company: 'Zoho',
        role: 'SDE',
        batch: 2026,
        city: 'Chennai',
        note: 'Hiring freshers',
        responseCount: 2,
        createdAt: CREATED,
        author: authorRow(AUTHOR_ID, 'https://example.com/a.png'),
        ...overrides,
    };
}

function requestRow(overrides: Record<string, unknown> = {}) {
    return {
        id: REQUEST_ID,
        authorId: AUTHOR_ID,
        company: 'Zoho',
        role: 'SDE',
        batch: 2026,
        city: 'Chennai',
        note: 'Anyone willing?',
        status: 'OPEN',
        responseCount: 1,
        createdAt: CREATED,
        author: authorRow(AUTHOR_ID),
        responses: [
            {
                id: 'resp-1',
                message: 'DM me',
                contactHandle: 't/@someone',
                createdAt: CREATED,
                responder: authorRow('user-3', 'https://example.com/r.png'),
            },
        ],
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.$transaction.mockImplementation(async (arg: unknown) =>
        typeof arg === 'function'
            ? (arg as (tx: typeof prismaMock) => unknown)(prismaMock)
            : Promise.all(arg as Array<unknown>)
    );
    prismaMock.referralRequest.findMany.mockResolvedValue([]);
    prismaMock.referralRequest.count.mockResolvedValue(0);
    prismaMock.referralRequest.findUnique.mockResolvedValue(null);
    prismaMock.referralRequest.create.mockResolvedValue({ id: 'rr-new' });
    prismaMock.referralRequest.update.mockResolvedValue({ id: REQUEST_ID });
    prismaMock.referralResponse.findUnique.mockResolvedValue(null);
    prismaMock.referralResponse.upsert.mockResolvedValue({ id: 'resp-new' });
    prismaMock.referralResponse.update.mockResolvedValue({ id: 'resp-1' });
    prismaMock.referralResponse.delete.mockResolvedValue({ id: 'resp-9' });
    prismaMock.notification.create.mockResolvedValue({ id: 'notif-1' });
});

describe('listReferralFeed', () => {
    it('returns lean OPEN rows with mapped authors, paging math, and hasMore=true', async () => {
        prismaMock.referralRequest.count.mockResolvedValue(25);
        prismaMock.referralRequest.findMany.mockResolvedValue([
            feedRow(),
            feedRow({ id: 'rr-2', author: { ...authorRow('user-5'), profile: null } }),
        ]);

        const result = await listReferralFeed({ page: 2, limit: 10 });

        const arg = prismaMock.referralRequest.findMany.mock.calls[0][0];
        expect(arg.where).toEqual({ status: 'OPEN' });
        expect(arg.orderBy).toEqual({ createdAt: 'desc' });
        expect(arg.skip).toBe(10);
        expect(arg.take).toBe(10);
        expect(arg.select.author).toEqual({ select: POST_USER_SELECT });
        expect(arg.select).not.toHaveProperty('responses');
        expect(result).toMatchObject({ total: 25, page: 2, limit: 10, hasMore: true });
        expect(result.posts[0]).toEqual({
            id: REQUEST_ID,
            company: 'Zoho',
            role: 'SDE',
            batch: 2026,
            city: 'Chennai',
            note: 'Hiring freshers',
            responseCount: 2,
            createdAt: '2026-01-02T03:04:05.000Z',
            author: mappedAuthor(AUTHOR_ID, 'https://example.com/a.png'),
        });
        // Null profile maps to a null avatar rather than throwing.
        expect(result.posts[1].author).toEqual(mappedAuthor('user-5', null));
    });

    it('applies company/role/city filters case-insensitively and reports hasMore=false at exact total', async () => {
        prismaMock.referralRequest.count.mockResolvedValue(20);

        const result = await listReferralFeed({ page: 2, limit: 10, company: 'Zoho', role: 'SDE', city: 'Chennai' });

        expect(prismaMock.referralRequest.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: {
                    status: 'OPEN',
                    company: { equals: 'Zoho', mode: 'insensitive' },
                    role: { contains: 'SDE', mode: 'insensitive' },
                    city: { equals: 'Chennai', mode: 'insensitive' },
                },
            })
        );
        // 2 * 10 equals total exactly, so there is no next page.
        expect(result.hasMore).toBe(false);
        expect(result.posts).toEqual([]);
    });
});

describe('listReferralRequests', () => {
    it('maps nested responses, orders OPEN first, and pages with skip/take', async () => {
        prismaMock.referralRequest.count.mockResolvedValue(3);
        prismaMock.referralRequest.findMany.mockResolvedValue([requestRow()]);

        const result = await listReferralRequests({ page: 1, limit: 2 });

        const arg = prismaMock.referralRequest.findMany.mock.calls[0][0];
        expect(arg.where).toEqual({});
        expect(arg.orderBy).toEqual([{ status: 'asc' }, { createdAt: 'desc' }]);
        expect(arg.skip).toBe(0);
        expect(arg.take).toBe(2);
        expect(arg.include.author).toEqual({ select: POST_USER_SELECT });
        expect(arg.include.responses.orderBy).toEqual({ createdAt: 'desc' });
        expect(arg.include.responses.include.responder).toEqual({ select: POST_USER_SELECT });
        expect(result).toMatchObject({ total: 3, page: 1, limit: 2, hasMore: true });
        expect(result.requests[0]).toMatchObject({
            id: REQUEST_ID,
            authorId: AUTHOR_ID,
            status: 'OPEN',
            createdAt: '2026-01-02T03:04:05.000Z',
            author: mappedAuthor(AUTHOR_ID, null),
        });
        expect(result.requests[0].responses).toEqual([
            {
                id: 'resp-1',
                message: 'DM me',
                contactHandle: 't/@someone',
                createdAt: '2026-01-02T03:04:05.000Z',
                responder: mappedAuthor('user-3', 'https://example.com/r.png'),
            },
        ]);
    });

    it('filters by company and status when both are supplied', async () => {
        prismaMock.referralRequest.count.mockResolvedValue(0);

        const result = await listReferralRequests({
            page: 3,
            limit: 5,
            company: 'tcs',
            status: ReferralRequestStatus.FULFILLED,
        });

        expect(prismaMock.referralRequest.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { company: { equals: 'tcs', mode: 'insensitive' }, status: 'FULFILLED' },
                skip: 10,
                take: 5,
            })
        );
        expect(result).toMatchObject({ total: 0, page: 3, limit: 5, hasMore: false, requests: [] });
    });
});

describe('createReferralRequest', () => {
    it('creates below the cap, passing every supplied field through verbatim', async () => {
        const created = { id: 'rr-new', company: 'Zoho' };
        prismaMock.referralRequest.count.mockResolvedValue(4);
        prismaMock.referralRequest.create.mockResolvedValue(created);

        const result = await createReferralRequest(RESPONDER_ID, {
            company: 'Zoho',
            role: 'SDE',
            batch: 2026,
            city: 'Chennai',
            note: 'Refer me please',
        });

        expect(prismaMock.referralRequest.count).toHaveBeenCalledWith({
            where: { authorId: RESPONDER_ID, status: 'OPEN' },
        });
        expect(prismaMock.referralRequest.create).toHaveBeenCalledWith({
            data: {
                authorId: RESPONDER_ID,
                company: 'Zoho',
                role: 'SDE',
                batch: 2026,
                city: 'Chennai',
                note: 'Refer me please',
            },
            include: { author: { select: POST_USER_SELECT } },
        });
        expect(result).toBe(created);
    });

    it('rejects with 429 at exactly 5 open requests and creates nothing', async () => {
        prismaMock.referralRequest.count.mockResolvedValue(5);

        await expect(createReferralRequest(RESPONDER_ID, { company: 'Zoho' })).rejects.toMatchObject({
            message: 'You already have 5 open referral requests. Close one before adding another.',
            statusCode: 429,
        });
        expect(prismaMock.referralRequest.create).not.toHaveBeenCalled();
    });
});

describe('closeReferralRequest', () => {
    it('lets the author set a new status and returns the updated row', async () => {
        const updated = { id: REQUEST_ID, status: 'FULFILLED' };
        prismaMock.referralRequest.findUnique.mockResolvedValue({ id: REQUEST_ID, authorId: RESPONDER_ID });
        prismaMock.referralRequest.update.mockResolvedValue(updated);

        const result = await closeReferralRequest(RESPONDER_ID, REQUEST_ID, ReferralRequestStatus.FULFILLED);

        expect(prismaMock.referralRequest.findUnique).toHaveBeenCalledWith({ where: { id: REQUEST_ID } });
        expect(prismaMock.referralRequest.update).toHaveBeenCalledWith({
            where: { id: REQUEST_ID },
            data: { status: 'FULFILLED' },
        });
        expect(result).toBe(updated);
    });

    it('rejects with 404 when the request does not exist', async () => {
        prismaMock.referralRequest.findUnique.mockResolvedValue(null);

        await expect(closeReferralRequest(RESPONDER_ID, 'missing', ReferralRequestStatus.CLOSED)).rejects.toMatchObject({
            message: 'Referral request not found',
            statusCode: 404,
        });
        expect(prismaMock.referralRequest.update).not.toHaveBeenCalled();
    });

    it('rejects with 403 when someone other than the author tries to update it', async () => {
        prismaMock.referralRequest.findUnique.mockResolvedValue({ id: REQUEST_ID, authorId: AUTHOR_ID });

        await expect(closeReferralRequest(RESPONDER_ID, REQUEST_ID, ReferralRequestStatus.CLOSED)).rejects.toMatchObject({
            message: 'Only the request author can update it',
            statusCode: 403,
        });
        expect(prismaMock.referralRequest.update).not.toHaveBeenCalled();
    });
});

describe('respondToReferralRequest', () => {
    const openRequest = { id: REQUEST_ID, authorId: AUTHOR_ID, company: 'Zoho', status: 'OPEN' };

    it('rejects with 404 when the request does not exist and probes no response', async () => {
        prismaMock.referralRequest.findUnique.mockResolvedValue(null);

        await expect(respondToReferralRequest(RESPONDER_ID, 'missing', { message: 'hi' })).rejects.toMatchObject({
            message: 'Referral request not found',
            statusCode: 404,
        });
        expect(prismaMock.referralResponse.findUnique).not.toHaveBeenCalled();
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it('edits the prior response in place: no upsert, no increment, no notification', async () => {
        const edited = { id: 'resp-1', message: 'edited', contactHandle: '@new' };
        prismaMock.referralRequest.findUnique.mockResolvedValue(openRequest);
        prismaMock.referralResponse.findUnique.mockResolvedValue({ id: 'resp-1' });
        prismaMock.referralResponse.update.mockResolvedValue(edited);

        const result = await respondToReferralRequest(RESPONDER_ID, REQUEST_ID, {
            message: 'edited',
            contactHandle: '@new',
        });

        expect(prismaMock.referralResponse.findUnique).toHaveBeenCalledWith({
            where: { requestId_responderId: { requestId: REQUEST_ID, responderId: RESPONDER_ID } },
            select: { id: true },
        });
        expect(prismaMock.referralResponse.update).toHaveBeenCalledWith({
            where: { id: 'resp-1' },
            data: { message: 'edited', contactHandle: '@new' },
        });
        // responseCount counts responders, not edits.
        expect(prismaMock.referralResponse.upsert).not.toHaveBeenCalled();
        expect(prismaMock.referralRequest.update).not.toHaveBeenCalled();
        expect(prismaMock.notification.create).not.toHaveBeenCalled();
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
        expect(result).toBe(edited);
    });

    it('creates a first response in one transaction: upsert, increment, and author notification', async () => {
        const response = { id: 'resp-new', message: 'happy to refer', contactHandle: null };
        prismaMock.referralRequest.findUnique.mockResolvedValue(openRequest);
        prismaMock.referralResponse.findUnique.mockResolvedValue(null);
        prismaMock.referralResponse.upsert.mockResolvedValue(response);

        const result = await respondToReferralRequest(RESPONDER_ID, REQUEST_ID, { message: 'happy to refer' });

        expect(prismaMock.referralResponse.upsert).toHaveBeenCalledWith({
            where: { requestId_responderId: { requestId: REQUEST_ID, responderId: RESPONDER_ID } },
            create: { requestId: REQUEST_ID, responderId: RESPONDER_ID, message: 'happy to refer', contactHandle: undefined },
            update: { message: 'happy to refer', contactHandle: undefined },
        });
        expect(prismaMock.referralRequest.update).toHaveBeenCalledWith({
            where: { id: REQUEST_ID },
            data: { responseCount: { increment: 1 } },
        });
        // Pin the dbEnums mirror to the schema literal so a stale helper
        // (missing REFERRAL_RESPONSE) fails here instead of passing undefined.
        expect(NotificationType.REFERRAL_RESPONSE).toBe('REFERRAL_RESPONSE');
        expect(prismaMock.notification.create).toHaveBeenCalledWith({
            data: {
                userId: AUTHOR_ID,
                type: 'REFERRAL_RESPONSE',
                actorId: RESPONDER_ID,
                payload: { kind: 'REFERRAL_RESPONSE', requestId: REQUEST_ID, company: 'Zoho' },
            },
        });
        expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
        expect(prismaMock.$transaction.mock.calls[0][0]).toHaveLength(3);
        expect(result).toBe(response);
    });

    it('rejects responding to your own request with 400 before probing for a prior response', async () => {
        prismaMock.referralRequest.findUnique.mockResolvedValue({ ...openRequest, authorId: RESPONDER_ID });

        await expect(respondToReferralRequest(RESPONDER_ID, REQUEST_ID, { message: 'self' })).rejects.toMatchObject({
            message: 'You cannot respond to your own request',
            statusCode: 400,
        });
        expect(prismaMock.referralResponse.findUnique).not.toHaveBeenCalled();
    });

    it('rejects responding to a non-OPEN request with 400', async () => {
        prismaMock.referralRequest.findUnique.mockResolvedValue({ ...openRequest, status: 'FULFILLED' });

        await expect(respondToReferralRequest(RESPONDER_ID, REQUEST_ID, { message: 'late' })).rejects.toMatchObject({
            message: 'This request is no longer open',
            statusCode: 400,
        });
        expect(prismaMock.referralResponse.findUnique).not.toHaveBeenCalled();
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });
});

describe('deleteReferralResponse', () => {
    it('deletes the responders own response and decrements responseCount in one transaction', async () => {
        prismaMock.referralResponse.findUnique.mockResolvedValue({ id: 'resp-9' });

        const result = await deleteReferralResponse(RESPONDER_ID, REQUEST_ID);

        expect(prismaMock.referralResponse.findUnique).toHaveBeenCalledWith({
            where: { requestId_responderId: { requestId: REQUEST_ID, responderId: RESPONDER_ID } },
        });
        expect(prismaMock.referralResponse.delete).toHaveBeenCalledWith({ where: { id: 'resp-9' } });
        expect(prismaMock.referralRequest.update).toHaveBeenCalledWith({
            where: { id: REQUEST_ID },
            data: { responseCount: { decrement: 1 } },
        });
        expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
        expect(result).toBeUndefined();
    });

    it('rejects with 404 when the responder has no response on the request', async () => {
        prismaMock.referralResponse.findUnique.mockResolvedValue(null);

        await expect(deleteReferralResponse(RESPONDER_ID, REQUEST_ID)).rejects.toMatchObject({
            message: 'Response not found',
            statusCode: 404,
        });
        expect(prismaMock.referralResponse.delete).not.toHaveBeenCalled();
        expect(prismaMock.referralRequest.update).not.toHaveBeenCalled();
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });
});
