'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { Check, Copy, ExternalLink, Eye, Pencil, Share2, Star } from 'lucide-react';
import { ClipboardDocumentIcon, GlobeAltIcon } from '@heroicons/react/24/outline';
import { GitHubBrandIcon, LinkedInBrandIcon } from '@/features/navigation/SocialSidebar';
import { useAuth } from '@/lib/auth/AuthContext';
import { cn } from '@/ui/cn';
import { Button } from '@/ui/Button';
import { AVAILABILITY_LABEL, type GithubContributionsData } from '@/features/profile/publicProfile';
import { extractGithubUsername, toPinnedRepos, type PinnedRepoItem } from '@/features/profile/socialLinks';
import GithubContributionChart from './GithubContributionChart';
import { usePublicProfileView } from '@/features/profile/hooks/usePublicProfileView';
import { SkillPill } from '@/features/jobs/components/SkillPill';

export type CandidateProject = {
    id: string;
    title: string;
    description: string;
    skills: string[];
    githubUrl?: string;
    liveUrl?: string;
};

export type PublicProfileData = {
    user: {
        id?: string;
        fullName: string | null;
        username: string;
        createdAt: string;
    };
    profile: {
        headline: string | null;
        about: string | null;
        skills: string[];
        tenthYear?: number | null;
        twelfthYear?: number | null;
        educationLevel: string | null;
        gradCourse: string | null;
        gradSpecialization: string | null;
        gradYear: number | null;
        collegeId?: string | null;
        collegeName?: string | null;
        collegeState?: string | null;
        pgCourse?: string | null;
        pgSpecialization?: string | null;
        pgYear?: number | null;
        githubUrl: string | null;
        linkedinUrl: string | null;
        portfolioUrl: string | null;
        githubPinnedRepos?: PinnedRepoItem[];
        avatarUrl?: string | null;
        resumeUrl?: string | null;
        availability: string | null;
        preferredCities: string[];
        workModes: string[];
        interestedIn?: string[];
        preferredRoles?: string[];
        openToRecruiters: boolean;
        openToRelocate?: boolean;
        completionPercentage?: number | null;
        homeState?: string | null;
        projects?: CandidateProject[];
    };
};

/** A stored link may be a bare handle; only ever promote it to https, never downgrade it. */
function externalHref(url: string): string {
    return url.startsWith('http') ? url : `https://${url}`;
}

function readableValue(value: string): string {
    return value.replace(/_/g, ' ').toLowerCase();
}

/** One section per topic. Hairline dividers instead of a card around every fact. */
function ProfileSection({
    id,
    title,
    children,
    edit,
}: {
    id: string;
    title: string;
    children: ReactNode;
    edit?: ReactNode;
}) {
    return (
        <section id={id} className="scroll-mt-20 border-b border-border py-8 last:border-b-0">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                    <span className="inline-block h-4 w-1 rounded-full bg-primary" aria-hidden="true" />
                    {title}
                </h2>
                {edit}
            </div>
            <div className="mt-4">{children}</div>
        </section>
    );
}

/**
 * Public /u/<handle> page and the owner's in-editor preview.
 *
 * One reading surface, no decoration around the data: a short identity header, then only the
 * sections that actually have content. Fields the API deliberately withholds (social links,
 * CTC, resume, full education) are simply absent here rather than shown as empty boxes. The
 * editor previews this exact component, so what an owner sees is what a visitor gets.
 */
