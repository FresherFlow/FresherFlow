import Link from 'next/link';
import { Button } from '@/ui/Button';

/**
 * First viewport: the statement, a live count, and a way into the board.
 *
 * Centered like the SaaS pages this follows: one thought, one search, one
 * row of quick paths. The search is a plain GET form — `/jobs` already reads
 * `q` and `location` from the URL, so submitting lands on a filtered board
 * with no client state to hydrate first.
 */

interface HeroSectionProps {
    newToday: number;
    total: number;
    /** Top feed locations for the native suggestions list (no client fetch). */
    locations: string[];
}

const QUICK_PATHS: Array<{ label: string; href: string }> = [
    { label: 'Internships', href: '/jobs/internships' },
    { label: 'Walk-ins today', href: '/drives/walk-in' },
    { label: 'Remote', href: '/jobs/remote' },
    { label: 'Govt jobs', href: '/govt' },
];

const fieldWrapClass = 'min-w-0 flex-1 rounded-lg px-3 py-1.5 focus-within:ring-2 focus-within:ring-primary/40';
const fieldLabelClass = 'block text-xs font-medium text-muted-foreground';
const fieldInputClass =
    'w-full bg-transparent pt-0.5 text-base text-foreground outline-none placeholder:text-muted-foreground';

export function HeroSection({ newToday, total, locations }: HeroSectionProps) {
    return (
        <section className="border-b border-border">
            <div className="mx-auto max-w-[1200px] px-5 pb-14 pt-14 text-center sm:px-8 sm:pb-20 sm:pt-24">
                <p className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 text-meta text-muted-foreground">
                    <span aria-hidden className="h-2 w-2 rounded-full bg-success" />
                    <span className="tabular-nums">{total.toLocaleString('en-IN')}</span> live roles
                    {newToday > 0 && (
                        <>
                            <span aria-hidden>·</span>
                            <span className="tabular-nums">{newToday.toLocaleString('en-IN')}</span> added today
                        </>
                    )}
                </p>

                <h1 className="ff-leading-display mx-auto mt-7 max-w-[680px] text-balance font-display text-5xl font-bold tracking-tight sm:text-6xl">
                    Your career, one flow.
                </h1>

                <p className="mx-auto mt-5 max-w-[560px] text-pretty text-lg leading-relaxed text-muted-foreground">
                    Fresher jobs, without the noise — off-campus roles, internships, walk-in drives
                    and government vacancies in one place. Every listing opens the employer&apos;s
                    own page.
                </p>

                <form
                    action="/jobs"
                    method="get"
                    className="mx-auto mt-9 flex max-w-[760px] flex-col gap-2 rounded-2xl border border-border bg-card p-2 text-left shadow-sm sm:flex-row sm:items-center"
                >
                    <div className={fieldWrapClass}>
                        <label htmlFor="hero-q" className={fieldLabelClass}>
                            Role or company
                        </label>
                        <input
                            id="hero-q"
                            name="q"
                            type="text"
                            autoComplete="off"
                            placeholder="e.g. Data Analyst"
                            className={fieldInputClass}
                        />
                    </div>
                    <div className={fieldWrapClass}>
                        <label htmlFor="hero-location" className={fieldLabelClass}>
                            City
                        </label>
                        <input
                            id="hero-location"
                            name="location"
                            type="text"
                            autoComplete="off"
                            list="hero-location-suggestions"
                            placeholder="Bengaluru or Remote"
                            className={fieldInputClass}
                        />
                        <datalist id="hero-location-suggestions">
                            {locations.map((location) => (
                                <option key={location} value={location} />
                            ))}
                        </datalist>
                    </div>
                    <div className="sm:w-auto">
                        <Button type="submit" className="w-full">
                            Search jobs
                        </Button>
                    </div>
                </form>

                <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-meta text-muted-foreground">
                    <span>Popular:</span>
                    {QUICK_PATHS.map((path) => (
                        <Link prefetch={false}
                            key={path.href}
                            href={path.href}
                            className="rounded-full border border-border bg-card px-3 py-1.5 transition-colors duration-150 ease-out hover:border-primary/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            {path.label}
                        </Link>
                    ))}
                </div>
            </div>
        </section>
    );
}