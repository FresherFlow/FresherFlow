import Link from 'next/link';
import { ArrowRightIcon } from '@heroicons/react/24/outline';
import { LatestJobsList, type LatestJobItem } from './LatestJobsList';

export interface LiveBoardCounts {
    jobs: number;
    internships: number;
    walkins: number;
    govt: number;
}

interface LiveBoardProps {
    counts: LiveBoardCounts;
    total: number;
    latest: LatestJobItem[];
}

interface BoardTile {
    label: string;
    caption: string;
    href: string;
    count: number;
}

function Eyebrow({ children }: { children: React.ReactNode }) {
    return (
        <p className="flex items-center gap-2.5">
            <span aria-hidden className="h-4 w-1 rounded-full bg-primary" />
            <span className="text-sm font-semibold text-foreground">{children}</span>
        </p>
    );
}

/**
 * The board, one section below the hero: four live boards with real counts,
 * then the five most recent postings. Counts come from the feed, never
 * handwritten, and every row links onward the same way the boards do.
 */
export function LiveBoard({ counts, latest }: LiveBoardProps) {
    const tiles: BoardTile[] = [
        { label: 'Off-campus jobs', caption: 'Browse jobs', href: '/jobs', count: counts.jobs },
        { label: 'Internships', caption: 'Browse internships', href: '/jobs/internships', count: counts.internships },
        { label: 'Walk-in drives', caption: 'See drives', href: '/drives/walk-in', count: counts.walkins },
        { label: 'Government', caption: 'See govt jobs', href: '/govt', count: counts.govt },
    ];

    return (
        <section aria-labelledby="board-heading" className="border-b border-border">
            <div className="mx-auto w-full max-w-[1200px] px-5 py-14 sm:px-8 sm:py-20">
                <Eyebrow>The board, right now</Eyebrow>
                <h2 id="board-heading" className="mt-4 max-w-2xl text-balance font-display text-3xl font-bold tracking-tight sm:text-4xl">
                    Four boards, one place to check each morning.
                </h2>

                <div className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
                    {tiles.map((tile) => (
                        <Link prefetch={false}
                            key={tile.href}
                            href={tile.href}
                            className="group rounded-2xl border border-border bg-card p-5 shadow-sm transition-colors duration-150 ease-out hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            <span className="block font-display text-3xl font-bold tabular-nums tracking-tight">
                                {tile.count.toLocaleString('en-IN')}
                            </span>
                            <span className="mt-1 block text-sm font-medium text-muted-foreground">{tile.label}</span>
                            <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                                {tile.caption}
                                <ArrowRightIcon className="h-4 w-4 transition-transform duration-150 ease-out group-hover:translate-x-0.5 motion-reduce:transform-none" aria-hidden="true" />
                            </span>
                        </Link>
                    ))}
                </div>

                <div className="mt-6 overflow-hidden rounded-2xl border border-border-strong bg-card shadow-sm">
                    <LatestJobsList items={latest} />
                </div>
            </div>
        </section>
    );
}