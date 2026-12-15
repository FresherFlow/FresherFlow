
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Core profile slice of profileCore.service.ts
 * (getProfile / updateProfile / updateEducation / updatePreferences /
 * updateReadiness / updateDemographics / getCompletion).
 *
 * Before this suite the file sat at 0% line coverage (136/136 lines
 * uncovered in coverage-summary.json), the lowest feasible non-route
 * module in apps/api. The highest-risk branches are the updateProfile
 * validators that must reject before any write, the legacy fullName ->
 * first/last derivation at the storage boundary, the non-destructive
 * payload building (only explicitly-provided fields are written, with
 * '' resumeUrl / blank currentCity normalised to null), and the
 * two-step completion recalculation plus fire-and-forget Firebase
 * onboarding sync.
 *
 * Seam: the public exports observed at the mocked Prisma boundary
 * (infrastructure/database/prisma) and the mocked FirebaseDbService
 * boundary, exactly as in rooms-membership.test.ts. calculateCompletion,
 * normalizeSkills and normalizeProfileEducation from @fresherflow/utils
 * run for real; every expected completion / normalised value below is
 * an independent literal worked out from the documented contracts
 * (education 25+15, preferences 40, readiness 20; skills lower-cased
 * and de-duplicated; known course tokens mapped to canonical names).
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        profile: {
            findUnique: vi.fn(),
            update: vi.fn(),
        },
        user: {
            findUnique: vi.fn(),
            update: vi.fn(),
        },
    };
    const updateOnboardingRecord = vi.fn();
    const uploadToR2 = vi.fn();
    const deleteFromR2 = vi.fn();
    const loggerWarn = vi.fn();
    return { prismaMock, updateOnboardingRecord, uploadToR2, deleteFromR2, loggerWarn };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
    prisma: h.prismaMock,
}));

vi.mock('../infrastructure/services/platform/firebaseDb.service', () => ({
    FirebaseDbService: {
        updateOnboardingRecord: h.updateOnboardingRecord,
    },
}));

// Fix: updateProfile now deletes the stale public snapshot when the
// resulting visibility is PRIVATE — mock the same StorageService and
// logger boundaries as profile-public.test.ts.
vi.mock('../infrastructure/services/platform/storage.service', () => ({
    StorageService: {
        uploadToR2: h.uploadToR2,
        deleteFromR2: h.deleteFromR2,
    },
}));

vi.mock('@fresherflow/utils', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@fresherflow/utils')>();
    return { ...actual, logger: { ...actual.logger, warn: h.loggerWarn } };
});

import {
    getCompletion,
    getProfile,
    updateDemographics,
    updateEducation,
    updatePreferences,
    updateProfile,
    updateReadiness,
} from '../infrastructure/services/platform/profileCore.service';
import type { ProfileDemographicsData, ProfileUpdateData } from '../infrastructure/services/platform/profileShared';

const { prismaMock } = h;

const USER_ID = 'user-1';

// Education-complete profile: 25 (graduation) + 15 (secondary) = 40.
const EDU_PROFILE = {
    userId: USER_ID,
    completionPercentage: 0,
    educationLevel: 'DEGREE',
    gradCourse: 'B.Tech / B.E.',
    gradSpecialization: 'Computer Science',
    gradYear: 2026,
    tenthYear: 2020,
    twelfthYear: 2022,
};

// Fully complete profile: 40 above + 40 preferences + 20 readiness = 100.
const COMPLETE_PROFILE = {
    ...EDU_PROFILE,
    interestedIn: ['EMPLOYMENT'],
    preferredCities: ['Bengaluru'],
    workModes: ['REMOTE'],
    availability: 'IMMEDIATE',
    skills: ['React'],
};

let profileFixture: Record<string, unknown>;
let nameUser: Record<string, unknown> | null;
let firebaseUser: Record<string, unknown> | null;

function firstUpdateData(): Record<string, unknown> {
    return prismaMock.profile.update.mock.calls[0]?.[0]?.data ?? {};
}

