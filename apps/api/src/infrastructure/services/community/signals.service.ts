import prisma from '../../database/prisma';
import { logger } from '@fresherflow/utils';
import { JobSignalType, ReportReason, ReportStatus } from '@fresherflow/database';
import { resolveOpportunity, type CommunityViewer } from './shared';

// ========================================
// Signals (P0.4)
// ========================================

const SIGNAL_TYPES: JobSignalType[] = [
    JobSignalType.APPLIED,
    JobSignalType.INTERVIEWED,
    JobSignalType.OFFER,
    JobSignalType.CLOSED,
    JobSignalType.HELPFUL,
    JobSignalType.INCORRECT,
];

async function buildSignalState(opportunityId: string, userId?: string | null) {
    const grouped = await prisma.jobSignal.groupBy({
        by: ['signalType'],
        where: { opportunityId },
        _count: { _all: true },
    });

    const summary: Record<string, number> = {};
    for (const type of SIGNAL_TYPES) summary[type] = 0;
    for (const group of grouped) summary[group.signalType] = group._count._all;

    let mySignals: string[] = [];
    if (userId) {
        const rows = await prisma.jobSignal.findMany({
            where: { opportunityId, userId },
            select: { signalType: true },
        });
        mySignals = rows.map((row) => row.signalType);
    }

    return { summary, mySignals };
}

export async function getSignals(slugOrId: string, viewer: CommunityViewer = {}) {
    const opportunity = await resolveOpportunity(slugOrId);
    return buildSignalState(opportunity.id, viewer.userId);
}

/**
 * Signals that mean "this listing is wrong", not "this happened to me".
 *
 * APPLIED/INTERVIEWED/OFFER/HELPFUL are the member's own history. CLOSED and
 * INCORRECT are complaints about the listing, and a complaint that only lands in
 * a counter is a complaint no moderator ever reads — so they raise a report.
 */
const SIGNAL_MODERATION_REASON: Partial<Record<JobSignalType, ReportReason>> = {
    [JobSignalType.INCORRECT]: ReportReason.INACCURATE,
    [JobSignalType.CLOSED]: ReportReason.EXPIRED,
};

/**
 * Raise (or reuse) the OPEN moderation report behind a complaint signal.
 *
 * Deduped per opportunity + reason while a report is still OPEN: ten members
 * flagging one dead listing is a single queue item, not ten. A report a
 * moderator already resolved or dismissed does not block a later flag, because
 * the job may legitimately have gone stale again.
 */
async function raiseSignalModerationReport(input: {
    opportunityId: string;
    reporterId: string;
    signalType: JobSignalType;
}) {
    const reason = SIGNAL_MODERATION_REASON[input.signalType];
    if (!reason) return;

    const existing = await prisma.report.findFirst({
        where: { opportunityId: input.opportunityId, reason, status: ReportStatus.OPEN },
        select: { id: true },
    });
    if (existing) return;

    await prisma.report.create({
        data: {
            reporterId: input.reporterId,
            opportunityId: input.opportunityId,
            reason,
            message: `Auto-raised: a member flagged this listing as ${input.signalType}.`,
            status: ReportStatus.OPEN,
        },
        select: { id: true },
    });
}

export async function toggleSignal(input: { slugOrId: string; userId: string; signalType: JobSignalType }) {
    const opportunity = await resolveOpportunity(input.slugOrId);

    const existing = await prisma.jobSignal.findUnique({
        where: {
            opportunityId_userId_signalType: {
                opportunityId: opportunity.id,
                userId: input.userId,
                signalType: input.signalType,
            },
        },
        select: { id: true },
    });

    if (existing) {
        await prisma.jobSignal.delete({ where: { id: existing.id } });
    } else {
        await prisma.jobSignal.create({
            data: {
                opportunityId: opportunity.id,
                userId: input.userId,
                signalType: input.signalType,
            },
        });

        // The toggle the member asked for is already committed; a moderation
        // write that fails must not turn their action into an error.
        try {
            await raiseSignalModerationReport({
                opportunityId: opportunity.id,
                reporterId: input.userId,
                signalType: input.signalType,
            });
        } catch (error) {
            logger.error('[community] Failed to auto-raise a report for a complaint signal', {
                opportunityId: opportunity.id,
                signalType: input.signalType,
                error,
            });
        }
    }

    return buildSignalState(opportunity.id, input.userId);
}
