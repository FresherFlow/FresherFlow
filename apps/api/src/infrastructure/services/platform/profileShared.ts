/**
 * Types and helpers shared by the profile service modules extracted from
 * profile.service.ts.
 *
 * Nothing here may import from profile.service.ts: the facade re-exports
 * the service modules, so an import back would be a cycle.
 */

import prisma from '../../database/prisma';
import { EducationLevel, OpportunityCategory, WorkMode, Availability, ProfileVisibility } from '@prisma/client';
import { Profile, Gender, ReservationCategory } from '@fresherflow/types';
import { calculateCompletion } from '@fresherflow/utils';

export interface ProfileUpdateData {
    fullName?: string;
    firstName?: string;
    lastName?: string;
    headline?: string | null;
    about?: string | null;
    githubUrl?: string | null;
    linkedinUrl?: string | null;
    portfolioUrl?: string | null;
    avatarUrl?: string | null;
    githubPinnedRepos?: unknown | null;
    openToRecruiters?: boolean | null;
    expectedCtc?: number | null;
    resumeUrl?: string | null;
    willingToRelocate?: boolean | null;
    profilePublic?: boolean | null;
    visibility?: ProfileVisibility | null;
    educationLevel?: EducationLevel;
    tenthYear?: number;
    twelfthYear?: number;
    gradCourse?: string;
    gradSpecialization?: string;
    gradYear?: number;
    collegeId?: string | null;
    collegeName?: string | null;
    collegeState?: string | null;
    pgCourse?: string;
    pgSpecialization?: string;
    pgYear?: number;
    interestedIn?: OpportunityCategory[];
    currentCity?: string | null;
    preferredCities?: string[];
    workModes?: WorkMode[];
    availability?: Availability;
    skills?: string[];
    dob?: string | Date | null;
    gender?: Gender | null;
    category?: ReservationCategory | null;
    isPwBD?: boolean | null;
    isExServicemen?: boolean | null;
    homeState?: string | null;
}

export interface ProfilePreferencesData {
    interestedIn?: OpportunityCategory[];
    preferredCities?: string[];
    workModes?: WorkMode[];
}

export interface ProfileReadinessData {
    availability?: Availability;
    skills?: string[];
    expectedCtc?: number | null;
    resumeUrl?: string | null;
    willingToRelocate?: boolean | null;
}

export interface ProfileDemographicsData {
    dob?: string | null;
    gender?: Gender | null;
    category?: ReservationCategory | null;
    isPwBD?: boolean | null;
    isExServicemen?: boolean | null;
    homeState?: string | null;
}

export interface ReferralData {
    title?: string;
    company?: string;
    description?: string;
    contact?: string;
    companyUrl?: string;
    eligibleBatches?: string;
    [key: string]: unknown;
}

export async function hydrateProfileCompletion(userId: string, profile: Partial<Profile> | null) {
    if (!profile) return null;

    const calculatedCompletion = calculateCompletion(profile as unknown as Profile);
    if (profile.completionPercentage === calculatedCompletion) {
        return profile;
    }

    const updatedProfile = await prisma.profile.update({
        where: { userId },
        data: { completionPercentage: calculatedCompletion }
    });

    return updatedProfile;
}