beforeEach(() => {
    vi.clearAllMocks();
    profileFixture = { ...EDU_PROFILE };
    nameUser = { firstName: 'Existing', lastName: 'Person' };
    firebaseUser = { firebase_uid: 'fb-uid-1', fullName: 'Existing Person' };

    prismaMock.profile.findUnique.mockResolvedValue({ ...EDU_PROFILE });
    prismaMock.profile.update.mockImplementation(async (args: { data?: Record<string, unknown> }) => {
        const data = args.data ?? {};
        return { ...profileFixture, ...data };
    });
    prismaMock.user.findUnique.mockImplementation(async (args: { select?: Record<string, unknown> }) => {
        if (args.select && 'firebase_uid' in args.select) return firebaseUser;
        return nameUser;
    });
    prismaMock.user.update.mockResolvedValue({ id: USER_ID });
    h.updateOnboardingRecord.mockResolvedValue(undefined);
    h.uploadToR2.mockResolvedValue(undefined);
    h.deleteFromR2.mockResolvedValue(undefined);
});

describe('getProfile', () => {
    it('throws 404 when no profile row exists and writes nothing', async () => {
        prismaMock.profile.findUnique.mockResolvedValue(null);

        await expect(getProfile(USER_ID)).rejects.toMatchObject({
            message: 'Profile not found',
            statusCode: 404,
        });
        expect(prismaMock.profile.update).not.toHaveBeenCalled();
    });

    it('returns the stored profile untouched when its completion already matches the calculation', async () => {
        const stored = { ...EDU_PROFILE, completionPercentage: 40 };
        prismaMock.profile.findUnique.mockResolvedValue(stored);

        await expect(getProfile(USER_ID)).resolves.toEqual(stored);
        expect(prismaMock.profile.update).not.toHaveBeenCalled();
    });

    it('recalculates and persists completion 40 when the stored 0 is stale', async () => {
        await expect(getProfile(USER_ID)).resolves.toMatchObject({ completionPercentage: 40 });

        expect(prismaMock.profile.update).toHaveBeenCalledTimes(1);
        expect(prismaMock.profile.update).toHaveBeenCalledWith({
            where: { userId: USER_ID },
            data: { completionPercentage: 40 },
        });
    });
});

describe('getCompletion', () => {
    it('throws 404 when no profile row exists', async () => {
        prismaMock.profile.findUnique.mockResolvedValue(null);

        await expect(getCompletion(USER_ID)).rejects.toMatchObject({
            message: 'Profile not found',
            statusCode: 404,
        });
    });

    it('reports isComplete true only at exactly 100', async () => {
        prismaMock.profile.findUnique.mockResolvedValue({ ...EDU_PROFILE, completionPercentage: 100 });
        await expect(getCompletion(USER_ID)).resolves.toEqual({ completionPercentage: 100, isComplete: true });

        prismaMock.profile.findUnique.mockResolvedValue({ ...EDU_PROFILE, completionPercentage: 40 });
        await expect(getCompletion(USER_ID)).resolves.toEqual({ completionPercentage: 40, isComplete: false });
    });
});

describe('updateProfile validation', () => {
    it.each([
        ['invalid date of birth', { dob: 'not-a-date' }, 'Invalid date of birth format'],
        ['invalid gender', { gender: 'ALIEN' }, 'Invalid gender value'],
        ['invalid category', { category: 'ROYALTY' }, 'Invalid category value'],
        ['non-boolean isPwBD', { isPwBD: 'yes' }, 'isPwBD must be a boolean'],
        ['non-boolean isExServicemen', { isExServicemen: 1 }, 'isExServicemen must be a boolean'],
        ['non-string homeState', { homeState: 42 }, 'homeState must be a string'],
    ])('rejects %s with 400 before any write', async (_label, data, message) => {
        await expect(updateProfile(USER_ID, data as unknown as ProfileUpdateData)).rejects.toMatchObject({
            message,
            statusCode: 400,
        });
        expect(prismaMock.profile.update).not.toHaveBeenCalled();
        expect(prismaMock.user.update).not.toHaveBeenCalled();
    });

    it('accepts null gender/category/isPwBD/isExServicemen/homeState as explicit clears', async () => {
        await updateProfile(USER_ID, {
            gender: null,
            category: null,
            isPwBD: null,
            isExServicemen: null,
            homeState: null,
        });

        expect(firstUpdateData()).toEqual({
            gender: null,
            category: null,
            isPwBD: null,
            isExServicemen: null,
            homeState: null,
        });
    });
});

