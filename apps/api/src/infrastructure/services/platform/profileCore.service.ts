/**
 * Core profile reads and writes (get/update/completion) extracted from
 * profile.service.ts. The facade in profile.service.ts re-exports these
 * and delegates ProfileService statics to them.
 */

import prisma from '../../database/prisma';
import { Profile, Gender, ReservationCategory } from '@fresherflow/types';
import { calculateCompletion, normalizeProfileEducation, normalizeSkills } from '@fresherflow/utils';
import { AppError } from '../../../middleware/errorHandler';
import { FirebaseDbService } from './firebaseDb.service';
import { deleteStaleProfileSnapshot } from './profilePublic.service';
import { hydrateProfileCompletion } from './profileShared';
import type { ProfileUpdateData, ProfilePreferencesData, ProfileReadinessData, ProfileDemographicsData } from './profileShared';

// Shared by updateProfile / updateEducation / updateDemographics so the
// acceptance rules and error messages cannot drift between updaters:
// undefined -> omitted, null or '' -> explicit clear (null), invalid
// date string -> 400 before any write.
function parseProfileDob(value: string | Date | null | undefined): Date | null | undefined {
    if (value === undefined) return undefined;
    if (value === null || value === '') return null;
    const parsedDob = new Date(value);
    if (isNaN(parsedDob.getTime())) {
        throw new AppError('Invalid date of birth format', 400);
    }
    return parsedDob;
}

type DemographicValidationFields = Pick<ProfileUpdateData, 'gender' | 'category' | 'isPwBD' | 'isExServicemen' | 'homeState'>;

function validateProfileDemographics(data: DemographicValidationFields): void {
    if (data.gender !== undefined && data.gender !== null && !Object.values(Gender).includes(data.gender)) {
        throw new AppError('Invalid gender value', 400);
    }
    if (data.category !== undefined && data.category !== null && !Object.values(ReservationCategory).includes(data.category)) {
        throw new AppError('Invalid category value', 400);
    }
    if (data.isPwBD !== undefined && data.isPwBD !== null && typeof data.isPwBD !== 'boolean') {
        throw new AppError('isPwBD must be a boolean', 400);
    }
    if (data.isExServicemen !== undefined && data.isExServicemen !== null && typeof data.isExServicemen !== 'boolean') {
        throw new AppError('isExServicemen must be a boolean', 400);
    }
    if (data.homeState !== undefined && data.homeState !== null && typeof data.homeState !== 'string') {
        throw new AppError('homeState must be a string', 400);
    }
}

export async function getProfile(userId: string): Promise<Profile> {
    const storedProfile = await prisma.profile.findUnique({
        where: { userId }
    });

    if (!storedProfile) {
        throw new AppError('Profile not found', 404);
    }

    const profile = await hydrateProfileCompletion(userId, storedProfile as unknown as Partial<Profile>);
    return profile as unknown as Profile;
}

