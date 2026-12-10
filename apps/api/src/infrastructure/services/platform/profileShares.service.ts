/**
 * Crowdsourced opportunity shares (list + submit) extracted from
 * profile.service.ts. The facade in profile.service.ts re-exports these
 * and delegates ProfileService statics to them.
 */

import prisma from '../../database/prisma';
import { Prisma } from '@prisma/client';
import { areOpportunityUrlsEquivalent, generateSlug, getOpportunityUrlAliases, normalizeOpportunityUrl } from '@fresherflow/utils';
import { AppError } from '../../../middleware/errorHandler';
import TelegramService from '../alerts/telegram.service';
import type { ReferralData } from './profileShared';

export async function getShares(userId: string, page: number, limit: number): Promise<{
    shares: unknown[],
    resources: unknown[],
    stats: { totalShared: number, totalPublished: number, approvalRate: number },
    total: number,
    totalResources: number,
    hasMore: boolean
}> {
    // Fix: Bug 6 — mirror listRoomMembers clamping: page >= 1, limit 1..50,
    // so a negative page cannot produce a negative Prisma skip.
    const clampedPage = Math.max(page, 1);
    const clampedLimit = Math.min(Math.max(limit, 1), 50);
    const skip = (clampedPage - 1) * clampedLimit;

    const shares = await prisma.rawOpportunity.findMany({
        where: { createdByUserId: userId },
        include: {
            mappedOpportunity: {
                select: {
                    id: true,
                    title: true,
                    company: true,
                    status: true,
                    publishedAt: true,
                    expiredAt: true,
                    deletedAt: true,
                    deletionReason: true,
                    clicksCount: true,
                    savesCount: true,
                }
            }
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: clampedLimit,
    });

    const total = await prisma.rawOpportunity.count({ where: { createdByUserId: userId } });
    
    // Also fetch user's shared resources
    const resources = await prisma.resourceCollection.findMany({
        where: { addedByUserId: userId },
        include: {
            items: true
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: clampedLimit,
    });
    const totalResources = await prisma.resourceCollection.count({ where: { addedByUserId: userId } });

    const totalShared = total;
    const totalPublished = await prisma.opportunity.count({
        where: {
            rawIngestions: { some: { createdByUserId: userId } },
            status: 'PUBLISHED'
        }
    });

    return {
        shares,
        resources,
        stats: {
            totalShared,
            totalPublished,
            // Fix: Bug 6 — counts come from different joins, so published can
            // exceed shared; clamp the rate to 0..100.
            approvalRate: totalShared > 0
                ? Math.min(100, Math.max(0, Math.round((totalPublished / totalShared) * 100)))
                : 0
        },
        total,
        totalResources,
        hasMore: skip + shares.length < total || skip + resources.length < totalResources
    };
}

// Fix: Bug 5 — platform-id extraction identical to the query builders below.
function extractLinkedInJobId(link: string | null | undefined): string | null {
    return link?.match(/linkedin\.com\/jobs\/view\/(\d+)/)?.[1] ?? null;
}

function extractNaukriJobId(link: string | null | undefined): string | null {
    return link?.match(/naukri\.com\/job-listings-(\d+)/)?.[1] ?? null;
}

// Fix: Bug 5 — when the submitted URL carries a platform id and the candidate
// link carries an extractable one, only extracted-id equality counts: a
// candidate that merely contains the id digits in path/query is unrelated.
// Candidates without an extractable id (e.g. slug-decorated platform URLs)
// fall back to the existing URL-equivalence behaviour.
function isDuplicateCandidateLink(
    candidateLink: string | null | undefined,
    url: string,
    linkedinId: string | null,
    naukriId: string | null
): boolean {
    if (!candidateLink) return false;
    if (linkedinId) {
        const candidateId = extractLinkedInJobId(candidateLink);
        if (candidateId) return candidateId === linkedinId;
    }
    if (naukriId) {
        const candidateId = extractNaukriJobId(candidateLink);
        if (candidateId) return candidateId === naukriId;
    }
    return areOpportunityUrlsEquivalent(candidateLink, url);
}

export async function createShare(userId: string, data: { url?: string | null, referral?: ReferralData, rawUrl?: string | null }): Promise<unknown> {
    const { referral } = data;
    // Fix: Bug 1 — honour rawUrl when url is absent; explicit url wins.
    const rawUrl = data.url ?? data.rawUrl;
    const url = rawUrl ? normalizeOpportunityUrl(rawUrl) : null;

    if (url) {
        const aliases = getOpportunityUrlAliases(url);
        const searchConditions: Prisma.OpportunityWhereInput[] = [
            { sourceLink: { in: aliases } },
            { applyLink: { in: aliases } }
        ];

        const linkedinMatch = url.match(/linkedin\.com\/jobs\/view\/(\d+)/);
        if (linkedinMatch) {
            searchConditions.push({ sourceLink: { contains: linkedinMatch[1] } });
            searchConditions.push({ applyLink: { contains: linkedinMatch[1] } });
        }

        const naukriMatch = url.match(/naukri\.com\/job-listings-(\d+)/);
        if (naukriMatch) {
            searchConditions.push({ sourceLink: { contains: naukriMatch[1] } });
            searchConditions.push({ applyLink: { contains: naukriMatch[1] } });
        }

        // Fix: Bug 5 — ids extracted with the same regexes as the conditions
        // above; the contains prefilter stays, the post-filter decides.
        const linkedinId = linkedinMatch?.[1] ?? null;
        const naukriId = naukriMatch?.[1] ?? null;

        // Check for existing opportunity
        const existingOpCandidates = await prisma.opportunity.findMany({
            where: {
                OR: searchConditions,
                deletedAt: null
            },
            take: 25,
        });
        const existingOp = existingOpCandidates.find(candidate =>
            isDuplicateCandidateLink(candidate.sourceLink, url, linkedinId, naukriId) ||
            isDuplicateCandidateLink(candidate.applyLink, url, linkedinId, naukriId)
        );

        if (existingOp) {
            throw new AppError('This opportunity is already live on FresherFlow', 409);
        }

        // Check for existing raw contribution
        const existingRawCandidates = await prisma.rawOpportunity.findMany({
            where: {
                OR: searchConditions as Prisma.RawOpportunityWhereInput[]
            },
            take: 25,
        });
        const existingRaw = existingRawCandidates.find(candidate =>
            isDuplicateCandidateLink(candidate.sourceLink, url, linkedinId, naukriId) ||
            isDuplicateCandidateLink(candidate.applyLink, url, linkedinId, naukriId)
        );

        if (existingRaw) {
            throw new AppError('This link has already been submitted and is under review', 409);
        }
    }

    // Get or create crowdsourced ingestion source
    let ingestionSource = await prisma.ingestionSource.findFirst({
        where: { name: 'Crowdsourced Links' }
    });

    if (!ingestionSource) {
        try {
            ingestionSource = await prisma.ingestionSource.create({
                data: {
                    name: 'Crowdsourced Links',
                    sourceType: 'CUSTOM',
                    endpoint: 'Internal Submissions',
                    defaultCategory: 'EMPLOYMENT',
                }
            });
        } catch {
            ingestionSource = await prisma.ingestionSource.findFirst({
                where: { name: 'Crowdsourced Links' }
            });
        }
    }

    if (!ingestionSource) {
        throw new AppError('Could not resolve ingestion source', 500);
    }

    const rawCreateData: Prisma.RawOpportunityUncheckedCreateInput = {
        sourceId: ingestionSource.id as string,
        sourceLink: url,
        status: 'FETCHED',
        reasonFlags: referral ? ['USER_REFERRAL'] : ['USER_CONTRIBUTED'],
        createdByUserId: userId,
        rawPayload: {
            url: url,
            originalUrl: rawUrl,
            referral: referral,
            submittedAt: new Date().toISOString()
        } as Prisma.InputJsonObject
    };

    let share;
    // Resolved referral company (Bug 3): same fallback for the DRAFT and Telegram.
    let referralCompany: string | null = null;

    // If it's a referral, create a DRAFT Opportunity synchronously so it shows up in Admin Review Queue
    if (referral) {
        const title = referral.title || 'New Referral';
        const companyName = referral.company || 'Unknown Company';
        referralCompany = companyName;

        // Fix: Bug 2 — raw create, DRAFT create and link-back update run in one
        // transaction, so a mid-chain failure persists nothing instead of
        // orphaning a FETCHED raw row or an unlinked DRAFT.
        share = await prisma.$transaction(async (tx) => {
            const createdShare = await tx.rawOpportunity.create({ data: rawCreateData });

            // Fix: Bug 4 — shared generateSlug strips punctuation and never
            // emits trailing/double hyphens; the 6-char share-id suffix is
            // passed as the id so the pinned slug shape is unchanged.
            const uniqueSlug = generateSlug(title, companyName, createdShare.id.slice(-6));

            const opportunity = await tx.opportunity.create({
                data: {
                    slug: uniqueSlug,
                    title,
                    company: companyName,
                    category: 'EMPLOYMENT',
                    status: 'DRAFT',
                    description: referral.description || null,
                    applyLink: referral.contact || null,
                    sourceLink: referral.companyUrl || null,
                    postedByUserId: userId,
                    sharesCount: 1,
                    notesHighlights: referral.eligibleBatches ? `Eligible Batches: ${referral.eligibleBatches}` : null,
                }
            });

            await tx.rawOpportunity.update({
                where: { id: createdShare.id },
                data: {
                    status: 'DRAFT_CREATED',
                    mappedOpportunityId: opportunity.id
                }
            });

            return createdShare;
        });
    } else {
        share = await prisma.rawOpportunity.create({ data: rawCreateData });
    }

    // Notify via Telegram (async)
    if (url) {
        void TelegramService.notifyJobSubmission(url, `user:${userId}`);
    } else if (referral) {
        void TelegramService.notifyJobSubmission(`REFERRAL: ${referralCompany ?? 'Unknown Company'}`, `user:${userId}`);
    }

    return share;
}
