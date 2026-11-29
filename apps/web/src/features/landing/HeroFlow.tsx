import type { CSSProperties } from 'react';

/**
 * First impression: four pinned slips of live counts on one board. Every
 * number comes from the live feed; nothing here is invented.
 */
export interface HeroFlowCounts {
    jobs: number;
    internships: number;
    walkins: number;
    govt: number;
}

const SOURCES: Array<{ key: keyof HeroFlowCounts; label: string }> = [
    { key: 'jobs', label: 'Off campus jobs' },
    { key: 'internships', label: 'Internships' },
    { key: 'walkins', label: 'Walk-in drives' },
    { key: 'govt', label: 'Government' },
];

export function HeroFlow({ counts, total }: { counts: HeroFlowCounts; total: number }) {
    return (
        <div className="ff-flow-board" aria-label="Four live boards on one FresherFlow board">
            <div className="ff-flow-sources">
                {SOURCES.map(({ key, label }, index) => (
                    <div className="ff-flow-source" key={key} style={{ '--flow-index': index } as CSSProperties}>
                        <span className="ff-flow-label">{label}</span>
                        <span className="ff-flow-count tabular-nums">{counts[key].toLocaleString('en-IN')}</span>
                        <span className="ff-flow-rail" aria-hidden>
                            <span className="ff-flow-dot" />
                        </span>
                    </div>
                ))}
            </div>
            <div className="ff-flow-target">
                <span className="ff-flow-stamp">Live board</span>
                <span className="ff-flow-target-label">One board</span>
                <span className="ff-flow-target-count tabular-nums">{total.toLocaleString('en-IN')}</span>
                <span className="ff-flow-target-note">roles to browse</span>
            </div>
        </div>
    );
}