export async function updateProfile(userId: string, data: ProfileUpdateData): Promise<{ profile: Profile, newCompletion: number }> {
    const { fullName, firstName, lastName, ...profileData } = data;

    const dob = parseProfileDob(profileData.dob);
    validateProfileDemographics(profileData);

    // Name is stored as separate first/last fields; fullName stays as the
    // composed display value for existing consumers. Legacy single-field
    // writers (web fullName) still work: their parts are derived here, at the
    // storage boundary, never in clients.
    // Fix: a whitespace-only fullName is blank after trim and counts as
    // not provided for name derivation, so the raw whitespace can never
    // reach the user row via the composed fallback. Explicit
    // firstName/lastName still win exactly as before.
    const trimmedFullName = fullName?.trim() ?? '';
    const usableFullName = trimmedFullName.length > 0 ? trimmedFullName : undefined;
    if (usableFullName || firstName !== undefined || lastName !== undefined) {
        const existing = await prisma.user.findUnique({
            where: { id: userId },
            select: { firstName: true, lastName: true },
        });
        let nextFirst = firstName ?? existing?.firstName ?? null;
        let nextLast = lastName ?? existing?.lastName ?? null;
        if (usableFullName && firstName === undefined && lastName === undefined) {
            const splitAt = trimmedFullName.indexOf(' ');
            nextFirst = splitAt > 0 ? trimmedFullName.slice(0, splitAt) : trimmedFullName || null;
            nextLast = splitAt > 0 ? trimmedFullName.slice(splitAt + 1).trim() || null : null;
        }
        const composed = [nextFirst, nextLast].filter(Boolean).join(' ').trim() || trimmedFullName || null;
        await prisma.user.update({
            where: { id: userId },
            data: { firstName: nextFirst, lastName: nextLast, fullName: composed },
        });
    }

    // Build non-destructive update payload (only set fields explicitly provided in input)
    const updateObject: Record<string, unknown> = {};

    if (profileData.headline !== undefined) updateObject.headline = profileData.headline;
    if (profileData.about !== undefined) updateObject.about = profileData.about;
    if (profileData.githubUrl !== undefined) updateObject.githubUrl = profileData.githubUrl;
    if (profileData.linkedinUrl !== undefined) updateObject.linkedinUrl = profileData.linkedinUrl;
    if (profileData.portfolioUrl !== undefined) updateObject.portfolioUrl = profileData.portfolioUrl;
    if (profileData.avatarUrl !== undefined) updateObject.avatarUrl = profileData.avatarUrl;
    if (profileData.githubPinnedRepos !== undefined) updateObject.githubPinnedRepos = profileData.githubPinnedRepos;
    if (profileData.openToRecruiters !== undefined) updateObject.openToRecruiters = profileData.openToRecruiters;
    if (profileData.expectedCtc !== undefined) updateObject.expectedCtc = profileData.expectedCtc;
    if (profileData.resumeUrl !== undefined) updateObject.resumeUrl = profileData.resumeUrl === '' ? null : profileData.resumeUrl;
    if (profileData.willingToRelocate !== undefined && profileData.willingToRelocate !== null) updateObject.willingToRelocate = profileData.willingToRelocate;
    if (profileData.profilePublic !== undefined) updateObject.profilePublic = profileData.profilePublic;
    if (profileData.visibility !== undefined && profileData.visibility !== null) updateObject.visibility = profileData.visibility;

    if (profileData.educationLevel !== undefined) updateObject.educationLevel = profileData.educationLevel;
    if (profileData.tenthYear !== undefined) updateObject.tenthYear = profileData.tenthYear;
    if (profileData.twelfthYear !== undefined) updateObject.twelfthYear = profileData.twelfthYear;

    if (profileData.gradCourse !== undefined || profileData.gradSpecialization !== undefined) {
        const normalizedGrad = normalizeProfileEducation(profileData.gradCourse, profileData.gradSpecialization);
        if (profileData.gradCourse !== undefined) updateObject.gradCourse = normalizedGrad.course || profileData.gradCourse;
        if (profileData.gradSpecialization !== undefined) updateObject.gradSpecialization = normalizedGrad.specialization || profileData.gradSpecialization;
    }

    if (profileData.gradYear !== undefined) updateObject.gradYear = profileData.gradYear;
    if (profileData.collegeId !== undefined) updateObject.collegeId = profileData.collegeId;
    if (profileData.collegeName !== undefined) updateObject.collegeName = profileData.collegeName;
    if (profileData.collegeState !== undefined) updateObject.collegeState = profileData.collegeState;

    if (profileData.pgCourse !== undefined || profileData.pgSpecialization !== undefined) {
        const normalizedPg = normalizeProfileEducation(profileData.pgCourse, profileData.pgSpecialization);
        if (profileData.pgCourse !== undefined) updateObject.pgCourse = normalizedPg.course || profileData.pgCourse;
        if (profileData.pgSpecialization !== undefined) updateObject.pgSpecialization = normalizedPg.specialization || profileData.pgSpecialization;
    }

    if (profileData.pgYear !== undefined) updateObject.pgYear = profileData.pgYear;

    if (profileData.interestedIn !== undefined) updateObject.interestedIn = profileData.interestedIn;
    if (profileData.currentCity !== undefined) {
        updateObject.currentCity = profileData.currentCity ? profileData.currentCity.trim() || null : null;
    }
    if (profileData.preferredCities !== undefined) updateObject.preferredCities = profileData.preferredCities;
    if (profileData.workModes !== undefined) updateObject.workModes = profileData.workModes;
    if (profileData.availability !== undefined) updateObject.availability = profileData.availability;

    if (profileData.skills !== undefined) {
        updateObject.skills = normalizeSkills(profileData.skills);
    }

    if (dob !== undefined) updateObject.dob = dob;
    if (profileData.gender !== undefined) updateObject.gender = profileData.gender;
    if (profileData.category !== undefined) updateObject.category = profileData.category;
    if (profileData.isPwBD !== undefined) updateObject.isPwBD = profileData.isPwBD;
    if (profileData.isExServicemen !== undefined) updateObject.isExServicemen = profileData.isExServicemen;
    if (profileData.homeState !== undefined) updateObject.homeState = profileData.homeState;

    // Update profile
    let profile = await prisma.profile.update({
        where: { userId },
        data: updateObject
    });

    // Fix: capture visibility from this write (the completion update
    // below returns a fresh row) so privatizing can clean up afterwards.
    const resultingVisibility = profile.visibility;

    // Recalculate completion percentage
    const newCompletion = calculateCompletion((profile as unknown) as Profile);
    profile = await prisma.profile.update({
        where: { userId },
        data: { completionPercentage: newCompletion }
    });

    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { firebase_uid: true, fullName: true, username: true }
    });

    // Fix: updates never push (publish-only), but a PRIVATE result must
    // delete the stale snapshot or it stays public on the CDN.
    // PUBLIC/UNLISTED keep it. Best-effort via the shared helper.
    if (resultingVisibility === 'PRIVATE') {
        await deleteStaleProfileSnapshot(user?.username);
    }

    if (user?.firebase_uid) {
        void FirebaseDbService.updateOnboardingRecord(user.firebase_uid, {
            fullName: user.fullName,
            profileCompleted: newCompletion === 100
        });
    }

    return {
        profile: profile as unknown as Profile,
        newCompletion
    };
}

