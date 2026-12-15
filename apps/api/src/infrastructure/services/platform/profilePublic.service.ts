/**
 * Public profile reads and publishing (R2 push) extracted from
 * profile.service.ts. The facade in profile.service.ts re-exports these
 * and delegates ProfileService statics to them.
 */

import prisma from '../../database/prisma';
import { logger } from '@fresherflow/utils';
import { AppError } from '../../../middleware/errorHandler';
import { StorageService } from './storage.service';

/**
 * Get public candidate profile by username
 *
 * Enforces ProfileVisibility and returns an explicit allowlist. Never spread
 * `user.profile` directly here: the model also carries dob, gender, category
 * (reservation), isPwBD, isExServicemen and similar PII that must not reach an
 * anonymous caller, and a private profile must not be readable at all.
 */
export async function getPublicProfileByUsername(rawUsername: string) {
    const username = rawUsername.trim().toLowerCase().replace(/^@/, '');

    const user = await prisma.user.findFirst({
        where: {
            username: { equals: username, mode: 'insensitive' }
        },
        include: {
            profile: true,
            projects: {
                orderBy: { order: 'asc' }
            }
        }
    });

    if (!user || !user.profile) {
        throw new AppError('Candidate not found', 404);
    }

    // A private profile is indistinguishable from a missing one on purpose:
    // returning 403 would confirm the account exists.
    if (user.profile.visibility === 'PRIVATE') {
        throw new AppError('Candidate not found', 404);
    }

    const p = user.profile;

    return {
        user: {
            id: user.id,
            fullName: user.fullName,
            username: user.username,
            createdAt: user.createdAt
        },
        profile: {
            id: p.id,
            userId: p.userId,
            educationLevel: p.educationLevel,
            tenthYear: p.tenthYear,
            twelfthYear: p.twelfthYear,
            gradCourse: p.gradCourse,
            gradSpecialization: p.gradSpecialization,
            gradYear: p.gradYear,
            collegeId: p.collegeId,
            collegeName: p.collegeName,
            collegeState: p.collegeState,
            institutionId: p.institutionId,
            pgCourse: p.pgCourse,
            pgSpecialization: p.pgSpecialization,
            pgYear: p.pgYear,
            interestedIn: p.interestedIn,
            preferredCities: p.preferredCities,
            workModes: p.workModes,
            availability: p.availability,
            skills: p.skills,
            homeState: p.homeState,
            expectedCtc: p.expectedCtc,
            willingToRelocate: p.willingToRelocate,
            headline: p.headline,
            about: p.about,
            githubUrl: p.githubUrl,
            linkedinUrl: p.linkedinUrl,
            portfolioUrl: p.portfolioUrl,
            avatarUrl: p.avatarUrl,
            githubPinnedRepos: p.githubPinnedRepos,
            openToRecruiters: p.openToRecruiters,
            profilePublic: p.profilePublic,
            visibility: p.visibility,
            completionPercentage: p.completionPercentage,
            profilePublishedAt: p.profilePublishedAt,
            // Excluded by design: dob, gender, category (reservation),
            // isPwBD, isExServicemen, resumeUrl.
            projects: user.projects
        },
        projects: user.projects
    };
}

// Fix: shared best-effort cleanup for every path that makes a published
// profiles/{username}.json snapshot stale (privatize, admin force-hide,
// account deletion, username rename). Swallows and logs failures so it
// can never fail the primary operation; no-op without a username.
export async function deleteStaleProfileSnapshot(
    username: string | null | undefined,
    warnMessage = '[ProfileService] stale profile snapshot delete failed — non-fatal'
): Promise<void> {
    if (!username) return;
    try {
        await StorageService.deleteFromR2(`profiles/${username}.json`);
    } catch (err) {
        logger.warn(warnMessage, err);
    }
}

/**
 * Fire-and-forget: push public profile JSON to R2 CDN after any profile update.
 * Web public page reads from /profiles/{username}.json — zero Render hits.
 */
export async function pushProfileToR2(userId: string): Promise<void> {
    let username: string | null = null;
    try {
        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: { username: true }
        });
        if (!user?.username) return;

        username = user.username;

        const data = await getPublicProfileByUsername(user.username);
        await StorageService.uploadToR2(
            `profiles/${user.username}.json`,
            JSON.stringify(data),
            'application/json'
        );
    } catch (err) {
        // Fix: a 404 from getPublicProfileByUsername means the profile is
        // PRIVATE or its row is gone, so any previously pushed
        // profiles/{username}.json snapshot is stale on the public CDN and
        // must be deleted rather than left publicly readable. Only a 404
        // triggers cleanup — a transient failure must not remove a valid
        // snapshot. When the user row itself is gone (or username is null)
        // no key can be derived from userId, so nothing is deleted; that
        // residual cannot be fixed here and is documented, not guessed at.
        if (username && err instanceof AppError && err.statusCode === 404) {
            await deleteStaleProfileSnapshot(username, '[ProfileService] pushProfileToR2 failed — non-fatal');
            return;
        }
        logger.warn('[ProfileService] pushProfileToR2 failed — non-fatal', err);
    }
}

export async function publishProfile(userId: string): Promise<{ publishedAt: Date }> {
    await pushProfileToR2(userId);
    const publishedAt = new Date();
    await prisma.profile.update({
        where: { userId },
        data: { profilePublishedAt: publishedAt }
    });
    return { publishedAt };
}
