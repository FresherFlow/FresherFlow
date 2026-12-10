import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AlertKind, Opportunity } from '@fresherflow/database';
import type { Profile } from '@fresherflow/types';

/**
 * New-job alert eligibility gate
 * (src/infrastructure/services/alerts/notificationEligibility.ts).
 *
 * Before this suite: 0.00% lines (0/32), 0% branches, 0% functions. This is
 * the decision point for every new-job alert: preference off, the daily
 * per-user cap, follow-based relevance (company / tag / contributor), and
 * the strict profile-mode fallback with its minimum-relevance threshold.
 * A wrong branch either spams users past their cap or silently drops
 * alerts they asked for, and every skip is audit-logged via logDispatch.
 *
 * Seams (public interface only):
 * - the real notificationShared.logDispatch, observed at the mocked Prisma
 *   boundary (infrastructure/database/prisma -> alertDispatchLog.create);
 * - filterAndRankOpportunitiesForUser from @fresherflow/utils, replaced via
 *   the importOriginal spread pattern used by opportunity-search.test.ts so
 *   the utils env proxy (and the real daily-cap constant) stays intact.
 *
 * Expected values are independent literals (scores 100 / 50 / 49 / 77,
 * metadata stages), not recomputed from the implementation.
 *
 * Fix: an unconditional `relevanceReason = 'Profile match'` after the
 * followed/not-followed branches overwrote the branch reasons, so followed
 * users always got 'Profile match' in dispatch metadata. Removing it
 * restores company > tag > contributor precedence ('Following ...');
 * the profile path keeps its 'Profile match' default.
 */

const h = vi.hoisted(() => ({
    alertDispatchLogCreate: vi.fn(),
    rankOpportunities: vi.fn(),
}));

vi.mock('../infrastructure/database/prisma', () => {
    const prismaMock = {
        alertDispatchLog: { create: h.alertDispatchLogCreate },
    };
    return { default: prismaMock, prisma: prismaMock };
});

vi.mock('@fresherflow/database', async () => {
    const enums = await import('./helpers/dbEnums');
    return {
        ...enums,
        // dbEnums is generated from the schema and lags NEW_JOB; the
        // eligibility gate is only ever called with the new-job kind.
        AlertKind: {
            ...(enums as Record<string, unknown>).AlertKind,
            NEW_JOB: 'NEW_JOB',
            CAMPUS_DRIVE: 'CAMPUS_DRIVE',
            REGISTRATION_OPEN: 'REGISTRATION_OPEN',
        },
        prisma: { alertDispatchLog: { create: h.alertDispatchLogCreate } },
        redis: {},
    };
});

vi.mock('@fresherflow/utils', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@fresherflow/utils')>();
    return { ...actual, filterAndRankOpportunitiesForUser: h.rankOpportunities };
});

import { evaluateNewJobEligibility } from '../infrastructure/services/alerts/notificationEligibility';
import { MAX_NEW_JOB_ALERTS_PER_USER_PER_DAY } from '../infrastructure/services/alerts/notificationShared';

const ALERT_KIND = 'NEW_JOB' as unknown as AlertKind;
const ATTEMPTED_AT = new Date('2026-03-01T10:00:00.000Z');
const PROFILE = { id: 'profile-1', userId: 'user-1' } as unknown as Profile;

function opportunity(overrides: Record<string, unknown> = {}): Opportunity {
    return {
        id: 'opp-1',
        company: 'Acme',
        companyWebsite: 'https://acme.example',
        tags: ['backend', 'node'],
        postedByUserId: 'author-1',
        ...overrides,
    } as unknown as Opportunity;
}

interface EvalOverrides {
    user?: { id: string; profile: unknown; follows: unknown };
    opportunity?: Opportunity;
    enabled?: boolean;
    minRelevanceScore?: number;
    alreadySentToday?: number;
}

function evaluate(overrides: EvalOverrides = {}) {
    return evaluateNewJobEligibility({
        correlationId: 'corr-1',
        user: overrides.user ?? { id: 'user-1', profile: PROFILE, follows: [] },
        opportunity: overrides.opportunity ?? opportunity(),
        alertKind: ALERT_KIND,
        preference: {
            enabled: overrides.enabled ?? true,
            emailEnabled: true,
            minRelevanceScore: overrides.minRelevanceScore ?? 10,
        },
        alreadySentToday: overrides.alreadySentToday ?? 0,
        userAttemptedAt: ATTEMPTED_AT,
    });
}

function loggedSkips() {
    return h.alertDispatchLogCreate.mock.calls.map((call) => call[0].data);
}

beforeEach(() => {
    vi.clearAllMocks();
    h.alertDispatchLogCreate.mockResolvedValue({ id: 'log-1' });
    h.rankOpportunities.mockReturnValue([{ score: 80 }]);
});