describe('updateProfile payload building', () => {
    it('writes an empty payload when nothing is provided and still recalculates completion', async () => {
        const result = await updateProfile(USER_ID, {});

        expect(firstUpdateData()).toEqual({});
        expect(result.newCompletion).toBe(40);
        expect(prismaMock.profile.update).toHaveBeenCalledTimes(2);
        expect(prismaMock.profile.update).toHaveBeenLastCalledWith({
            where: { userId: USER_ID },
            data: { completionPercentage: 40 },
        });
        expect(result.profile).toMatchObject({ completionPercentage: 40 });
        // No name fields -> no name lookup/update, only the Firebase lookup.
        expect(prismaMock.user.update).not.toHaveBeenCalled();
        expect(prismaMock.user.findUnique).toHaveBeenCalledTimes(1);
    });

    it('passes through only the provided scalar fields, including false and null values', async () => {
        await updateProfile(USER_ID, {
            headline: 'Backend fresher',
            about: null,
            githubUrl: 'https://github.com/ada',
            portfolioUrl: 'https://ada.dev',
            openToRecruiters: false,
            expectedCtc: 900000,
            profilePublic: false,
            visibility: 'PRIVATE',
            educationLevel: 'DEGREE',
            tenthYear: 2020,
            twelfthYear: 2022,
            gradYear: 2026,
            collegeId: 'college-1',
            collegeName: 'Institute of Tech',
            collegeState: 'Karnataka',
            pgYear: 2028,
            interestedIn: ['EMPLOYMENT'],
            preferredCities: ['Bengaluru'],
            workModes: ['REMOTE'],
            availability: 'IMMEDIATE',
            gender: 'FEMALE',
            category: 'OBC',
            isPwBD: false,
            isExServicemen: true,
            homeState: 'Karnataka',
        });

        expect(firstUpdateData()).toEqual({
            headline: 'Backend fresher',
            about: null,
            githubUrl: 'https://github.com/ada',
            portfolioUrl: 'https://ada.dev',
            openToRecruiters: false,
            expectedCtc: 900000,
            profilePublic: false,
            visibility: 'PRIVATE',
            educationLevel: 'DEGREE',
            tenthYear: 2020,
            twelfthYear: 2022,
            gradYear: 2026,
            collegeId: 'college-1',
            collegeName: 'Institute of Tech',
            collegeState: 'Karnataka',
            pgYear: 2028,
            interestedIn: ['EMPLOYMENT'],
            preferredCities: ['Bengaluru'],
            workModes: ['REMOTE'],
            availability: 'IMMEDIATE',
            gender: 'FEMALE',
            category: 'OBC',
            isPwBD: false,
            isExServicemen: true,
            homeState: 'Karnataka',
        });
    });

    it('omits willingToRelocate and visibility when they are null', async () => {
        await updateProfile(USER_ID, { willingToRelocate: null, visibility: null });

        expect(firstUpdateData()).toEqual({});
        expect(firstUpdateData()).not.toHaveProperty('willingToRelocate');
        expect(firstUpdateData()).not.toHaveProperty('visibility');
    });

    it('converts an empty resumeUrl to null and keeps a real URL as-is', async () => {
        await updateProfile(USER_ID, { resumeUrl: '' });
        expect(firstUpdateData()).toEqual({ resumeUrl: null });

        vi.clearAllMocks();
        prismaMock.profile.update.mockImplementation(async (args: { data?: Record<string, unknown> }) => ({
            ...profileFixture,
            ...(args.data ?? {}),
        }));
        await updateProfile(USER_ID, { resumeUrl: 'https://cdn.example.com/ada.pdf' });
        expect(firstUpdateData()).toEqual({ resumeUrl: 'https://cdn.example.com/ada.pdf' });
    });

    it('converts dob null and empty string to null, and a valid date string to a Date', async () => {
        await updateProfile(USER_ID, { dob: null });
        expect(firstUpdateData()).toEqual({ dob: null });

        await updateProfile(USER_ID, { dob: '' });
        expect(prismaMock.profile.update.mock.calls[2]?.[0]?.data).toEqual({ dob: null });

        await updateProfile(USER_ID, { dob: '2000-05-17' });
        const dobValue = prismaMock.profile.update.mock.calls[4]?.[0]?.data?.dob;
        expect(dobValue).toBeInstanceOf(Date);
        expect((dobValue as Date).toISOString()).toBe('2000-05-17T00:00:00.000Z');
    });

    it('trims currentCity and maps blank or null currentCity to null', async () => {
        await updateProfile(USER_ID, { currentCity: '  Bengaluru  ' });
        expect(firstUpdateData()).toEqual({ currentCity: 'Bengaluru' });

        await updateProfile(USER_ID, { currentCity: '   ' });
        expect(prismaMock.profile.update.mock.calls[2]?.[0]?.data).toEqual({ currentCity: null });

        await updateProfile(USER_ID, { currentCity: null });
        expect(prismaMock.profile.update.mock.calls[4]?.[0]?.data).toEqual({ currentCity: null });
    });

    it('normalises skills: splits on commas, lower-cases and de-duplicates', async () => {
        await updateProfile(USER_ID, { skills: [' react ', 'React', 'TypeScript, Node.js'] });

        expect(firstUpdateData()).toEqual({ skills: ['react', 'typescript', 'node.js'] });
    });

    it('normalises known graduation and PG course/specification tokens to canonical names', async () => {
        await updateProfile(USER_ID, {
            gradCourse: 'btech',
            gradSpecialization: 'CSE',
            pgCourse: 'mca',
            pgSpecialization: 'software engineering',
        });

        expect(firstUpdateData()).toEqual({
            gradCourse: 'B.Tech / B.E.',
            gradSpecialization: 'Computer Science',
            pgCourse: 'MCA',
            pgSpecialization: 'software engineering',
        });
    });

    it('only writes the grad field that was provided, normalised', async () => {
        await updateProfile(USER_ID, { gradCourse: 'btech' });

        expect(firstUpdateData()).toEqual({ gradCourse: 'B.Tech / B.E.' });
        expect(firstUpdateData()).not.toHaveProperty('gradSpecialization');
    });

    it('falls back to the raw gradCourse when normalisation yields an empty string', async () => {
        await updateProfile(USER_ID, { gradCourse: '', gradSpecialization: 'CSE' });

        expect(firstUpdateData().gradCourse).toBe('');
        expect(firstUpdateData().gradSpecialization).toBe('Computer Science');
    });
});

