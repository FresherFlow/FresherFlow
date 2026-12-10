import prisma from '../../database/prisma';
import { AppError } from '../../../middleware/errorHandler';
import { NotificationType, ReferralRequestStatus } from '@fresherflow/database';
import type { Prisma } from '@prisma/client';
import { postUserSelect, toPostUser } from './fresherNeedsShared';

export async function listReferralFeed(params: {
    page: number;
    limit: number;
    company?: string;
    role?: string;
    city?: string;
}) {
    const { page, limit, company, role, city } = params;

    const where: Prisma.ReferralRequestWhereInput = {
        status: ReferralRequestStatus.OPEN,
        ...(company ? { company: { equals: company, mode: 'insensitive' } } : {}),
        ...(role ? { role: { contains: role, mode: 'insensitive' } } : {}),
        ...(city ? { city: { equals: city, mode: 'insensitive' } } : {}),
    };

    const [total, requests] = await Promise.all([
        prisma.referralRequest.count({ where }),
        prisma.referralRequest.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            skip: (page - 1) * limit,
            take: limit,
            select: {
                id: true,
                company: true,
                role: true,
                batch: true,
                city: true,
                note: true,
                responseCount: true,
                createdAt: true,
                author: { select: postUserSelect },
            },
        }),
    ]);

    return {
        posts: requests.map((r) => ({
            id: r.id,
            company: r.company,
            role: r.role,
            batch: r.batch,
            city: r.city,
            note: r.note,
            responseCount: r.responseCount,
            createdAt: r.createdAt.toISOString(),
            author: toPostUser(r.author),
        })),
        total,
        page,
        limit,
        hasMore: page * limit < total,
    };
}

// ============================================================================
// REFERRAL REQUEST BOARD
// ============================================================================

export async function listReferralRequests(params: {
    page: number;
    limit: number;
    company?: string;
    status?: ReferralRequestStatus;
    currentUserId?: string;
}) {
    const { page, limit, company, status, currentUserId } = params;

    const where: Prisma.ReferralRequestWhereInput = {
        ...(company ? { company: { equals: company, mode: 'insensitive' } } : {}),
        ...(status ? { status } : {}),
    };

    const [total, requests] = await Promise.all([
        prisma.referralRequest.count({ where }),
        prisma.referralRequest.findMany({
            where,
            orderBy: [{ status: 'asc' }, { createdAt: 'desc' }], // OPEN first
            skip: (page - 1) * limit,
            take: limit,
            include: {
                author: { select: postUserSelect },
                responses: {
                    orderBy: { createdAt: 'desc' },
                    include: { responder: { select: postUserSelect } },
                },
            },
        }),
    ]);

    return {
        requests: requests.map((r) => ({
            id: r.id,
            authorId: r.authorId,
            company: r.company,
            role: r.role,
            batch: r.batch,
            city: r.city,
            note: r.note,
            status: r.status,
            responseCount: r.responseCount,
            createdAt: r.createdAt.toISOString(),
            author: toPostUser(r.author),
            responses: r.responses.map((resp) => ({
                id: resp.id,
                message: resp.message,
                contactHandle: resp.contactHandle,
                createdAt: resp.createdAt.toISOString(),
                responder: toPostUser(resp.responder),
            })),
        })),
        total,
        page,
        limit,
        hasMore: page * limit < total,
    };
}

export async function createReferralRequest(
    authorId: string,
    input: { company: string; role?: string; batch?: number; city?: string; note?: string }
) {
    // Rate-ish guard: max 5 OPEN requests per user
    const openCount = await prisma.referralRequest.count({
        where: { authorId, status: ReferralRequestStatus.OPEN },
    });
    if (openCount >= 5) {
        throw new AppError('You already have 5 open referral requests. Close one before adding another.', 429);
    }

    return prisma.referralRequest.create({
        data: {
            authorId,
            company: input.company,
            role: input.role,
            batch: input.batch,
            city: input.city,
            note: input.note,
        },
        include: { author: { select: postUserSelect } },
    });
}

export async function closeReferralRequest(
    userId: string,
    requestId: string,
    status: ReferralRequestStatus
) {
    const request = await prisma.referralRequest.findUnique({ where: { id: requestId } });
    if (!request) throw new AppError('Referral request not found', 404);
    if (request.authorId !== userId) throw new AppError('Only the request author can update it', 403);

    return prisma.referralRequest.update({
        where: { id: requestId },
        data: { status },
    });
}

export async function respondToReferralRequest(
    responderId: string,
    requestId: string,
    input: { message?: string; contactHandle?: string }
) {
    const request = await prisma.referralRequest.findUnique({ where: { id: requestId } });
    if (!request) throw new AppError('Referral request not found', 404);
    if (request.authorId === responderId) {
        throw new AppError('You cannot respond to your own request', 400);
    }
    if (request.status !== ReferralRequestStatus.OPEN) {
        throw new AppError('This request is no longer open', 400);
    }

    // Upsert-then-increment double-counts edits: check first so responseCount
    // counts responders, not edits. New responses notify the request author
    // (COMMENT_REPLY + kind tag — schema is frozen, no dedicated type).
    const prior = await prisma.referralResponse.findUnique({
        where: { requestId_responderId: { requestId, responderId } },
        select: { id: true },
    });
    if (prior) {
        return prisma.referralResponse.update({
            where: { id: prior.id },
            data: { message: input.message, contactHandle: input.contactHandle },
        });
    }
    const [response] = await prisma.$transaction([
        prisma.referralResponse.upsert({
            where: { requestId_responderId: { requestId, responderId } },
            create: { requestId, responderId, message: input.message, contactHandle: input.contactHandle },
            update: { message: input.message, contactHandle: input.contactHandle },
        }),
        prisma.referralRequest.update({
            where: { id: requestId },
            data: { responseCount: { increment: 1 } },
        }),
        prisma.notification.create({
            data: {
                userId: request.authorId,
                type: NotificationType.REFERRAL_RESPONSE,
                actorId: responderId,
                payload: {
                    kind: 'REFERRAL_RESPONSE',
                    requestId,
                    company: request.company,
                },
            },
        }),
    ]);

    return response;
}

export async function deleteReferralResponse(responderId: string, requestId: string) {
    const response = await prisma.referralResponse.findUnique({
        where: { requestId_responderId: { requestId, responderId } },
    });
    if (!response) throw new AppError('Response not found', 404);

    await prisma.$transaction([
        prisma.referralResponse.delete({ where: { id: response.id } }),
        prisma.referralRequest.update({
            where: { id: requestId },
            data: { responseCount: { decrement: 1 } },
        }),
    ]);
}
