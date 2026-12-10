/**
 * Opportunity reads: the admin list (drafts, expired and removed rows
 * included) and eligibility-filtered, match-ranked lists for a user.
 *
 * Extracted verbatim from opportunity.service.ts (OpportunityService);
 * the OpportunityService facade there delegates to this class.
 */

import prisma, { Prisma, OpportunityStatus as DbOpportunityStatus, EducationLevel as DbEducationLevel, WorkMode as DbWorkMode } from '../../database/prisma';
import { OpportunityStatus, OpportunityCategory, RecruitmentMethod, Opportunity, Profile } from '@fresherflow/types';
import { calculateOpportunityMatch } from '@fresherflow/utils';

export class OpportunityReadsService {
    /**
     * Get all opportunities for admin (includes drafts, expired, removed)
     */
    static async getAllForAdmin(adminId?: string) {
        const where: Prisma.OpportunityWhereInput = {};

        if (adminId) {
            where.postedByUserId = adminId;
        }

        return await prisma.opportunity.findMany({
            where,
            include: {
                driveDetails: true,
                user: {
                    select: {
                        id: true,
                        fullName: true,
                        email: true,
                    },
                },
            },
            orderBy: {
                postedAt: 'desc',
            },
        });
    }

    /**
     * Get eligible opportunities for a user (with eligibility filtering)
     */
    static async getEligibleOpportunities(userId: string) {
        // Get user profile
        const profile = await prisma.profile.findUnique({
            where: { userId },
        });

        if (!profile) {
            throw new Error('Profile not found - complete profile setup first');
        }

        // Build dynamic filters based on profile preferences
        const andConditions: Prisma.OpportunityWhereInput[] = [
            { status: OpportunityStatus.PUBLISHED as unknown as DbOpportunityStatus },
            { deletedAt: null },
            {
                OR: [
                    { expiresAt: null },
                    { expiresAt: { gt: new Date() } },
                ],
            }
        ];

        // Hard Gate: Engineering/Degree Match
        andConditions.push({
            OR: [
                { allowedDegrees: { has: (profile.educationLevel as unknown) as DbEducationLevel } },
                { allowedDegrees: { isEmpty: true } }
            ]
        });

        // Hard Gate: Batch/Passout Year Match
        andConditions.push({
            OR: [
                { allowedPassoutYears: { has: (profile.gradYear as number) || 0 } },
                { allowedPassoutYears: { isEmpty: true } }
            ]
        });

        // Preference Filter: Opportunity Category
        if (profile.interestedIn && (profile.interestedIn as unknown[]).length > 0) {
            andConditions.push({
                category: { in: (profile.interestedIn as unknown) as OpportunityCategory[] }
            });
        }

        // Preference Filter: Work Mode
        if (profile.workModes && (profile.workModes as unknown[]).length > 0) {
            andConditions.push({
                OR: [
                    { workMode: { in: (profile.workModes as unknown) as DbWorkMode[] } },
                    { workMode: null }
                ]
            });
        }

        // Preference Filter: Locations
        if (profile.preferredCities && (profile.preferredCities as string[]).length > 0) {
            andConditions.push({
                OR: [
                    { locations: { hasSome: profile.preferredCities as string[] } },
                    { locations: { isEmpty: true } }
                ]
            });
        }

        const opportunities = await prisma.opportunity.findMany({
            where: {
                AND: andConditions
            },
            include: {
                driveDetails: true,
            },
            orderBy: {
                postedAt: 'desc',
            },
            take: 200, // SAFETY LIMIT: Prevent memory exhaustion on free tier
        });

        // Filter by eligibility
        const eligibleOpportunities = (opportunities as unknown as Opportunity[])
            .map((opp) => {
                const match = calculateOpportunityMatch(profile as unknown as Profile, opp);
                return {
                    ...opp,
                    eligible: match.isEligible,
                    matchScore: match.score,
                };
            })
            .filter((opp) => opp.eligible)
            .sort((a, b) => {
                // Walk-ins first
                if (a.recruitmentMethod === RecruitmentMethod.WALK_IN && b.recruitmentMethod !== RecruitmentMethod.WALK_IN) return -1;
                if (b.recruitmentMethod === RecruitmentMethod.WALK_IN && a.recruitmentMethod !== RecruitmentMethod.WALK_IN) return 1;

                // Then by match score
                const scoreA = (a as unknown as { matchScore: number }).matchScore;
                const scoreB = (b as unknown as { matchScore: number }).matchScore;
                return scoreB - scoreA;
            });

        return eligibleOpportunities;
    }
}
