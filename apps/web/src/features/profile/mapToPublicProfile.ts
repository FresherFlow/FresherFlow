import type { Profile, Project, User } from '@fresherflow/types';
import type { PublicProfile } from '@/features/profile/publicProfile';
import { toPinnedRepos } from './socialLinks';
import type { PublicProfileData } from '@/features/profile/components/public/PublicProfileClient';

/**
 * One mapping, in one file.
 *
 * The Preview section renders the *real* `PublicProfileClient`, so it has to hand it the same
 * shape the public API returns. Guessing that shape inline is how a preview silently drifts
 * from the live page — a field gets renamed, and the preview just stops showing it. Keeping
 * the conversion here means there is exactly one place to fix when the contract moves.
 */

/**
 * Projects arrive in two real shapes: the session profile's stored rows (`Project.name`,
 * plus the link/skill fields the Links & Work editor saves alongside) and the public
 * API's payload (`title`, as the page renders it). Both are typed — no `unknown` cast —
 * so a shape change fails the build instead of silently dropping projects.
 */
type SessionProject = Project & Partial<PublicProfile['projects'][number]>;

function toPublicProjects(projects: SessionProject[] | undefined): PublicProfile['projects'] {
    if (!projects) return [];
    return projects
        .map((project, index) => {
            const title = project?.title || project?.name;
            // The public page renders the title, so a project without one is not renderable.
            if (!title) return null;
            return {
                id: String(project?.id ?? `${title}-${index}`),
                title,
                description: project?.description ?? null,
                githubUrl: project?.githubUrl ?? null,
                liveUrl: project?.liveUrl ?? null,
                skills: Array.isArray(project?.skills) ? project.skills : [],
            };
        })
        .filter((project): project is PublicProfile['projects'][number] => project !== null);
}

function toIsoString(value: Date | string | null | undefined): string | null {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function toPublicProfile(
    profile: Profile | null,
    user: User | null,
    options: {
        /** Last boost stamp. Only pass this while the boost window is open, so the page does
         *  not claim "active this week" on a profile nobody is promoting. */
        lastActivatedAt?: Date | string | null;
        completionPercentage?: number;
    } = {},
): PublicProfile {
    return {
        userId: user?.id ?? profile?.userId ?? '',
        fullName: user?.fullName ?? null,
        username: user?.username ?? null,
        avatarUrl: profile?.avatarUrl ?? null,
        memberSince: toIsoString(user?.createdAt) ?? undefined,
        headline: profile?.headline ?? null,
        about: profile?.about ?? null,
        // The education ladder is mapped field-for-field: the page renders school,
        // class 12, graduation and post-graduation from the same values the editor saves.
        tenthYear: profile?.tenthYear ?? null,
        twelfthYear: profile?.twelfthYear ?? null,
        educationLevel: profile?.educationLevel ?? null,
        degree: profile?.gradCourse ?? null,
        specialization: profile?.gradSpecialization ?? null,
        gradYear: profile?.gradYear ?? null,
        collegeName: profile?.collegeName ?? null,
        collegeState: profile?.collegeState ?? null,
        pgCourse: profile?.pgCourse ?? null,
        pgSpecialization: profile?.pgSpecialization ?? null,
        pgYear: profile?.pgYear ?? null,
        homeState: profile?.homeState ?? null,
        skills: profile?.skills ?? [],
        availability: profile?.availability ?? null,
        preferredCities: profile?.preferredCities ?? [],
        workModes: profile?.workModes ?? [],
        expectedCtc: profile?.expectedCtc ?? null,
        resumeUrl: profile?.resumeUrl ?? null,
        githubUrl: profile?.githubUrl ?? null,
        linkedinUrl: profile?.linkedinUrl ?? null,
        portfolioUrl: profile?.portfolioUrl ?? null,
        githubPinnedRepos: toPinnedRepos(profile?.githubPinnedRepos),
        willingToRelocate: profile?.willingToRelocate ?? null,
        // Only an explicit false opts a profile out of the recruiter directory.
        openToRecruiters: profile?.openToRecruiters ?? false,
        lastActivatedAt: toIsoString(options.lastActivatedAt),
        completionPercentage: options.completionPercentage,
        projects: toPublicProjects(profile?.projects),
    };
}

/**
 * The public API returns one flat `PublicProfile`; the page component renders a
 * `user` + `profile` pair. This is the one place that split happens, so the live
 * page and the editor preview both reach the component through the same shape and
 * cannot drift.
 *
 * Fields the anonymous API deliberately does not carry map to `null`/omitted rather
 * than being invented. Today that is only the resume URL and CTC — both stay owner-only.
 * Education years and social links are served publicly and must be carried through,
 * or the page would silently drop them.
 */
export function toPublicProfileData(profile: PublicProfile): PublicProfileData {
    return {
        user: {
            id: profile.userId,
            fullName: profile.fullName,
            username: profile.username ?? '',
            createdAt: profile.memberSince ?? '',
        },
        profile: {
            headline: profile.headline,
            about: profile.about,
            skills: profile.skills,
            // The public page labels these "degree / specialization"; the API payload
            // calls them grad course / grad specialization. Same field, two vocabularies.
            tenthYear: profile.tenthYear,
            twelfthYear: profile.twelfthYear,
            educationLevel: profile.educationLevel,
            gradCourse: profile.degree,
            gradSpecialization: profile.specialization,
            gradYear: profile.gradYear,
            collegeName: profile.collegeName,
            collegeState: profile.collegeState,
            pgCourse: profile.pgCourse,
            pgSpecialization: profile.pgSpecialization,
            pgYear: profile.pgYear,
            homeState: profile.homeState,
            githubUrl: profile.githubUrl,
            linkedinUrl: profile.linkedinUrl,
            portfolioUrl: profile.portfolioUrl,
            githubPinnedRepos: profile.githubPinnedRepos ?? [],
            avatarUrl: profile.avatarUrl,
            // Owner-preview only. The anonymous payload never carries a resume URL.
            resumeUrl: profile.resumeUrl,
            availability: profile.availability,
            preferredCities: profile.preferredCities,
            workModes: profile.workModes,
            openToRecruiters: profile.openToRecruiters,
            openToRelocate: profile.willingToRelocate ?? undefined,
            completionPercentage: profile.completionPercentage,
            projects: (profile.projects || []).map((project) => ({
                id: project.id,
                title: project.title,
                description: project.description ?? '',
                skills: project.skills,
                githubUrl: project.githubUrl ?? undefined,
                liveUrl: project.liveUrl ?? undefined,
            })),
        },
    };
}