describe('updateProfile name derivation', () => {
    it('splits a multi-word fullName into first name and the remainder as last name', async () => {
        await updateProfile(USER_ID, { fullName: 'Ada Lovelace Byron' });

        expect(prismaMock.user.update).toHaveBeenCalledWith({
            where: { id: USER_ID },
            data: { firstName: 'Ada', lastName: 'Lovelace Byron', fullName: 'Ada Lovelace Byron' },
        });
    });

    it('maps a single-word fullName to firstName with a null lastName', async () => {
        await updateProfile(USER_ID, { fullName: 'Madonna' });

        expect(prismaMock.user.update).toHaveBeenCalledWith({
            where: { id: USER_ID },
            data: { firstName: 'Madonna', lastName: null, fullName: 'Madonna' },
        });
    });

    it('renames only the first name and keeps the existing last name', async () => {
        await updateProfile(USER_ID, { firstName: 'Grace' });

        expect(prismaMock.user.update).toHaveBeenCalledWith({
            where: { id: USER_ID },
            data: { firstName: 'Grace', lastName: 'Person', fullName: 'Grace Person' },
        });
    });

    it('renames only the last name and keeps the existing first name', async () => {
        await updateProfile(USER_ID, { lastName: 'Hopper' });

        expect(prismaMock.user.update).toHaveBeenCalledWith({
            where: { id: USER_ID },
            data: { firstName: 'Existing', lastName: 'Hopper', fullName: 'Existing Hopper' },
        });
    });

    it('lets explicit first/last names win over a simultaneously provided fullName', async () => {
        await updateProfile(USER_ID, { fullName: 'Ignored Name', firstName: 'Grace', lastName: 'Hopper' });

        expect(prismaMock.user.update).toHaveBeenCalledWith({
            where: { id: USER_ID },
            data: { firstName: 'Grace', lastName: 'Hopper', fullName: 'Grace Hopper' },
        });
    });

    it('composes from nulls when the user row is missing and only a lastName is given', async () => {
        nameUser = null;

        await updateProfile(USER_ID, { lastName: 'Hopper' });

        expect(prismaMock.user.update).toHaveBeenCalledWith({
            where: { id: USER_ID },
            data: { firstName: null, lastName: 'Hopper', fullName: 'Hopper' },
        });
    });

    // Fix: whitespace-only fullName is blank after trim, so it is treated as
    // not provided for name derivation: no user-row overwrite at all (same
    // as omitting fullName), never a whitespace-only stored name.
    it('treats a whitespace-only fullName as not provided and does not overwrite the user row', async () => {
        await updateProfile(USER_ID, { fullName: '   ' });

        expect(prismaMock.user.update).not.toHaveBeenCalled();
        expect(firstUpdateData()).toEqual({});
    });

    // Fix: blank fullName with a missing user row still writes no name row
    // (no null composition write, and never the raw whitespace fallback).
    it('treats a tabs/newlines-only fullName as not provided even when the user row is missing', async () => {
        nameUser = null;

        await updateProfile(USER_ID, { fullName: '\t\n ' });

        expect(prismaMock.user.update).not.toHaveBeenCalled();
    });

    // Fix: explicit firstName/lastName still win over a blank fullName,
    // exactly as they win over a non-blank one today.
    it('lets an explicit firstName win over a simultaneously provided blank fullName', async () => {
        await updateProfile(USER_ID, { fullName: '   ', firstName: 'Grace' });

        expect(prismaMock.user.update).toHaveBeenCalledWith({
            where: { id: USER_ID },
            data: { firstName: 'Grace', lastName: 'Person', fullName: 'Grace Person' },
        });
    });

    it('lets an explicit lastName win over a simultaneously provided blank fullName', async () => {
        await updateProfile(USER_ID, { fullName: '   ', lastName: 'Hopper' });

        expect(prismaMock.user.update).toHaveBeenCalledWith({
            where: { id: USER_ID },
            data: { firstName: 'Existing', lastName: 'Hopper', fullName: 'Existing Hopper' },
        });
    });
});

