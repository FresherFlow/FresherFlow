import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { ExternalLink } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import { profileApi } from '@/lib/api/client';
import { cn } from '@/ui/cn';
import PublicProfileClient from '@/features/profile/components/public/PublicProfileClient';
import { ProfileSectionCard } from '@/features/profile/components/sections/ProfileSectionCard';
import { Button } from '@/ui/Button';
import { toPublicProfile, toPublicProfileData } from '@/features/profile/mapToPublicProfile';
import { MAX_SKILLS } from '@/features/profile/profileConstants';

/**
 * The public page inside the editor as ONE card, with no framed bands inside it.
 *
 * The card owns the title, the link, the directory switch and the preview. The page itself
 * draws only hairlines, so nothing here gets a second frame. Rendering the real component
 * keeps the preview from drifting from what a visitor sees.
 */
export function ProfilePreviewCard() {
    const { user, profile, updateProfileState, refreshProfile } = useAuth();
    const [savingDirectory, setSavingDirectory] = useState(false);

    const publicProfileData = useMemo(
        () => toPublicProfileData(toPublicProfile(profile, user)),
        [profile, user],
    );

    const inDirectory = Boolean(profile?.openToRecruiters);
    const skillCount = profile?.skills?.length ?? 0;
    const pagePath = user?.username ? `/u/${user.username}` : null;

    const setDirectory = async (next: boolean) => {
        if (savingDirectory || next === inDirectory) return;
        setSavingDirectory(true);
        try {
            await profileApi.updateProfile({ openToRecruiters: next });
            updateProfileState({ openToRecruiters: next });
            await refreshProfile().catch(() => undefined);
            toast.success(next ? 'You are listed in the recruiter directory.' : 'You are no longer listed.');
        } catch {
            toast.error('Could not save that setting. Try again.');
        } finally {
            setSavingDirectory(false);
        }
    };

    return (
        <ProfileSectionCard
            title="Public page"
            description="What visitors see when they open your link."
            className="overflow-hidden"
            action={pagePath ? (
                <Button variant="outline" size="chip" asChild>
                    <a href={pagePath} target="_blank" rel="noopener noreferrer">
                        Open page
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    </a>
                </Button>
            ) : undefined}
        >
            <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                    <code className="min-w-0 flex-1 break-all font-mono text-sm text-muted-foreground">
                        {user?.username ? `fresherflow.in/u/${user.username}` : 'Claim a username to get a URL'}
                    </code>
                    <button
                        type="button"
                        role="switch"
                        aria-checked={inDirectory}
                        disabled={savingDirectory}
                        onClick={() => void setDirectory(!inDirectory)}
                        className={cn(
                            'inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors duration-150 ease-out disabled:cursor-not-allowed',
                            inDirectory
                                ? 'border-success/30 bg-success/10 text-success'
                                : 'border-border bg-card text-muted-foreground hover:text-foreground',
                            savingDirectory && 'opacity-60',
                        )}
                    >
                        <span
                            className={cn(
                                'h-1.5 w-1.5 shrink-0 rounded-full',
                                inDirectory ? 'bg-success' : 'bg-muted-foreground/50',
                            )}
                            aria-hidden="true"
                        />
                        {savingDirectory ? 'Saving…' : inDirectory ? 'In directory' : 'Not listed'}
                    </button>
                </div>

                <p className="text-xs text-muted-foreground">
                    Listing puts your profile in the recruiter directory. Your public link works either way.
                </p>

                <PublicProfileClient data={publicProfileData} variant="preview" />

                {skillCount > MAX_SKILLS && (
                    <p className="text-xs text-warning">
                        {skillCount} skills saved, but only the first {MAX_SKILLS} are used for matching.
                    </p>
                )}
            </div>
        </ProfileSectionCard>
    );
}