export default function PublicProfileClient({
    data,
    variant = 'public',
    onEdit,
    githubContributions = null,
}: {
    data?: PublicProfileData | null;
    /** `preview` is the owner's editor preview: it renders no nav and never pings the view counter. */
    variant?: 'public' | 'preview';
    /** When supplied, each section gets an Edit action that opens the editor. */
    onEdit?: (section: 'identity' | 'about' | 'education' | 'skills' | 'preferences' | 'links') => void;
    /** Server-fetched GitHub calendar; null/absent (no token, no link) hides the chart. */
    githubContributions?: GithubContributionsData | null;
}) {
    const isPreview = variant === 'preview';
    const { user: authUser, profile: authProfile } = useAuth();
    const [mounted, setMounted] = useState(false);
    const [isCopied, setIsCopied] = useState(false);

    // Auth resolves after hydration. Deferring owner-only controls keeps the server markup
    // and the first client render identical.
    useEffect(() => setMounted(true), []);

    const user = data?.user || (authUser ? {
        id: authUser.id,
        fullName: authUser.fullName,
        username: authUser.username || 'candidate',
        createdAt: new Date().toISOString(),
    } : null);

    const profile = data?.profile || (authProfile ? {
        headline: authProfile.headline || null,
        about: authProfile.about || null,
        skills: authProfile.skills || [],
        gradCourse: authProfile.gradCourse || null,
        gradSpecialization: authProfile.gradSpecialization || null,
        gradYear: authProfile.gradYear || null,
        collegeId: authProfile.collegeId || null,
        collegeName: authProfile.collegeName || null,
        collegeState: authProfile.collegeState || null,
        educationLevel: authProfile.educationLevel || null,
        githubUrl: authProfile.githubUrl || null,
        linkedinUrl: authProfile.linkedinUrl || null,
        portfolioUrl: authProfile.portfolioUrl || null,
        githubPinnedRepos: toPinnedRepos(authProfile.githubPinnedRepos),
        avatarUrl: authProfile.avatarUrl || null,
        availability: authProfile.availability || null,
        preferredCities: authProfile.preferredCities || [],
        workModes: authProfile.workModes || [],
        openToRecruiters: Boolean(authProfile.openToRecruiters),
        openToRelocate: Boolean((authProfile as unknown as Record<string, unknown>).openToRelocate),
        homeState: (authProfile as unknown as Record<string, unknown>).homeState as string | undefined,
    } : null);

    const { views } = usePublicProfileView({
        username: user?.username ?? null,
        userId: user?.id ?? '',
        viewerId: authUser?.id ?? null,
        enabled: variant === 'public' && Boolean(user?.id),
    });

    if (!user || !profile) {
        return (
            <div className={cn('w-full bg-background text-foreground', !isPreview && 'min-h-screen')}>
                <div className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6">
                    <div className="space-y-3 border-b border-border pb-6">
                        <h1 className="text-2xl font-bold tracking-tight text-foreground">Profile not found</h1>
                        <p className="text-sm leading-relaxed text-muted-foreground">
                            No public fresher profile exists for this username.
                        </p>
                        <Button asChild variant="outline" size="sm">
                            <Link href="/jobs">Browse fresher jobs</Link>
                        </Button>
                    </div>
                </div>
            </div>
        );
    }

    const displayName = user.fullName || user.username;

    const initials = displayName
        .split(' ')
        .filter(Boolean)
        .map((part) => part[0])
        .join('')
        .toUpperCase()
        .slice(0, 2) || 'FF';

    const isOwnProfile = mounted && !isPreview && Boolean(
        authUser &&
        (authUser.id === user.id || authUser.username?.toLowerCase() === user.username.toLowerCase())
    );

    const joinedDate = !isPreview ? new Date(user.createdAt) : null;
    const joinedLabel = joinedDate && !Number.isNaN(joinedDate.getTime())
        ? `Joined ${joinedDate.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}`
        : null;

    const availabilityLabel = profile.availability
        ? (AVAILABILITY_LABEL as Record<string, string | undefined>)[profile.availability]
            ?? readableValue(profile.availability)
        : null;

    const location = profile.homeState
        || (profile.preferredCities?.length ? profile.preferredCities.slice(0, 2).join(', ') : null);

    const skills = (profile.skills || []).filter(
        (skill): skill is string => typeof skill === 'string' && skill.trim().length > 0,
    );

    // The API caps the public payload at two projects; the preview mirrors that cap.
    const projects = (profile.projects || []).filter((project) => project.title).slice(0, 2);

    const pinnedRepos = profile.githubPinnedRepos ?? [];

    const aboutLines = (profile.about || '')
        .split(/\n+/)
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 4);

    const educationTitle = [profile.gradCourse || (profile.educationLevel ? readableValue(profile.educationLevel) : null), profile.gradSpecialization]
        .filter(Boolean).join(' · ');
    const educationMeta = [profile.collegeName, profile.collegeState, profile.gradYear ? `Batch of ${profile.gradYear}` : null]
        .filter((value): value is string => Boolean(value));

    // One row per qualification, from school upwards. Only saved years are shown.
    const educationRows = [
        ...(profile.tenthYear ? [{ label: 'Class 10', value: `Batch of ${profile.tenthYear}`, meta: null }] : []),
        ...(profile.twelfthYear ? [{ label: 'Class 12 / Diploma', value: `Batch of ${profile.twelfthYear}`, meta: null }] : []),
        ...(educationTitle || educationMeta.length
            ? [{ label: 'Graduation', value: educationTitle || '—', meta: educationMeta.join(' · ') || null }]
            : []),
        ...(profile.pgCourse || profile.pgSpecialization || profile.pgYear
            ? [{
                label: 'Post graduation',
                value: [profile.pgCourse, profile.pgSpecialization].filter(Boolean).join(' · ') || 'Postgraduate',
                meta: profile.pgYear ? `Batch of ${profile.pgYear}` : null,
            }]
            : []),
    ];
    const hasEducation = educationRows.length > 0;

    const workModes = (profile.workModes || []).map(readableValue);
    const preferredRoles = profile.preferredRoles || [];
    const interestedIn = profile.interestedIn || [];
    const hasPreferences = Boolean(
        workModes.length || location || profile.openToRelocate || preferredRoles.length || interestedIn.length,
    );

    // Resume is owner-preview only; the anonymous API deliberately omits it.
    const socialLinks = [
        { key: 'linkedin', label: 'LinkedIn', url: profile.linkedinUrl, Icon: LinkedInBrandIcon },
        { key: 'github', label: 'GitHub', url: profile.githubUrl, Icon: GitHubBrandIcon },
        { key: 'portfolio', label: 'Portfolio', url: profile.portfolioUrl, Icon: GlobeAltIcon },
        { key: 'resume', label: 'Resume', url: profile.resumeUrl, Icon: ClipboardDocumentIcon },
    ].filter((link): link is { key: string; label: string; url: string; Icon: typeof GitHubBrandIcon } => Boolean(link.url));

    const sections = [
        ...(aboutLines.length ? [{ id: 'about', label: 'About' }] : []),
        ...(skills.length ? [{ id: 'skills', label: 'Skills' }] : []),
        ...(projects.length ? [{ id: 'projects', label: 'Projects' }] : []),
        ...((githubContributions || pinnedRepos.length > 0) ? [{ id: 'github', label: 'GitHub' }] : []),
        ...(hasEducation ? [{ id: 'education', label: 'Education' }] : []),
        ...(hasPreferences ? [{ id: 'preferences', label: 'Preferences' }] : []),
        { id: 'contact', label: 'Contact' },
    ];

    const hasDetails = aboutLines.length > 0 || skills.length > 0 || projects.length > 0
        || hasEducation || hasPreferences || pinnedRepos.length > 0 || Boolean(githubContributions);

    const profileUrl = () => {
        const origin = typeof window === 'undefined' ? 'https://fresherflow.in' : window.location.origin;
        return `${origin}/u/${user.username}`;
    };

    const handleCopyLink = async () => {
        try {
            await navigator.clipboard.writeText(profileUrl());
            setIsCopied(true);
            toast.success('Profile link copied');
            setTimeout(() => setIsCopied(false), 2500);
        } catch {
            toast.error('Could not copy the link');
        }
    };

    const handleShare = async () => {
        if (typeof navigator !== 'undefined' && navigator.share) {
            try {
                await navigator.share({
                    title: `${displayName} | FresherFlow`,
                    text: profile.headline || `Check out ${displayName} on FresherFlow`,
                    url: profileUrl(),
                });
                return;
            } catch (error) {
                if ((error as Error).name === 'AbortError') return;
            }
        }
        await handleCopyLink();
    };

    const editButton = (section: 'identity' | 'about' | 'education' | 'skills' | 'preferences' | 'links') => onEdit ? (
        <button
            type="button"
            onClick={() => onEdit(section)}
            aria-label={`Edit ${section}`}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />Edit
        </button>
    ) : null;

    const actionButtons = (
        <>
            <Button variant="outline" size="sm" onClick={() => void handleShare()}>
                <Share2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                Share
            </Button>
            {isOwnProfile && !isPreview && (
                <Button asChild variant="outline" size="sm">
                    <Link href="/profile">
                        <Pencil className="h-4 w-4 shrink-0" aria-hidden="true" />
                        Edit profile
                    </Link>
                </Button>
            )}
        </>
    );

    return (
        <div className={cn('w-full bg-background text-foreground', !isPreview && 'min-h-screen')}>
            <a
                href="#profile-main"
                className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-foreground focus:ring-2 focus:ring-ring"
            >
                Skip to profile
            </a>

            {!isPreview && sections.length > 1 && (
                <nav
                    aria-label="On this page"
                    className="sticky top-0 z-10 bg-background/95 backdrop-blur-sm"
                >
                    <div className="mx-auto flex w-full max-w-3xl flex-wrap gap-1 px-4 py-2 sm:px-6">
                        {sections.map((section) => (
                            <a
                                key={section.id}
                                href={`#${section.id}`}
                                className="rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-muted [@media(hover:hover)_and_(pointer:fine)]:hover:text-foreground"
                            >
                                {section.label}
                            </a>
                        ))}
                    </div>
                </nav>
            )}

            <main id="profile-main" className={cn('mx-auto w-full px-4 pb-12 sm:px-6', !isPreview && 'max-w-3xl')}>
                <header className="flex flex-col gap-6 pb-6 pt-8 sm:flex-row sm:items-start sm:justify-between sm:pt-10">
                    <div className="flex items-start gap-4">
                        <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-muted sm:h-24 sm:w-24">
                            {profile.avatarUrl ? (
                                <Image
                                    src={profile.avatarUrl}
                                    alt=""
                                    width={96}
                                    height={96}
                                    className="h-full w-full object-cover"
                                    unoptimized
                                />
                            ) : (
                                <span className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                                    {initials}
                                </span>
                            )}
                        </div>
                        <div className="min-w-0">
                            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                                {displayName}
                            </h1>
                            <p className="mt-1 text-sm text-muted-foreground">@{user.username}</p>
                            {profile.headline && (
                                <p className="mt-3 text-base leading-snug text-foreground">{profile.headline}</p>
                            )}
                            <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                                {location && <span>{location}</span>}
                                {profile.gradYear && <span>Batch of {profile.gradYear}</span>}
                                {joinedLabel && <span>{joinedLabel}</span>}
                                {availabilityLabel && (
                                    <span className="inline-flex items-center gap-1.5 text-success">
                                        <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
                                        {availabilityLabel}
                                    </span>
                                )}
                            </p>
                        </div>
                    </div>
                    {editButton('identity')}
                    {isOwnProfile && typeof views === 'number' && (
                        <p className="inline-flex shrink-0 items-center gap-1.5 text-sm text-muted-foreground">
                            <Eye className="h-4 w-4" aria-hidden="true" />
                            <span className="tabular-nums">{views.toLocaleString()}</span> views
                        </p>
                    )}
                </header>

                <div className="flex flex-wrap items-center gap-2 py-2">
                    {actionButtons}
                </div>

                {!hasDetails && (
                    <p className="border-b border-border py-8 text-sm leading-relaxed text-muted-foreground">
                        This profile is still being filled in. Check back soon.
                    </p>
                )}

                {aboutLines.length > 0 && (
                    <ProfileSection id="about" edit={editButton('about')} title="About">
                        <div className="max-w-2xl space-y-3 text-base leading-relaxed text-muted-foreground">
                            {aboutLines.map((line, index) => <p key={index}>{line}</p>)}
                        </div>
                    </ProfileSection>
                )}

                {skills.length > 0 && (
                    <ProfileSection id="skills" edit={editButton('skills')} title="Skills">
                        <ul aria-label="Skills" className="flex flex-wrap gap-2">
                            {skills.map((skill) => (
                                <li key={skill}><SkillPill skill={skill} /></li>
                            ))}
                        </ul>
                    </ProfileSection>
                )}

                {projects.length > 0 && (
                    <ProfileSection id="projects" edit={editButton('links')} title="Projects">
                        <ul className="space-y-6">
                            {projects.map((project) => (
                                <li key={project.id || project.title} className="space-y-2">
                                    <h3 className="text-base font-semibold text-foreground">{project.title}</h3>
                                    {project.description && (
                                        <p className="text-sm leading-relaxed text-muted-foreground">{project.description}</p>
                                    )}
                                    {project.skills.length > 0 && (
                                        <ul aria-label={`Technologies used in ${project.title}`} className="flex flex-wrap gap-1.5">
                                            {project.skills.map((skill) => (
                                                <li key={skill}><SkillPill skill={skill} size="xs" /></li>
                                            ))}
                                        </ul>
                                    )}
                                    {(project.liveUrl || project.githubUrl) && (
                                        <div className="flex flex-wrap gap-x-5 gap-y-2 pt-1">
                                            {project.liveUrl && (
                                                <a
                                                    href={externalHref(project.liveUrl)}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-primary underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 [@media(hover:hover)_and_(pointer:fine)]:hover:underline"
                                                >
                                                    Live demo <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                                                </a>
                                            )}
                                            {project.githubUrl && (
                                                <a
                                                    href={externalHref(project.githubUrl)}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-primary underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 [@media(hover:hover)_and_(pointer:fine)]:hover:underline"
                                                >
                                                    Source code <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                                                </a>
                                            )}
                                        </div>
                                    )}
                                </li>
                            ))}
                        </ul>
                    </ProfileSection>
                )}

                {(githubContributions || pinnedRepos.length > 0) && (
                    <ProfileSection id="github" edit={editButton('links')} title="GitHub">
                        <div className="space-y-5">
                            {githubContributions && <GithubContributionChart data={githubContributions} />}
                            {pinnedRepos.length > 0 && (
                                <ul className="grid gap-3 sm:grid-cols-2" aria-label="Pinned repositories">
                                    {pinnedRepos.map((repo) => {
                                        const href = repo.html_url
                                            || (repo.name && extractGithubUsername(profile.githubUrl)
                                                ? `https://github.com/${extractGithubUsername(profile.githubUrl)}/${repo.name}`
                                                : null);
                                        if (!href) return null;
                                        return (
                                            <li key={repo.id}>
                                                <a
                                                    href={href}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="flex h-full flex-col gap-1.5 rounded-lg border border-border p-3.5 transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 [@media(hover:hover)_and_(pointer:fine)]:hover:border-primary/40"
                                                >
                                                    <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-primary">
                                                        <GitHubBrandIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                                                        <span className="truncate">{repo.name}</span>
                                                    </span>
                                                    {repo.description && (
                                                        <span className="line-clamp-2 text-sm text-muted-foreground">{repo.description}</span>
                                                    )}
                                                    <span className="mt-auto flex items-center gap-3 pt-1 text-xs text-muted-foreground">
                                                        {repo.language && (
                                                            <span className="inline-flex items-center gap-1.5">
                                                                <span className="h-2.5 w-2.5 rounded-full bg-primary/50" aria-hidden="true" />
                                                                {repo.language}
                                                            </span>
                                                        )}
                                                        {typeof repo.stargazers_count === 'number' && (
                                                            <span className="inline-flex items-center gap-1">
                                                                <Star className="h-3.5 w-3.5" aria-hidden="true" />
                                                                {repo.stargazers_count.toLocaleString('en-IN')}
                                                            </span>
                                                        )}
                                                    </span>
                                                </a>
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                        </div>
                    </ProfileSection>
                )}

                {hasEducation && (
                    <ProfileSection id="education" edit={editButton('education')} title="Education">
                        <dl className="space-y-4">
                            {educationRows.map((row) => (
                                <div key={row.label} className="grid gap-1 sm:grid-cols-2">
                                    <dt className="text-sm font-medium text-foreground">{row.label}</dt>
                                    <dd className="text-sm text-muted-foreground">
                                        {row.value}
                                        {row.meta && <span className="mt-0.5 block text-xs">{row.meta}</span>}
                                    </dd>
                                </div>
                            ))}
                        </dl>
                    </ProfileSection>
                )}

                {hasPreferences && (
                    <ProfileSection id="preferences" edit={editButton('preferences')} title="Preferences">
                        <dl className="grid gap-5 sm:grid-cols-2">
                            {workModes.length > 0 && (
                                <div>
                                    <dt className="text-xs font-medium text-muted-foreground">Work mode</dt>
                                    <dd className="mt-1 text-sm text-foreground">{workModes.join(', ')}</dd>
                                </div>
                            )}
                            {location && (
                                <div>
                                    <dt className="text-xs font-medium text-muted-foreground">Preferred location</dt>
                                    <dd className="mt-1 text-sm text-foreground">{location}</dd>
                                </div>
                            )}
                            {preferredRoles.length > 0 && (
                                <div>
                                    <dt className="text-xs font-medium text-muted-foreground">Preferred roles</dt>
                                    <dd className="mt-1 text-sm text-foreground">{preferredRoles.join(', ')}</dd>
                                </div>
                            )}
                            {interestedIn.length > 0 && (
                                <div>
                                    <dt className="text-xs font-medium text-muted-foreground">Interested in</dt>
                                    <dd className="mt-1 text-sm text-foreground">{interestedIn.join(', ')}</dd>
                                </div>
                            )}
                            {profile.openToRelocate && (
                                <div>
                                    <dt className="text-xs font-medium text-muted-foreground">Relocation</dt>
                                    <dd className="mt-1 text-sm text-foreground">Open to relocating</dd>
                                </div>
                            )}
                        </dl>
                    </ProfileSection>
                )}

                <ProfileSection id="contact" edit={editButton('links')} title="Contact">
                    <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                        <li className="sm:col-span-2">
                            <p className="text-xs font-medium text-muted-foreground">Profile link</p>
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                                <code className="min-w-0 break-all text-sm text-foreground">
                                    fresherflow.in/u/{user.username}
                                </code>
                                <Button variant="outline" size="sm" onClick={() => void handleCopyLink()}>
                                    {isCopied
                                        ? <Check className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                                        : <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />}
                                    {isCopied ? 'Copied' : 'Copy link'}
                                </Button>
                            </div>
                        </li>
                        {socialLinks.map((link) => (
                            <li key={link.key}>
                                <Button asChild variant="outline" size="sm" className="w-full">
                                    <a href={externalHref(link.url)} target="_blank" rel="noopener noreferrer">
                                        <link.Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                                        <span className="truncate">{link.label}</span>
                                        <ExternalLink className="ml-auto h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                    </a>
                                </Button>
                            </li>
                        ))}
                    </ul>
                </ProfileSection>

                <footer className="flex flex-wrap items-center justify-between gap-3 pt-6 text-sm text-muted-foreground">
                    <span>u/{user.username} · FresherFlow</span>
                    <Link
                        href="/jobs"
                        className="rounded-sm underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 [@media(hover:hover)_and_(pointer:fine)]:hover:text-foreground [@media(hover:hover)_and_(pointer:fine)]:hover:underline"
                    >
                        Browse fresher jobs
                    </Link>
                </footer>
            </main>

        </div>
    );
}