describe('updateProfile completion and Firebase sync', () => {
    it('syncs the onboarding record with profileCompleted true at 100 percent', async () => {
        profileFixture = { ...COMPLETE_PROFILE };
        firebaseUser = { firebase_uid: 'fb-uid-9', fullName: 'Ada Lovelace' };

        const result = await updateProfile(USER_ID, { headline: 'Dev' });

        expect(result.newCompletion).toBe(100);
        expect(h.updateOnboardingRecord).toHaveBeenCalledTimes(1);
        expect(h.updateOnboardingRecord).toHaveBeenCalledWith('fb-uid-9', {
            fullName: 'Ada Lovelace',
            profileCompleted: true,
        });
    });

    it('syncs the onboarding record with profileCompleted false below 100 percent', async () => {
        const result = await updateProfile(USER_ID, { headline: 'Dev' });

        expect(result.newCompletion).toBe(40);
        expect(h.updateOnboardingRecord).toHaveBeenCalledWith('fb-uid-1', {
            fullName: 'Existing Person',
            profileCompleted: false,
        });
    });

    it('skips the Firebase sync when the user has no firebase_uid or no user row', async () => {
        firebaseUser = { firebase_uid: null, fullName: 'No Firebase' };
        await updateProfile(USER_ID, { headline: 'Dev' });
        expect(h.updateOnboardingRecord).not.toHaveBeenCalled();

        firebaseUser = null;
        await updateProfile(USER_ID, { headline: 'Dev' });
        expect(h.updateOnboardingRecord).not.toHaveBeenCalled();
    });
});

