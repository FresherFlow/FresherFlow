/* Band colours are plain CSS variables (--ff-band-*), referenced as var()
   utilities on the closing band — same pattern as SiteFooter. */
/* eslint-disable shadcn/no-arbitrary-values */
import type { Metadata } from 'next';
import Link from 'next/link';
import { GitHubBrandIcon, LinkedInBrandIcon, XBrandIcon } from '@/features/navigation/SocialSidebar';
import { Button } from '@/ui/Button';

export const metadata: Metadata = {
    // `absolute`: the title names the brand already, and the root layout's
    // "%s | FresherFlow" template was appending a second suffix.
    title: { absolute: 'About FresherFlow' },
    description:
        'FresherFlow is a community of freshers who share opportunities, discuss hiring, and keep each other informed — so no fresher applies blind.',
    alternates: {
        canonical: '/about',
    },
    openGraph: {
        title: 'About FresherFlow',
        description:
            'FresherFlow is a community of freshers who share opportunities, discuss hiring, and keep each other informed — so no fresher applies blind.',
        url: '/about',
        type: 'website',
    },
};

/* One eyebrow rhythm for the whole page: navy bar + sentence-case label. */
function Eyebrow({ children }: { children: React.ReactNode }) {
    return (
        <p className="flex items-center gap-2.5">
            <span aria-hidden className="h-4 w-1 rounded-full bg-primary" />
            <span className="text-sm font-semibold text-foreground">{children}</span>
        </p>
    );
}

const founderSocialLinks = [
    {
        label: 'LinkedIn',
        href: 'https://www.linkedin.com/in/Mukesh-Cheekatla',
        icon: LinkedInBrandIcon,
    },
    {
        label: 'GitHub',
        href: 'https://github.com/MukeshCheekatla',
        icon: GitHubBrandIcon,
    },
    {
        label: 'X (Twitter)',
        href: 'https://x.com/mukeshdotdev',
        icon: XBrandIcon,
    },
] as const;

/**
 * About is deliberately short: why this exists, and who made it.
 * Everything else lives where it belongs — boards, app, community and
 * socials are in the header/footer, rules in Terms, data in Privacy.
 */
