import Link from 'next/link';

/**
 * The last argument before the footer: three rules in three cards, then the
 * closing band. No repeated paragraphs — the hero and board above already
 * said these things; here they are the commitments, numbered.
 */
const RULES = [
    {
        number: '01',
        title: "Every link opens the employer's page",
        detail: 'No screenshots, no resellers, no redirect chains. Check the source before you apply or travel.',
    },
    {
        number: '02',
        title: 'Free, and stays free',
        detail: '₹0 candidate fees, forever. We reject paid training packages and paid interview guarantees.',
    },
    {
        number: '03',
        title: 'Ask the people who already applied',
        detail: 'Every listing carries its own discussion — rounds, pay and timelines from freshers.',
    },
] as const;

export function ClaimsSection() {
    return (
        <section aria-labelledby="claims-heading" className="border-b border-border">
            <div className="mx-auto w-full max-w-[1200px] px-5 py-14 sm:px-8 sm:py-20">
                <p className="flex items-center gap-2.5">
                    <span aria-hidden className="h-4 w-1 rounded-full bg-primary" />
                    <span className="text-sm font-semibold text-foreground">Three rules the board runs on</span>
                </p>
                <h2 id="claims-heading" className="mt-4 max-w-2xl text-balance font-display text-3xl font-bold tracking-tight sm:text-4xl">
                    Built so a fresher can trust the next click.
                </h2>

                <div className="mt-10 grid gap-3 md:grid-cols-3">
                    {RULES.map((rule) => (
                        <div key={rule.number} className="rounded-2xl border border-border bg-card p-6 shadow-sm">
                            <span className="font-record text-meta font-semibold tabular-nums text-muted-foreground">
                                {rule.number}
                            </span>
                            <h3 className="mt-3 text-base font-bold">{rule.title}</h3>
                            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{rule.detail}</p>
                        </div>
                    ))}
                </div>

                <p className="mt-8 text-meta text-muted-foreground">
                    Still deciding?{' '}
                    <Link prefetch={false} href="/faq" className="font-semibold text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        Read the questions
                    </Link>
                    .
                </p>

                <div className="ff-band mt-10 rounded-2xl px-6 py-10 sm:mt-14 sm:px-10 sm:py-12">
                    <p className="max-w-[680px] text-balance font-display text-2xl font-bold leading-tight tracking-tight sm:text-3xl">
                        Free, open, and nothing to cancel. Start with today&apos;s openings.
                    </p>
                    <p className="mt-3 max-w-[560px] text-sm leading-relaxed opacity-70">
                        No account needed to read the board — create one only to save roles,
                        track applications and set alerts.
                    </p>
                    <div className="mt-7">
                        <Link prefetch={false} href="/jobs" className="ff-btn ff-band-btn">
                            Browse jobs
                        </Link>
                    </div>
                </div>
            </div>
        </section>
    );
}