describe('evaluateNewJobEligibility: preference and daily-cap gates', () => {
    it('rejects as disabled without ranking when the preference is off', async () => {
        await expect(evaluate({ enabled: false })).resolves.toEqual({
            eligible: false,
            reason: 'disabled',
        });
        expect(h.rankOpportunities).not.toHaveBeenCalled();
        expect(loggedSkips()).toEqual([
            expect.objectContaining({
                correlationId: 'corr-1',
                userId: 'user-1',
                opportunityId: 'opp-1',
                kind: 'NEW_JOB',
                status: 'SKIPPED',
                reason: 'PREFERENCE_DISABLED',
                metadata: { enabled: false },
                attemptedAt: ATTEMPTED_AT,
            }),
        ]);
    });

    it('checks disabled before the daily cap', async () => {
        await expect(
            evaluate({ enabled: false, alreadySentToday: MAX_NEW_JOB_ALERTS_PER_USER_PER_DAY + 5 })
        ).resolves.toEqual({ eligible: false, reason: 'disabled' });
        expect(loggedSkips()[0]?.reason).toBe('PREFERENCE_DISABLED');
    });

    it('rejects at exactly the daily cap with DAILY_CAP metadata', async () => {
        await expect(evaluate({ alreadySentToday: MAX_NEW_JOB_ALERTS_PER_USER_PER_DAY })).resolves.toEqual({
            eligible: false,
            reason: 'daily-cap',
        });
        expect(h.rankOpportunities).not.toHaveBeenCalled();
        expect(loggedSkips()).toEqual([
            expect.objectContaining({
                status: 'SKIPPED',
                reason: 'DAILY_CAP',
                metadata: {
                    alreadySentToday: MAX_NEW_JOB_ALERTS_PER_USER_PER_DAY,
                    dailyCap: MAX_NEW_JOB_ALERTS_PER_USER_PER_DAY,
                },
            }),
        ]);
    });

    it('checks the daily cap before follow-based relevance', async () => {
        await expect(
            evaluate({
                alreadySentToday: MAX_NEW_JOB_ALERTS_PER_USER_PER_DAY,
                user: {
                    id: 'user-1',
                    profile: null,
                    follows: [{ type: 'COMPANY', value: 'Acme' }],
                },
            })
        ).resolves.toEqual({ eligible: false, reason: 'daily-cap' });
    });

    it('proceeds one below the daily cap', async () => {
        h.rankOpportunities.mockReturnValue([{ score: 42 }]);
        await expect(
            evaluate({ alreadySentToday: MAX_NEW_JOB_ALERTS_PER_USER_PER_DAY - 1 })
        ).resolves.toEqual({ eligible: true, relevanceScore: 42, relevanceReason: 'Profile match' });
        expect(h.alertDispatchLogCreate).not.toHaveBeenCalled();
    });

    it('propagates a dispatch-log failure instead of swallowing it', async () => {
        const boom = new Error('alertDispatchLog unavailable');
        h.alertDispatchLogCreate.mockRejectedValue(boom);

        await expect(evaluate({ enabled: false })).rejects.toBe(boom);
    });
});