describe('updateEducation', () => {
    it('writes only education/demographic fields, normalised, and reaches 100 on a complete profile', async () => {
        profileFixture = { ...COMPLETE_PROFILE };

        const result = await updateEducation(USER_ID, {
            educationLevel: 'PG',
            tenthYear: 2018,
            twelfthYear: 2020,
            gradCourse: 'btech',
            gradSpecialization: 'CSE',
            gradYear: 2024,
            pgCourse: 'mca',
            pgSpecialization: 'software engineering',
            pgYear: 2026,
            dob: '2000-01-01',
            gender: 'FEMALE',
            category: 'OBC',
            isPwBD: false,
            isExServicemen: true,
            homeState: 'Karnataka',
            headline: 'must be ignored',
            skills: ['React'],
            fullName: 'Ignored Name',
        });

        expect(firstUpdateData()).toEqual({
            educationLevel: 'PG',
            tenthYear: 2018,
            twelfthYear: 2020,
            gradCourse: 'B.Tech / B.E.',
            gradSpecialization: 'Computer Science',
            gradYear: 2024,
            pgCourse: 'MCA',
            pgSpecialization: 'software engineering',
            pgYear: 2026,
            // Fix: Profile.dob is DateTime? in the Prisma schema, so
            // updateEducation now converts a valid dob string to a Date
            // like updateProfile/updateDemographics instead of passing
            // the raw string through.
            dob: new Date('2000-01-01'),
            gender: 'FEMALE',
            category: 'OBC',
            isPwBD: false,
            isExServicemen: true,
            homeState: 'Karnataka',
        });
        expect(prismaMock.user.update).not.toHaveBeenCalled();
        expect(result.newCompletion).toBe(100);
        expect(h.updateOnboardingRecord).toHaveBeenCalledWith('fb-uid-1', {
            fullName: 'Existing Person',
            profileCompleted: true,
        });
    });

    it('writes an empty payload for an empty input and still recalculates completion', async () => {
        const result = await updateEducation(USER_ID, {});

        expect(firstUpdateData()).toEqual({});
        expect(result.newCompletion).toBe(40);
        expect(prismaMock.profile.update).toHaveBeenCalledTimes(2);
    });

    // Fix: updateEducation shares dob + the demographic fields with
    // updateProfile, so it now applies updateProfile's identical
    // validators (same messages) before any write. Education-proper
    // fields have no validator in updateProfile and gain none here.
    it.each([
        ['invalid date of birth', { dob: 'not-a-date' }, 'Invalid date of birth format'],
        ['invalid gender', { gender: 'ALIEN' }, 'Invalid gender value'],
        ['invalid category', { category: 'ROYALTY' }, 'Invalid category value'],
        ['non-boolean isPwBD', { isPwBD: 'yes' }, 'isPwBD must be a boolean'],
        ['non-boolean isExServicemen', { isExServicemen: 1 }, 'isExServicemen must be a boolean'],
        ['non-string homeState', { homeState: 42 }, 'homeState must be a string'],
    ])('rejects %s with 400 before any write', async (_label, data, message) => {
        await expect(updateEducation(USER_ID, data as unknown as ProfileUpdateData)).rejects.toMatchObject({
            message,
            statusCode: 400,
        });
        expect(prismaMock.profile.update).not.toHaveBeenCalled();
        expect(prismaMock.user.update).not.toHaveBeenCalled();
    });

    // Fix: dob null and '' clear to null in updateEducation exactly as in
    // updateProfile; a valid string becomes a Date (pinned above).
    it('converts dob null and empty string to null', async () => {
        await updateEducation(USER_ID, { dob: null });
        expect(firstUpdateData()).toEqual({ dob: null });

        await updateEducation(USER_ID, { dob: '' });
        expect(prismaMock.profile.update.mock.calls[2]?.[0]?.data).toEqual({ dob: null });
    });
});

describe('updatePreferences', () => {
    it('rejects more than 5 preferred cities with 400 and writes nothing', async () => {
        await expect(
            updatePreferences(USER_ID, { preferredCities: ['A', 'B', 'C', 'D', 'E', 'F'] }),
        ).rejects.toMatchObject({ message: 'Maximum 5 cities allowed', statusCode: 400 });

        expect(prismaMock.profile.update).not.toHaveBeenCalled();
    });

    it('accepts exactly 5 preferred cities and writes the preference fields', async () => {
        const result = await updatePreferences(USER_ID, {
            interestedIn: ['EMPLOYMENT'],
            preferredCities: ['A', 'B', 'C', 'D', 'E'],
            workModes: ['REMOTE'],
        });

        expect(firstUpdateData()).toEqual({
            interestedIn: ['EMPLOYMENT'],
            preferredCities: ['A', 'B', 'C', 'D', 'E'],
            workModes: ['REMOTE'],
        });
        // The mocked update merges the written fields into the returned row,
        // so completion is education 40 + preferences 40 = 80.
        expect(result.newCompletion).toBe(80);
    });
});