export default function AboutPage() {
    return (
        <div className="w-full bg-background text-foreground">
            {/* Hero */}
            <section className="mx-auto w-full max-w-280 px-6 pt-16 sm:pt-20">
                <Eyebrow>About FresherFlow</Eyebrow>
                <h1 className="mt-6 max-w-3xl text-balance font-display text-4xl font-bold ff-leading-display tracking-tight sm:text-5xl">
                    Your first job, without the noise, the fees, or the guesswork.
                </h1>
                <p className="mt-5 max-w-2xl text-lg leading-relaxed text-muted-foreground text-pretty">
                    FresherFlow is a community of freshers who share opportunities, discuss hiring,
                    and keep each other informed — so no fresher applies blind.
                </p>
                <div className="mt-8 flex flex-wrap items-center gap-3">
                    <Button asChild>
                        <Link href="/jobs">Browse jobs</Link>
                    </Button>
                    <Button asChild variant="outline">
                        <Link href="/login?intent=signup">Create your profile</Link>
                    </Button>
                </div>
                <p className="mt-6 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                    <span className="font-semibold text-foreground tabular-nums">₹0</span> candidate fees
                    <span aria-hidden className="text-muted-foreground/50">·</span>
                    Official source links
                    <span aria-hidden className="text-muted-foreground/50">·</span>
                    Community moderated
                </p>
            </section>

            {/* Why it exists */}
            <section className="mx-auto grid w-full max-w-280 gap-8 px-6 py-16 sm:py-20 lg:ff-story-cols lg:gap-16">
                <div>
                    <Eyebrow>Why it exists</Eyebrow>
                    <h2 className="mt-4 font-display text-3xl font-bold tracking-tight">
                        The first job search should not feel like a trap.
                    </h2>
                </div>
                <div className="space-y-6 text-base leading-relaxed text-muted-foreground sm:text-lg">
                    <p>
                        Every year, millions of college graduates in India begin the search for
                        their first off-campus job. Too many meet a market built on anxiety: some
                        intermediaries charge fees just to be considered for an interview, unofficial
                        channels share clickbait links that bounce through ad redirects to dead
                        pages, and stale listings stay clickable long after a role has closed.
                    </p>
                    <p>
                        The information exists. It is scattered, unverified, and hard to trust.
                        So listings here link to the employer’s own application page, carry their
                        source, and are shaped by the freshers discussing them — what the rounds
                        were like, what the pay actually is, and when a drive really happens.
                    </p>
                    <blockquote className="border-l-2 border-primary pl-5 text-xl font-medium leading-relaxed text-foreground">
                        Finding your first job should be about your skills, curiosity, and
                        preparation — not about guessing which link still works.
                    </blockquote>
                    <p>
                        FresherFlow is free for candidates and stays that way. We reject paid
                        training packages, paid interview guarantees, and anyone asking a fresher
                        to pay to apply.
                    </p>
                </div>
            </section>

            {/* The creator */}
            <section className="border-t border-border">
                <div className="mx-auto grid w-full max-w-280 gap-10 px-6 py-16 sm:py-20 lg:ff-story-cols lg:gap-16">
                    <div>
                        <Eyebrow>The creator</Eyebrow>
                        <h2 className="mt-4 font-display text-3xl font-bold tracking-tight">
                            Built by one fresher, for freshers.
                        </h2>
                        <p className="mt-6 text-base font-bold">Mukesh Cheekatla</p>
                        <p className="mt-1 text-sm text-muted-foreground">Creator &amp; Lead Maintainer, FresherFlow</p>
                        <div className="mt-5 flex items-center gap-2">
                            {founderSocialLinks.map((social) => {
                                const Icon = social.icon;
                                return (
                                    <a
                                        key={social.label}
                                        href={social.href}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        aria-label={`Mukesh Cheekatla on ${social.label}`}
                                        className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card text-muted-foreground transition-colors duration-150 ease-out ff-press motion-reduce:transform-none hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                        <Icon className="h-4 w-4" aria-hidden="true" />
                                    </a>
                                );
                            })}
                        </div>
                    </div>
                    <div className="space-y-5 text-base leading-relaxed text-muted-foreground">
                        <p className="text-lg leading-relaxed text-foreground">
                            I started FresherFlow because I watched too many talented classmates and juniors get overwhelmed by the chaos of off-campus hiring. When you don&apos;t have a tier-1 college tag or an immediate referral network, the entry-level hiring market can feel like an insurmountable wall.
                        </p>
                        <p>
                            Our goal with FresherFlow is simple: to level the playing field. Whether you studied at a state university, a local college, or learned to code entirely on your own, you deserve direct access to official company openings without anyone demanding a cut or misleading you.
                        </p>
                        <p>
                            FresherFlow is built and maintained by me, with the community sharing
                            listings and flagging what has gone stale. It will remain free and
                            focused on freshers. Thank you to every community member and contributor
                            who shares opportunities and helps keep this platform current.
                        </p>
                    </div>
                </div>
            </section>

            {/* Closing band */}
            <section className="ff-band border-t border-[var(--ff-band-line)]">
                <div className="mx-auto w-full max-w-280 px-6 py-16 sm:py-20">
                    <h2 className="max-w-2xl text-balance font-display text-3xl font-bold leading-tight tracking-tight text-[var(--ff-band-ink)] sm:text-4xl">
                        Your first application should take minutes, not weeks of digging.
                    </h2>
                    <p className="mt-4 max-w-xl text-base leading-relaxed text-[var(--ff-band-muted)]">
                        Browse what the community has shared today, or add the opening you found
                        so the next fresher does not have to dig for it.
                    </p>
                    <div className="mt-8 flex flex-wrap gap-3">
                        <Link href="/jobs" className="ff-btn ff-band-btn">
                            Browse jobs
                        </Link>
                        <Link href="/contribute" className="ff-btn ff-band-btn-outline">
                            Contribute a job
                        </Link>
                    </div>
                </div>
            </section>
        </div>
    );
}