export async function updateEducation(userId: string, data: ProfileUpdateData): Promise<{ profile: Profile, newCompletion: number }> {
    const {
        educationLevel,
        tenthYear,
        twelfthYear,
        gradCourse, gradSpecialization, gradYear,
        pgCourse, pgSpecialization, pgYear,
        dob, gender, category, isPwBD, isExServicemen, homeState
    } = data;
    const parsedDob = parseProfileDob(dob);
    validateProfileDemographics(data);
    const eduUpdate: Record<string, unknown> = {};

    if (educationLevel !== undefined) eduUpdate.educationLevel = educationLevel;
    if (tenthYear !== undefined) eduUpdate.tenthYear = tenthYear;
    if (twelfthYear !== undefined) eduUpdate.twelfthYear = twelfthYear;

    if (gradCourse !== undefined || gradSpecialization !== undefined) {
        const normalizedGrad = normalizeProfileEducation(gradCourse, gradSpecialization);
        if (gradCourse !== undefined) eduUpdate.gradCourse = normalizedGrad.course || gradCourse;
        if (gradSpecialization !== undefined) eduUpdate.gradSpecialization = normalizedGrad.specialization || gradSpecialization;
    }

    if (gradYear !== undefined) eduUpdate.gradYear = gradYear;

    if (pgCourse !== undefined || pgSpecialization !== undefined) {
        const normalizedPg = normalizeProfileEducation(pgCourse, pgSpecialization);
        if (pgCourse !== undefined) eduUpdate.pgCourse = normalizedPg.course || pgCourse;
        if (pgSpecialization !== undefined) eduUpdate.pgSpecialization = normalizedPg.specialization || pgSpecialization;
    }

    if (pgYear !== undefined) eduUpdate.pgYear = pgYear;
    if (parsedDob !== undefined) eduUpdate.dob = parsedDob;
    if (gender !== undefined) eduUpdate.gender = gender;
    if (category !== undefined) eduUpdate.category = category;
    if (isPwBD !== undefined) eduUpdate.isPwBD = isPwBD;
    if (isExServicemen !== undefined) eduUpdate.isExServicemen = isExServicemen;
    if (homeState !== undefined) eduUpdate.homeState = homeState;

    // Update profile
    let profile = await prisma.profile.update({
        where: { userId },
        data: eduUpdate
    });

    // Recalculate completion percentage
    const newCompletion = calculateCompletion((profile as unknown) as Profile);
    profile = await prisma.profile.update({
        where: { userId },
        data: { completionPercentage: newCompletion }
    });

    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { firebase_uid: true, fullName: true }
    });

    if (user?.firebase_uid) {
        void FirebaseDbService.updateOnboardingRecord(user.firebase_uid, {
            fullName: user.fullName,
            profileCompleted: newCompletion === 100
        });
    }

    return {
        profile: profile as unknown as Profile,
        newCompletion
    };
}