describe('updateReadiness', () => {
    it('normalises skills and writes the provided readiness fields', async () => {
        await updateReadiness(USER_ID, {
            availability: 'IMMEDIATE',
            skills: ['React, TypeScript'],
            expectedCtc: 900000,
            resumeUrl: 'https://cdn.example.com/ada.pdf',
            willingToRelocate: true,
        });

        expect(firstUpdateData()).toEqual({
            availability: 'IMMEDIATE',
            skills: ['react', 'typescript'],
            expectedCtc: 900000,
            resumeUrl: 'https://cdn.example.com/ada.pdf',
            willingToRelocate: true,
        });
    });

    it('omits expectedCtc/resumeUrl when undefined and willingToRelocate when null', async () => {
        await updateReadiness(USER_ID, {
            availability: 'DAYS_15',
            skills: [],
            willingToRelocate: null,
        });

        expect(firstUpdateData()).toEqual({ availability: 'DAYS_15', skills: [] });
        expect(firstUpdateData()).not.toHaveProperty('expectedCtc');
        expect(firstUpdateData()).not.toHaveProperty('resumeUrl');
        expect(firstUpdateData()).not.toHaveProperty('willingToRelocate');
    });

    // Fix: updateReadiness now maps resumeUrl '' -> null exactly like
    // updateProfile (resumeUrl === '' ? null : resumeUrl).
    it('converts an empty resumeUrl to null like updateProfile', async () => {
        await updateReadiness(USER_ID, {
            availability: 'IMMEDIATE',
            skills: [],
            resumeUrl: '',
        });

        expect(firstUpdateData()).toEqual({ availability: 'IMMEDIATE', skills: [], resumeUrl: null });
    });

    // Fix: parity is exact with updateProfile, which only maps the exact
    // empty string to null; a whitespace-only resumeUrl is kept as-is.
    it('keeps a whitespace-only resumeUrl as-is, mirroring updateProfile exactly', async () => {
        await updateReadiness(USER_ID, {
            availability: 'IMMEDIATE',
            skills: [],
            resumeUrl: '   ',
        });

        expect(firstUpdateData()).toEqual({ availability: 'IMMEDIATE', skills: [], resumeUrl: '   ' });
    });
});

describe('updateDemographics', () => {
    it('converts a dob string to a Date and writes the demographic fields including false flags', async () => {
        await updateDemographics(USER_ID, {
            dob: '1999-12-31',
            gender: 'MALE',
            category: 'GENERAL',
            isPwBD: false,
            isExServicemen: true,
            homeState: 'Kerala',
        });

        const data = firstUpdateData();
        expect(data.dob).toBeInstanceOf(Date);
        expect((data.dob as Date).toISOString()).toBe('1999-12-31T00:00:00.000Z');
        expect(data).toMatchObject({
            gender: 'MALE',
            category: 'GENERAL',
            isPwBD: false,
            isExServicemen: true,
            homeState: 'Kerala',
        });
        expect(Object.keys(data).sort()).toEqual(['category', 'dob', 'gender', 'homeState', 'isExServicemen', 'isPwBD']);
    });

    it('writes dob null as a clear but omits a null isExServicemen flag', async () => {
        await updateDemographics(USER_ID, {
            dob: null,
            gender: null,
            isPwBD: false,
            isExServicemen: null,
        });

        const data = firstUpdateData();
        expect(data).toEqual({ dob: null, gender: null, isPwBD: false });
        expect(data).not.toHaveProperty('isExServicemen');
    });

    it('writes an empty payload when no demographic field is provided', async () => {
        const result = await updateDemographics(USER_ID, {});

        expect(firstUpdateData()).toEqual({});
        expect(result.newCompletion).toBe(40);
    });

    // Fix: updateDemographics shares dob/gender/category/isPwBD/
    // isExServicemen/homeState with updateProfile, so it now applies
    // updateProfile's identical validators (same messages) before any
    // write instead of passing an Invalid Date / unchecked values to
    // Prisma. Nulls remain accepted exactly as in updateProfile.
    it.each([
        ['invalid date of birth', { dob: 'not-a-date' }, 'Invalid date of birth format'],
        ['invalid gender', { gender: 'ALIEN' }, 'Invalid gender value'],
        ['invalid category', { category: 'ROYALTY' }, 'Invalid category value'],
        ['non-boolean isPwBD', { isPwBD: 'yes' }, 'isPwBD must be a boolean'],
        ['non-boolean isExServicemen', { isExServicemen: 1 }, 'isExServicemen must be a boolean'],
        ['non-string homeState', { homeState: 42 }, 'homeState must be a string'],
    ])('rejects %s with 400 before any write', async (_label, data, message) => {
        await expect(updateDemographics(USER_ID, data as unknown as ProfileDemographicsData)).rejects.toMatchObject({
            message,
            statusCode: 400,
        });
        expect(prismaMock.profile.update).not.toHaveBeenCalled();
        expect(prismaMock.user.update).not.toHaveBeenCalled();
    });

    // Fix: dob '' clears to null in updateDemographics exactly as in
    // updateProfile (previously new Date('') produced an Invalid Date).
    it('converts an empty-string dob to null', async () => {
        await updateDemographics(USER_ID, { dob: '' });

        expect(firstUpdateData()).toEqual({ dob: null });
    });
});

