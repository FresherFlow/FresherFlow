import { Fragment } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth/AuthContext';
import { UsernameGate } from '@/features/auth/components/ProfileGate';
import {
    UserIcon,
    Cog6ToothIcon,
    PaintBrushIcon,
    UserPlusIcon,
    ChatBubbleLeftRightIcon,
    ChevronRightIcon,
    CpuChipIcon,
} from '@heroicons/react/24/outline';

const SECTIONS = [
    { key: 'profile', title: 'Profile', description: 'Candidate details, skills, education and links.', href: '/profile', Icon: UserIcon },
    { key: 'settings', title: 'Account Settings', description: 'Credentials, active sessions and danger zone.', href: '/account?tab=settings', Icon: Cog6ToothIcon },
    { key: 'appearance', title: 'Appearance', description: 'Sidebar style: inset, floating or standard.', href: '/account?tab=appearance', Icon: PaintBrushIcon },
    { key: 'connected', title: 'Connected apps', description: 'AI assistants connected to your account.', href: '/account?tab=connected', Icon: CpuChipIcon },
    { key: 'referral', title: 'Referrals', description: 'Invite friends and track referral rewards.', href: '/account?tab=referral', Icon: UserPlusIcon },
    { key: 'feedback', title: 'Feedback', description: 'Report issues and suggest improvements.', href: '/account?tab=feedback', Icon: ChatBubbleLeftRightIcon },
] as const;

function AccountOverviewContent() {
    const { user } = useAuth();
    return (
        <div className="w-full max-w-2xl mx-auto px-4 py-6 md:py-8 space-y-6">
            <div className="border-b border-border/40 pb-4">
                <h1 className="text-xl md:text-2xl font-bold tracking-tight text-foreground">Your account</h1>
                <p className="text-xs text-muted-foreground mt-0.5">
                    Signed in as {user?.email || `@${user?.username || 'candidate'}`}
                </p>
            </div>
            <section className="bg-card border border-border/70 rounded-2xl shadow-xs overflow-hidden">
                {SECTIONS.map(({ key, title, description, href, Icon }, index) => (
                    <Fragment key={key}>
                        <Link href={href} className={`flex items-center gap-3 px-5 py-4 transition-colors hover:bg-muted/50 ${index > 0 ? 'border-t border-border/40' : ''}`}>
                            <span className="flex size-9 items-center justify-center rounded-xl border border-border bg-muted/50 shrink-0">
                                <Icon className="size-4 text-muted-foreground" />
                            </span>
                            <span className="flex-1 min-w-0">
                                <span className="text-sm font-bold text-foreground block">{title}</span>
                                <span className="text-xs text-muted-foreground block truncate">{description}</span>
                            </span>
                            <ChevronRightIcon className="size-4 text-muted-foreground shrink-0" />
                        </Link>
                    </Fragment>
                ))}
            </section>
        </div>
    );
}

export default function AccountOverview() {
    return (
        <UsernameGate>
            <AccountOverviewContent />
        </UsernameGate>
    );
}