export async function updatePreferences(userId: string, data: ProfilePreferencesData): Promise<{ profile: Profile, newCompletion: number }> {
    const { interestedIn, preferredCities, workModes } = data;

    // Validate max 5 cities
    if (preferredCities && preferredCities.length > 5) {
        throw new AppError('Maximum 5 cities allowed', 400);
    }

    let profile = await prisma.profile.update({
        where: { userId },
        data: {
            interestedIn: interestedIn,
            preferredCities,
            workModes: workModes
        }
    });

    // Recalculate completion
    const newCompletion = calculateCompletion((profile as unknown) as Profile);
    profile = await prisma.profile.update({
        where: { userId },
        data: { completionPercentage: newCompletion }
    });

    return {
        profile: profile as unknown as Profile,
        newCompletion
    };
}

export async function updateReadiness(userId: string, data: ProfileReadinessData): Promise<{ profile: Profile, newCompletion: number }> {
    const { availability, skills, expectedCtc, resumeUrl, willingToRelocate } = data;
    const normSkills = normalizeSkills(skills);

    let profile = await prisma.profile.update({
        where: { userId },
        data: {
            availability: availability,
            skills: normSkills,
            ...(expectedCtc !== undefined && { expectedCtc }),
            // Fix: mirror updateProfile exactly ('' -> null, anything else kept).
            ...(resumeUrl !== undefined && { resumeUrl: resumeUrl === '' ? null : resumeUrl }),
            ...(willingToRelocate !== undefined && willingToRelocate !== null && { willingToRelocate })
        }
    });

    // Recalculate completion
    const newCompletion = calculateCompletion((profile as unknown) as Profile);
    profile = await prisma.profile.update({
        where: { userId },
        data: { completionPercentage: newCompletion }
    });

    return {
        profile: profile as unknown as Profile,
        newCompletion
    };
}

export async function updateDemographics(userId: string, data: ProfileDemographicsData): Promise<{ profile: Profile, newCompletion: number }> {
    const { dob, gender, category, isPwBD, isExServicemen, homeState } = data;
    const parsedDob = parseProfileDob(dob);
    validateProfileDemographics(data);

    let profile = await prisma.profile.update({
        where: { userId },
        data: {
            ...(parsedDob !== undefined && { dob: parsedDob }),
            ...(gender !== undefined && { gender }),
            ...(category !== undefined && { category }),
            ...(isPwBD !== undefined && isPwBD !== null && { isPwBD }),
            ...(isExServicemen !== undefined && isExServicemen !== null && { isExServicemen }),
            ...(homeState !== undefined && { homeState })
        }
    });

    // Recalculate completion
    const newCompletion = calculateCompletion((profile as unknown) as Profile);
    profile = await prisma.profile.update({
        where: { userId },
        data: { completionPercentage: newCompletion }
    });

    return {
        profile: profile as unknown as Profile,
        newCompletion
    };
}

export async function getCompletion(userId: string): Promise<{ completionPercentage: number, isComplete: boolean }> {
    const profile = await prisma.profile.findUnique({
        where: { userId }
    });

    if (!profile) {
        throw new AppError('Profile not found', 404);
    }

    return {
        completionPercentage: profile.completionPercentage,
        isComplete: profile.completionPercentage === 100
    };
}
