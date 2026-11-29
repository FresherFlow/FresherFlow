import type { OpportunityCardDTO } from '@fresherflow/types';
import { HeroFlow, type HeroFlowCounts } from './HeroFlow';
import { LatestJobsList } from './LatestJobsList';

export type LiveBoardCounts = HeroFlowCounts;

interface LiveBoardProps {
    counts: LiveBoardCounts;
    total: number;
    latest: OpportunityCardDTO[];
}

/**
 * The board, one section below the fold.
 *
 * Replaces two separate bands (a four row board index and a "new jobs daily"
 * proof block) with the same information in one place: how much is here on the
 * left, the five most recent postings on the right. Counts are read from the
 * feed, never written by hand.
 */
export function LiveBoard({ counts, total, latest }: LiveBoardProps) {
    return (
        <section aria-labelledby="board-heading" className="border-b border-border">
            <div className="mx-auto max-w-[1200px] px-5 sm:px-8 py-10 sm:py-20">
                <div className="grid gap-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-16">
                    <div>
                        <h2 id="board-heading" className="ff-h2 font-display">
                            The board, right now.
                        </h2>
                        <p className="ff-body-3 ff-measure mt-4 text-muted-foreground">
                            Four boards, fed by the community and refreshed when something is
                            published. Every posting links to the employer&apos;s own page. No
                            account is needed to read the board.
                        </p>

                        <div className="mt-8">
                            <HeroFlow counts={counts} total={total} />
                        </div>
                    </div>

                    <div className="ff-surface overflow-hidden rounded-2xl">
                        <LatestJobsList jobs={latest} />
                    </div>
                </div>
            </div>
        </section>
    );
}