// Fix: profile updates deliberately never push (publish-only design),
// but privatizing must delete the previously published snapshot or it
// stays readable at its public CDN URL. Deletion happens only when the
// resulting visibility is PRIVATE, after the write, best-effort.
describe('updateProfile stale profile snapshot cleanup', () => {
    it('deletes the stale snapshot and never uploads when visibility becomes PRIVATE', async () => {
        firebaseUser = { firebase_uid: 'fb-uid-1', fullName: 'Existing Person', username: 'testuser' };

        await updateProfile(USER_ID, { visibility: 'PRIVATE' });

        expect(firstUpdateData()).toEqual({ visibility: 'PRIVATE' });
        expect(h.deleteFromR2).toHaveBeenCalledTimes(1);
        expect(h.deleteFromR2).toHaveBeenCalledWith('profiles/testuser.json');
        expect(h.uploadToR2).not.toHaveBeenCalled();
        expect(h.loggerWarn).not.toHaveBeenCalled();
    });

    it.each(['PUBLIC', 'UNLISTED'] as const)('does not delete the snapshot when visibility becomes %s', async (visibility) => {
        firebaseUser = { firebase_uid: 'fb-uid-1', fullName: 'Existing Person', username: 'testuser' };

        await updateProfile(USER_ID, { visibility });

        expect(h.deleteFromR2).not.toHaveBeenCalled();
        expect(h.uploadToR2).not.toHaveBeenCalled();
    });

    it('does not delete the snapshot when visibility is not provided', async () => {
        firebaseUser = { firebase_uid: 'fb-uid-1', fullName: 'Existing Person', username: 'testuser' };

        await updateProfile(USER_ID, { headline: 'Backend fresher' });

        expect(h.deleteFromR2).not.toHaveBeenCalled();
        expect(h.uploadToR2).not.toHaveBeenCalled();
    });

    it('swallows a stale-snapshot delete failure and still returns the updated profile', async () => {
        firebaseUser = { firebase_uid: 'fb-uid-1', fullName: 'Existing Person', username: 'testuser' };
        const deleteError = new Error('r2 down');
        h.deleteFromR2.mockRejectedValue(deleteError);

        const result = await updateProfile(USER_ID, { visibility: 'PRIVATE' });

        // The mocked second (completion) update does not echo visibility
        // back, so only the completion outcome is pinned here.
        expect(result.profile).toMatchObject({ completionPercentage: 40 });
        expect(h.deleteFromR2).toHaveBeenCalledWith('profiles/testuser.json');
        expect(h.loggerWarn).toHaveBeenCalledTimes(1);
        expect(h.loggerWarn).toHaveBeenCalledWith(
            '[ProfileService] stale profile snapshot delete failed — non-fatal',
            deleteError
        );
    });

    it('does not delete anything when the user has no username', async () => {
        firebaseUser = { firebase_uid: 'fb-uid-1', fullName: 'Existing Person', username: null };

        await updateProfile(USER_ID, { visibility: 'PRIVATE' });

        expect(h.deleteFromR2).not.toHaveBeenCalled();
    });
});
