/**
 * Per-user eligibility for new-job alerts: preference, daily cap, and
 * follow/profile relevance. Extracted verbatim from
 * notification.service.ts; the SKIPPED dispatch logging for each outcome
 * stays here so the dispatch loop only owns orchestration and counters.
 */

import { AlertDispatchReason, AlertDispatchStatus, AlertKind, UserFollow } from '@fresherflow/database';
import { Opportunity, Profile } from '@fresherflow/types';
import { filterAndRankOpportunitiesForUser } from '@fresherflow/utils';
import { logDispatch, MAX_NEW_JOB_ALERTS_PER_USER_PER_DAY } from './notificationShared';
import type { NewJobAlertPreference } from './notificationShared';

export interface NewJobEligibilityUser {
    id: string;
    profile: unknown;
    follows: unknown;
}

export type NewJobEligibilityResult =
    | { eligible: true; relevanceScore: number; relevanceReason: string }
    | { eligible: false; reason: 'disabled' | 'daily-cap' | 'not-eligible' };

export async function evaluateNewJobEligibility(params: {
    correlationId: string;
    user: NewJobEligibilityUser;
    opportunity: Opportunity;
    alertKind: AlertKind;
    preference: NewJobAlertPreference;
    alreadySentToday: number;
    userAttemptedAt: Date;
}): Promise<NewJobEligibilityResult> {
    const { correlationId, user, opportunity, alertKind, preference, alreadySentToday, userAttemptedAt } = params;

    if (!preference.enabled) {
        await logDispatch({
            correlationId,
            userId: user.id,
            opportunityId: opportunity.id,
            kind: alertKind,
            status: AlertDispatchStatus.SKIPPED,
            reason: AlertDispatchReason.PREFERENCE_DISABLED,
            metadata: { enabled: preference.enabled },
            attemptedAt: userAttemptedAt,
        });
        return { eligible: false, reason: 'disabled' };
    }

    if (alreadySentToday >= MAX_NEW_JOB_ALERTS_PER_USER_PER_DAY) {
        await logDispatch({
            correlationId,
            userId: user.id,
            opportunityId: opportunity.id,
            kind: alertKind,
            status: AlertDispatchStatus.SKIPPED,
            reason: AlertDispatchReason.DAILY_CAP,
            metadata: { alreadySentToday, dailyCap: MAX_NEW_JOB_ALERTS_PER_USER_PER_DAY },
            attemptedAt: userAttemptedAt,
        });
        return { eligible: false, reason: 'daily-cap' };
    }

    let relevanceScore: number | null = null;
    let relevanceReason = 'Profile match';

    const followedCompanies = (user.follows as UserFollow[] || []).filter((f: UserFollow) => f.type === 'COMPANY').map((f: UserFollow) => f.value);
    const followedTags = (user.follows as UserFollow[] || []).filter((f: UserFollow) => f.type === 'TAG').map((f: UserFollow) => f.value);
    const followedContributors = (user.follows as UserFollow[] || []).filter((f: UserFollow) => f.type === 'CONTRIBUTOR').map((f: UserFollow) => f.value);

    const followsCompany = followedCompanies.includes(opportunity.company) ||
        (opportunity.companyWebsite ? followedCompanies.includes(opportunity.companyWebsite) : false);
    const followsTag = opportunity.tags?.some(tag => followedTags.includes(tag));
    const followsContributor = followedContributors.includes(opportunity.postedByUserId);

    const isFollowed = followsCompany || followsTag || followsContributor;

    if (isFollowed) {
        relevanceScore = 100;
        relevanceReason = followsCompany ? 'Following Company' : followsTag ? 'Following Tag' : 'Following Contributor';
    } else {
        // Strict mode: no profile => no job alerts.
        if (!user.profile) {
            await logDispatch({
                correlationId,
                userId: user.id,
                opportunityId: opportunity.id,
                kind: alertKind,
                status: AlertDispatchStatus.SKIPPED,
                reason: AlertDispatchReason.NOT_ELIGIBLE,
                metadata: { stage: 'missing_profile' },
                attemptedAt: userAttemptedAt,
            });
            return { eligible: false, reason: 'not-eligible' };
        }

        const ranked = filterAndRankOpportunitiesForUser(
            [opportunity as unknown as Opportunity],
            user.profile as unknown as Profile,
            user.id
        );
        if (ranked.length === 0) {
            await logDispatch({
                correlationId,
                userId: user.id,
                opportunityId: opportunity.id,
                kind: alertKind,
                status: AlertDispatchStatus.SKIPPED,
                reason: AlertDispatchReason.NOT_ELIGIBLE,
                metadata: { stage: 'eligibility_filter', source: 'profile' },
                attemptedAt: userAttemptedAt,
            });
            return { eligible: false, reason: 'not-eligible' };
        }

        relevanceScore = ranked[0].score;
        if (relevanceScore < preference.minRelevanceScore) {
            await logDispatch({
                correlationId,
                userId: user.id,
                opportunityId: opportunity.id,
                kind: alertKind,
                status: AlertDispatchStatus.SKIPPED,
                reason: AlertDispatchReason.NOT_ELIGIBLE,
                metadata: { stage: 'min_relevance', relevanceScore, minRelevanceScore: preference.minRelevanceScore },
                attemptedAt: userAttemptedAt,
            });
            return { eligible: false, reason: 'not-eligible' };
        }
    }

    return { eligible: true, relevanceScore: relevanceScore as number, relevanceReason };
}