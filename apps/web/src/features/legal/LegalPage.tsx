import Link from 'next/link';
import { ChevronDownIcon } from '@heroicons/react/24/outline';
import { Button } from '@/ui/Button';

/**
 * Shared layout for /privacy and /terms.
 *
 * One structure, so the two pages cannot drift into different typography or
 * section rhythm. The copy is data; the layout owns measure, hierarchy and the
 * cross-link.
 *
 * The proven legal-page shape (Vercel/Stripe pattern): one reading column at
 * a true text measure, a sticky contents rail beside it on wide screens, and
 * a collapsible contents block above the clauses on small ones. Headings
 * carry their number inline instead of spending a column on it, so the body
 * starts under the title and nothing is wasted.
 */

export type LegalSection = {
    n: string;
    title: string;
    body: string;
    points?: readonly string[];
};

/** Stable in-page anchor: `04-billing-and-payments`. */
function sectionId(section: LegalSection): string {
    const slug = section.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return `${section.n}-${slug}`;
}

function TocLinks({ sections }: { sections: readonly LegalSection[] }) {
    return (
        <ol className="space-y-1 border-l border-border">
            {sections.map((section) => (
                <li key={section.n}>
                    <a
                        href={`#${sectionId(section)}`}
                        className="-ml-px block border-l border-transparent py-1 pl-3 text-meta leading-snug text-muted-foreground transition-colors duration-150 ease-out hover:border-primary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        {section.title}
                    </a>
                </li>
            ))}
        </ol>
    );
}

interface LegalPageProps {
    title: string;
    intro: string;
    updated: string;
    /** Three plain sentences a reader can leave with (used when no glance table is given). */
    summary?: readonly string[];
    /** At-a-glance rows (label → one-line fact), rendered in the summary card instead of bullets. */
    glance?: readonly { label: string; value: string }[];
    sections: readonly LegalSection[];
    contactEmail: string;
    crossLink: { href: string; label: string };
}

export function LegalPage({
    title,
    intro,
    updated,
    summary,
    glance,
    sections,
    contactEmail,
    crossLink,
}: LegalPageProps) {
    return (
        <main className="mx-auto w-full max-w-6xl px-5 pb-20 pt-12 sm:px-8 sm:pb-24 sm:pt-16">
            <div className="lg:grid lg:ff-legal-cols lg:gap-14">
                {/* Contents rail — wide screens only, sticky beside the measure. */}
                <aside className="hidden lg:block">
                    <div className="sticky top-24">
                        <h2 className="text-sm font-semibold text-foreground">On this page</h2>
                        <div className="mt-3">
                            <TocLinks sections={sections} />
                        </div>
                    </div>
                </aside>

                <article className="min-w-0 max-w-2xl">
                    <p className="flex items-center gap-2.5">
                        <span aria-hidden className="h-4 w-1 rounded-full bg-primary" />
                        <span className="text-sm font-semibold text-foreground">Legal</span>
                    </p>

                    <h1 className="mt-5 text-balance font-display text-4xl font-bold ff-leading-display tracking-tight text-foreground sm:text-5xl">
                        {title}
                    </h1>

                    <p className="mt-4 text-meta text-muted-foreground">
                        Last updated {updated}
                    </p>

                    <p className="mt-5 text-lg leading-relaxed text-muted-foreground text-pretty">
                        {intro}
                    </p>

                    {/* The short version, before the long one. */}
                    <section
                        aria-labelledby="legal-summary"
                        className="mt-8 rounded-2xl border border-border-strong bg-card p-5 shadow-sm sm:p-6"
                    >
                        <h2 id="legal-summary" className="text-sm font-semibold text-foreground">
                            In short
                        </h2>
                        {glance ? (
                            <dl className="mt-2">
                                {glance.map((row) => (
                                    <div
                                        key={row.label}
                                        className="grid gap-0.5 border-t border-border/70 py-2.5 first:border-t-0 sm:ff-glance-cols sm:gap-4"
                                    >
                                        <dt className="text-sm font-semibold text-foreground">{row.label}</dt>
                                        <dd className="text-sm leading-relaxed text-muted-foreground text-pretty">{row.value}</dd>
                                    </div>
                                ))}
                            </dl>
                        ) : summary ? (
                            <ul className="mt-3 space-y-2">
                                {summary.map((line) => (
                                    <li
                                        key={line}
                                        className="flex gap-2.5 text-sm leading-relaxed text-foreground text-pretty"
                                    >
                                        <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                                        <span>{line}</span>
                                    </li>
                                ))}
                            </ul>
                        ) : null}
                    </section>

                    {/* Contents — small screens get a collapsible block instead of a rail. */}
                    <details className="group mt-6 rounded-2xl border border-border bg-card lg:hidden">
                        <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                            On this page
                            <ChevronDownIcon className="h-4 w-4 text-muted-foreground transition-transform duration-200 ease-out group-open:rotate-180 motion-reduce:transform-none" aria-hidden="true" />
                        </summary>
                        <div className="border-t border-border px-5 py-4">
                            <TocLinks sections={sections} />
                        </div>
                    </details>

                    <div className="mt-4">
                        {sections.map((section) => (
                            <section
                                key={section.n}
                                id={sectionId(section)}
                                className="scroll-mt-24 border-t border-border py-8 first:border-t-0"
                            >
                                <h2 className="text-balance text-xl font-semibold leading-snug text-foreground sm:text-2xl">
                                    <span className="mr-3 font-record text-base font-semibold tabular-nums text-muted-foreground">
                                        {section.n}
                                    </span>
                                    {section.title}
                                </h2>
                                <p className="mt-4 text-base leading-relaxed text-muted-foreground text-pretty">
                                    {section.body}
                                </p>
                                {section.points ? (
                                    <ul className="mt-4 list-disc space-y-2 pl-5 text-base leading-relaxed text-muted-foreground marker:text-primary">
                                        {section.points.map((point) => (
                                            <li key={point.slice(0, 32)}>{point}</li>
                                        ))}
                                    </ul>
                                ) : null}
                            </section>
                        ))}
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-surface-sunken p-5 sm:p-6">
                        <div>
                            <p className="text-sm font-semibold text-foreground">Questions about this page?</p>
                            <p className="mt-1 text-sm text-muted-foreground">
                                Write to{' '}
                                <a
                                    href={`mailto:${contactEmail}`}
                                    className="font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                    {contactEmail}
                                </a>{' '}
                                and a person will reply.
                            </p>
                        </div>
                        <Button asChild variant="outline">
                            <Link href={crossLink.href}>{crossLink.label}</Link>
                        </Button>
                    </div>
                </article>
            </div>
        </main>
    );
}