describe('evaluateNewJobEligibility: follow-based relevance', () => {
    it('is eligible with score 100 when the user follows the company name, without a profile ranking', async () => {
        await expect(
            evaluate({
                user: {
                    id: 'user-1',
                    profile: null,
                    follows: [{ type: 'COMPANY', value: 'Acme' }],
                },
            })
        ).resolves.toEqual({
            eligible: true,
            relevanceScore: 100,
            // Fix: was overwritten to 'Profile match' by the unconditional assignment after the branches.
            relevanceReason: 'Following Company',
        });
        expect(h.rankOpportunities).not.toHaveBeenCalled();
        expect(h.alertDispatchLogCreate).not.toHaveBeenCalled();
    });

    it('matches a followed company by companyWebsite when the company name differs', async () => {
        // Fix: followed-company reason must survive (company > tag > contributor).
        await expect(
            evaluate({
                opportunity: opportunity({ company: 'Acme Corp', companyWebsite: 'https://acme.example' }),
                user: {
                    id: 'user-1',
                    profile: null,
                    follows: [{ type: 'COMPANY', value: 'https://acme.example' }],
                },
            })
        ).resolves.toMatchObject({ eligible: true, relevanceScore: 100, relevanceReason: 'Following Company' });
        expect(h.rankOpportunities).not.toHaveBeenCalled();
    });

    it('does not match by website when companyWebsite is null, and falls through to the profile path', async () => {
        h.rankOpportunities.mockReturnValue([{ score: 63 }]);

        await expect(
            evaluate({
                opportunity: opportunity({ companyWebsite: null }),
                user: {
                    id: 'user-1',
                    profile: PROFILE,
                    follows: [{ type: 'COMPANY', value: 'https://acme.example' }],
                },
            })
        ).resolves.toEqual({ eligible: true, relevanceScore: 63, relevanceReason: 'Profile match' });
        expect(h.rankOpportunities).toHaveBeenCalledTimes(1);
    });

    it('is eligible with score 100 when the user follows any of the opportunity tags', async () => {
        // Fix: followed-tag reason must survive the removed overwrite.
        await expect(
            evaluate({
                user: {
                    id: 'user-1',
                    profile: null,
                    follows: [{ type: 'TAG', value: 'node' }],
                },
            })
        ).resolves.toMatchObject({ eligible: true, relevanceScore: 100, relevanceReason: 'Following Tag' });
        expect(h.rankOpportunities).not.toHaveBeenCalled();
    });

    it('is eligible with score 100 when the user follows the contributor who posted it', async () => {
        // Fix: followed-contributor reason must survive the removed overwrite.
        await expect(
            evaluate({
                user: {
                    id: 'user-1',
                    profile: null,
                    follows: [{ type: 'CONTRIBUTOR', value: 'author-1' }],
                },
            })
        ).resolves.toMatchObject({ eligible: true, relevanceScore: 100, relevanceReason: 'Following Contributor' });
        expect(h.rankOpportunities).not.toHaveBeenCalled();
    });

    it('ignores follows of unrecognised types and falls through to the profile path', async () => {
        h.rankOpportunities.mockReturnValue([{ score: 71 }]);

        await expect(
            evaluate({
                user: {
                    id: 'user-1',
                    profile: PROFILE,
                    follows: [{ type: 'LOCATION', value: 'Bangalore' }],
                },
            })
        ).resolves.toEqual({ eligible: true, relevanceScore: 71, relevanceReason: 'Profile match' });
        expect(h.rankOpportunities).toHaveBeenCalledTimes(1);
    });

    it('tolerates an opportunity with no tags when the user follows a tag', async () => {
        h.rankOpportunities.mockReturnValue([{ score: 77 }]);

        await expect(
            evaluate({
                opportunity: opportunity({ tags: undefined }),
                user: {
                    id: 'user-1',
                    profile: PROFILE,
                    follows: [{ type: 'TAG', value: 'backend' }],
                },
            })
        ).resolves.toEqual({ eligible: true, relevanceScore: 77, relevanceReason: 'Profile match' });
    });

    it('tolerates a null follows list', async () => {
        await expect(
            evaluate({ user: { id: 'user-1', profile: null, follows: null } })
        ).resolves.toEqual({ eligible: false, reason: 'not-eligible' });
        expect(loggedSkips()[0]?.metadata).toEqual({ stage: 'missing_profile' });
    });
});

describe('evaluateNewJobEligibility: strict profile path', () => {
    it('rejects a follow-less user with no profile (strict mode) and never ranks', async () => {
        await expect(evaluate({ user: { id: 'user-1', profile: null, follows: [] } })).resolves.toEqual({
            eligible: false,
            reason: 'not-eligible',
        });
        expect(h.rankOpportunities).not.toHaveBeenCalled();
        expect(loggedSkips()).toEqual([
            expect.objectContaining({
                status: 'SKIPPED',
                reason: 'NOT_ELIGIBLE',
                metadata: { stage: 'missing_profile' },
                attemptedAt: ATTEMPTED_AT,
            }),
        ]);
    });

    it('rejects when the profile ranking filters the opportunity out', async () => {
        h.rankOpportunities.mockReturnValue([]);

        await expect(evaluate()).resolves.toEqual({ eligible: false, reason: 'not-eligible' });
        expect(h.rankOpportunities).toHaveBeenCalledWith(
            [expect.objectContaining({ id: 'opp-1' })],
            PROFILE,
            'user-1'
        );
        expect(loggedSkips()[0]).toEqual(
            expect.objectContaining({
                reason: 'NOT_ELIGIBLE',
                metadata: { stage: 'eligibility_filter', source: 'profile' },
            })
        );
    });

    it('rejects below the minimum relevance score and logs both scores', async () => {
        h.rankOpportunities.mockReturnValue([{ score: 49 }]);

        await expect(evaluate({ minRelevanceScore: 50 })).resolves.toEqual({
            eligible: false,
            reason: 'not-eligible',
        });
        expect(loggedSkips()[0]?.metadata).toEqual({
            stage: 'min_relevance',
            relevanceScore: 49,
            minRelevanceScore: 50,
        });
    });

    it('is eligible at exactly the minimum relevance score', async () => {
        h.rankOpportunities.mockReturnValue([{ score: 50 }]);

        await expect(evaluate({ minRelevanceScore: 50 })).resolves.toEqual({
            eligible: true,
            relevanceScore: 50,
            relevanceReason: 'Profile match',
        });
        expect(h.alertDispatchLogCreate).not.toHaveBeenCalled();
    });

    it('passes the ranked score through above the minimum', async () => {
        h.rankOpportunities.mockReturnValue([{ score: 91 }]);

        await expect(evaluate({ minRelevanceScore: 50 })).resolves.toEqual({
            eligible: true,
            relevanceScore: 91,
            relevanceReason: 'Profile match',
        });
    });
});
