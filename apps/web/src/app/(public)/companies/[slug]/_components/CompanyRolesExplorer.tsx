'use client';

import { useMemo, useState } from 'react';
import type { Opportunity } from '@fresherflow/types';
import {
    isInternshipOpportunity,
    isWalkinOpportunity,
} from '@/features/jobs/utils/walkinMapUtils';
import { cn } from '@/ui/cn';
import CompanyRoleCardResponsive from './CompanyRoleCardResponsive';

type RoleBucket = 'jobs' | 'internships' | 'walkins';
type BucketFilter = RoleBucket | 'all';

type RoleItem = {
    job: Opportunity;
    /** Sanitised outbound apply URL from the server page. */
    applyHref: string | null;
};

const BUCKET_ORDER: Array<{ key: RoleBucket; label: string }> = [
    { key: 'jobs', label: 'Jobs' },
    { key: 'internships', label: 'Internships' },
    { key: 'walkins', label: 'Walk-ins' },
];

/**
 * One bucket per listing, using the same precedence as CompanyRoleCard's
 * type label (internship before walk-in), so the filter a reader picks is
 * the filter the card labels agree with.
 */
function bucketFor(opp: Opportunity): RoleBucket {
    if (isInternshipOpportunity(opp)) return 'internships';
    if (isWalkinOpportunity(opp)) return 'walkins';
    return 'jobs';
}

/**
 * The company roles list with a type filter.
 *
 * Sits directly under the "N open roles" heading so a visitor chooses Jobs,
 * Internships or Walk-ins instead of scrolling one mixed dump. A filter
 * button (and its count) renders only when that type actually has listings
 * for this company — a company with no internships never shows an
 * Internships button counting to zero. With a single type present there is
 * nothing to choose between, so no "All" button is added either.
 *
 * Filtering is client-side over the server-rendered roles: the initial
 * paint (and the crawled HTML) still contains every card.
 */
export default function CompanyRolesExplorer({ roles }: { roles: RoleItem[] }) {
    const buckets = useMemo(() => {
        const counts: Record<RoleBucket, number> = { jobs: 0, internships: 0, walkins: 0 };
        for (const role of roles) counts[bucketFor(role.job)] += 1;
        return BUCKET_ORDER
            .map((bucket) => ({ ...bucket, count: counts[bucket.key] }))
            .filter((bucket) => bucket.count > 0);
    }, [roles]);

    const [active, setActive] = useState<BucketFilter>(() =>
        buckets.length > 1 ? 'all' : buckets[0]?.key ?? 'all',
    );

    const visibleRoles =
        active === 'all' ? roles : roles.filter((role) => bucketFor(role.job) === active);

    const buttonClass = (selected: boolean) =>
        cn(
            'inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium ff-press motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
            // No font-weight change on select: bg/border already signal the
            // active filter, and a weight swap would reflow sibling labels.
            selected
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-card text-foreground [@media(hover:hover)_and_(pointer:fine)]:hover:border-primary/50 [@media(hover:hover)_and_(pointer:fine)]:hover:text-primary dark:border-transparent dark:bg-surface-sunken',
        );

    return (
        <>
            {buckets.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Filter roles by type">
                    {buckets.length > 1 && (
                        <button
                            type="button"
                            aria-pressed={active === 'all'}
                            onClick={() => setActive('all')}
                            className={buttonClass(active === 'all')}
                        >
                            All roles
                            <span className="tabular-nums opacity-80">{roles.length}</span>
                        </button>
                    )}
                    {buckets.map((bucket) => (
                        <button
                            key={bucket.key}
                            type="button"
                            aria-pressed={active === bucket.key}
                            onClick={() => setActive(bucket.key)}
                            className={buttonClass(active === bucket.key)}
                        >
                            {bucket.label}
                            <span className="tabular-nums opacity-80">{bucket.count}</span>
                        </button>
                    ))}
                </div>
            )}

            {/* Keyed by the active filter so a change remounts the panel and
                bridges with a short enter (opacity/scale, no exit hold —
                rapid retaps stay instant). Reduced motion keeps opacity only. */}
            <div
                key={active}
                className="mt-3 grid gap-2 transition duration-200 ease-out-strong starting:opacity-0 starting:scale-97 motion-reduce:transition-opacity motion-reduce:duration-150"
            >
                {visibleRoles.map(({ job, applyHref }) => (
                    <CompanyRoleCardResponsive
                        key={job.id || job.slug}
                        opp={job}
                        applyHref={applyHref}
                    />
                ))}
            </div>
        </>
    );
}