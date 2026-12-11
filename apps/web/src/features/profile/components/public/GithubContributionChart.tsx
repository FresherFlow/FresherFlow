import type { GithubContributionsData } from '@/features/profile/publicProfile';

/**
 * GitHub-style contribution calendar (last 52 weeks) rendered as SVG.
 *
 * Intensity bands are quarters of this user's own busiest day, which is how
 * GitHub shades its graph. Cells paint with the success token at stepped
 * opacities so the chart follows the site theme instead of hard-coded
 * GitHub greens. Every cell carries a native <title> tooltip; the whole
 * graph is one labelled image for assistive tech.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const LEVEL_OPACITY = [1, 0.35, 0.55, 0.8, 1] as const;

function intensityLevel(count: number, max: number): number {
    if (count <= 0) return 0;
    if (count <= max * 0.25) return 1;
    if (count <= max * 0.5) return 2;
    if (count <= max * 0.75) return 3;
    return 4;
}

export default function GithubContributionChart({ data }: { data: GithubContributionsData }) {
    const { weeks, totalContributions, publicRepos, followers } = data;
    const max = Math.max(1, ...weeks.flatMap((week) => week.map((day) => day.count)));
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    const monthLabels: Array<{ x: number; label: string }> = [];
    let previousMonth = -1;
    weeks.forEach((week, weekIndex) => {
        const first = week[0];
        if (!first) return;
        const month = new Date(`${first.date}T00:00:00Z`).getUTCMonth();
        // Skip a label that would overflow the right edge (partial last month).
        if (month !== previousMonth && weekIndex * 13 <= weeks.length * 13 - 31) {
            monthLabels.push({ x: weekIndex * 13, label: MONTHS[month] });
            previousMonth = month;
        }
    });

    const width = weeks.length * 13 - 3;
    const stats = [
        publicRepos !== null ? `${publicRepos.toLocaleString('en-IN')} repositories` : null,
        followers !== null ? `${followers.toLocaleString('en-IN')} followers` : null,
    ].filter(Boolean);

    return (
        <div className="space-y-2">
            <div className="overflow-x-auto pb-1">
                <svg
                    viewBox={`0 0 ${width} 102`}
                    className="min-w-160 w-full"
                    role="img"
                    aria-label={`${totalContributions.toLocaleString('en-IN')} GitHub contributions in the last year`}
                >
                    {monthLabels.map((month) => (
                        <text
                            key={`${month.label}-${month.x}`}
                            x={month.x}
                            y={10}
                            className="fill-muted-foreground text-micro"
                        >
                            {month.label}
                        </text>
                    ))}
                    {weeks.flatMap((week, weekIndex) =>
                        week.map((day, dayIndex) => {
                            const date = new Date(`${day.date}T00:00:00Z`);
                            if (date.getTime() > today.getTime()) return null;
                            const level = intensityLevel(day.count, max);
                            return (
                                <rect
                                    key={day.date}
                                    x={weekIndex * 13}
                                    y={14 + dayIndex * 13}
                                    width={10}
                                    height={10}
                                    rx={2}
                                    className={level === 0 ? 'fill-muted' : 'fill-success'}
                                    fillOpacity={level === 0 ? undefined : LEVEL_OPACITY[level]}
                                >
                                    <title>{`${day.date}: ${day.count} contribution${day.count === 1 ? '' : 's'}`}</title>
                                </rect>
                            );
                        }),
                    )}
                </svg>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <p>
                    <span className="font-semibold text-foreground tabular-nums">
                        {totalContributions.toLocaleString('en-IN')}
                    </span>{' '}
                    contributions in the last year
                    {stats.length > 0 ? <> · {stats.join(' · ')}</> : null}
                </p>
                <p className="flex items-center gap-1" aria-hidden="true">
                    Less
                    {LEVEL_OPACITY.map((opacity, level) => (
                        <span
                            key={level}
                            className={level === 0 ? 'h-2.5 w-2.5 rounded-xs bg-muted' : 'h-2.5 w-2.5 rounded-xs bg-success'}
                            style={level === 0 ? undefined : { opacity }}
                        />
                    ))}
                    More
                </p>
            </div>
        </div>
    );
}