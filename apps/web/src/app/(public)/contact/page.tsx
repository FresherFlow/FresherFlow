import type { Metadata } from 'next';
import Link from 'next/link';
import { LifeBuoy, ShieldCheck, Briefcase, type LucideIcon } from 'lucide-react';
import { ContactForm } from './_components/ContactForm';

export const metadata: Metadata = {
    title: 'Contact FresherFlow',
    description: 'Contact FresherFlow for support, feedback, listing questions, or collaboration.',
    alternates: {
        canonical: '/contact',
    },
};

interface RouteCard {
    icon: LucideIcon;
    title: string;
    value: string;
    href: string;
    note: string;
}

/* One address per job, so a message reaches the person who handles it. */
const ROUTES: RouteCard[] = [
    {
        icon: LifeBuoy,
        title: 'General support',
        value: 'support@fresherflow.in',
        href: 'mailto:support@fresherflow.in',
        note: 'Login problems, listing issues, and general platform questions.',
    },
    {
        icon: ShieldCheck,
        title: 'Privacy requests',
        value: 'privacy@fresherflow.in',
        href: 'mailto:privacy@fresherflow.in',
        note: 'To see, correct or delete your personal data, or raise a privacy grievance.',
    },
    {
        icon: Briefcase,
        title: 'Business & partnerships',
        value: 'hello@fresherflow.in',
        href: 'mailto:hello@fresherflow.in',
        note: 'Hiring partnerships, sourcing, and collaboration requests.',
    },
];

export default function ContactPage() {
    return (
        <main className="mx-auto w-full max-w-280 px-6 pb-24 pt-16">
            <p className="flex items-center gap-2.5">
                <span aria-hidden className="h-4 w-1 rounded-full bg-primary" />
                <span className="text-sm font-semibold text-foreground">Contact us</span>
            </p>

            <h1 className="mt-6 max-w-2xl text-balance ff-leading-display font-display text-4xl font-bold tracking-tight sm:text-5xl">
                Reach the FresherFlow team.
            </h1>

            <p className="mt-5 max-w-2xl text-lg leading-relaxed text-muted-foreground text-pretty">
                If something is broken, unclear, or missing, tell us. If you want to work with us,
                tell us that too. We would rather hear specific feedback than let users get stuck.
            </p>

            <div className="mt-12 grid items-start gap-6 lg:grid-cols-5">
                {/* Routes — pick the right door, or use the form. */}
                <div className="space-y-4 lg:col-span-2">
                    {ROUTES.map((route) => {
                        const Icon = route.icon;
                        return (
                            <a
                                key={route.title}
                                href={route.href}
                                className="group block rounded-2xl border border-border-strong bg-card p-6 shadow-sm transition-colors duration-150 ease-out hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted text-foreground">
                                    <Icon className="h-5 w-5" aria-hidden="true" />
                                </div>
                                <div className="mt-4 font-record text-xs uppercase tracking-wider text-muted-foreground">
                                    {route.title}
                                </div>
                                <div className="mt-1.5 break-all text-base font-bold text-foreground transition-colors group-hover:text-primary">
                                    {route.value}
                                </div>
                                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{route.note}</p>
                            </a>
                        );
                    })}
                </div>

                {/* Form — composes a real email, stores nothing. */}
                <div className="rounded-2xl border border-border-strong bg-card p-6 shadow-sm sm:p-8 lg:col-span-3">
                    <h2 className="text-lg font-bold text-foreground">Write to us</h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                        Pick a topic and write your message — it opens in your email app, addressed and ready.
                    </p>
                    <div className="mt-6">
                        <ContactForm />
                    </div>
                </div>
            </div>

            {/* fastest paths — same hairline grid */}
            <div className="mt-14">
                <div className="font-record text-xs uppercase tracking-widest text-muted-foreground">
                    Faster inside the product
                </div>
                <div className="mt-4 grid gap-px border border-border bg-border sm:grid-cols-2">
                    <Link href="/account?tab=feedback" className="group bg-card px-6 py-5 transition-colors duration-150 ease-out hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
                        <div className="text-sm font-bold text-foreground group-hover:text-primary">
                            Feedback page
                        </div>
                        <p className="mt-1.5 text-sm text-muted-foreground">
                            Share bugs, missing features, or product suggestions directly.
                        </p>
                    </Link>
                    <Link href="/contribute" className="group bg-card px-6 py-5 transition-colors duration-150 ease-out hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
                        <div className="text-sm font-bold text-foreground group-hover:text-primary">
                            Submit a job link
                        </div>
                        <p className="mt-1.5 text-sm text-muted-foreground">
                            Send us roles you want reviewed and added to the platform.
                        </p>
                    </Link>
                </div>
            </div>

            <p className="mt-10 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                Beware of anyone asking you to pay for a job or an interview using our name.
                FresherFlow never charges candidates — report it to{' '}
                <a href="mailto:support@fresherflow.in" className="font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    support@fresherflow.in
                </a>.
            </p>
        </main>
    );
}