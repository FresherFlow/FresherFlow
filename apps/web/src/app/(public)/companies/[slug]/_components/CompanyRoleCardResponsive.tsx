'use client';

import { Suspense, useEffect, useState } from 'react';
import type { Opportunity } from '@fresherflow/types';
import { JobCardMobile } from '@/features/jobs/components/JobCard/JobCardMobile';
import type { JobCardOpportunity } from '@/features/jobs/components/JobCard/useJobCardActions';
import CompanyRoleCard from './CompanyRoleCard';

type Props = {
    opp: Opportunity;
    /** Sanitised outbound apply URL supplied by the page; job page is the fallback. */
    applyHref?: string | null;
};

/**
 * Same pointer-aware gate as the feed's JobCardResponsive: desktop only at
 * lg **and** with a fine pointer, so a coarse-pointer tablet gets the
 * mobile card instead of the desktop one.
 */
const DESKTOP_QUERY = '(min-width: 64rem) and (pointer: fine)';

/**
 * One company role, two templates — deliberately.
 *
 * Desktop keeps the company page's own role row (CompanyRoleCard, with its
 * explicit View details + Apply actions) exactly as before. Mobile renders
 * the jobs feed's phone card (JobCardMobile): same template, same save /
 * apply behaviour and same walk-in actions as every other mobile listing,
 * instead of a one-off card that read as a different product.
 *
 * The pointer type is unknown during SSR, so the first client render emits
 * both variants (matching the server HTML) and the media wrappers keep
 * the right one visible; once mounted, the hidden variant is dropped —
 * the same contract as JobCardResponsive, so a long company list does not
 * permanently double-render every row.
 *
 * JobCardMobile's hook reads useSearchParams(), which suspends this
 * subtree during prerender. The boundary's fallback is the desktop role row,
 * so a phone paints real cards immediately and they swap to the feed
 * template at hydration instead of popping in from blank.
 */
export default function CompanyRoleCardResponsive({ opp, applyHref }: Props) {
    const [detectedDesktop, setDetectedDesktop] = useState<boolean | null>(null);

    useEffect(() => {
        const query = window.matchMedia(DESKTOP_QUERY);
        const update = () => setDetectedDesktop(query.matches);
        update();
        query.addEventListener('change', update);
        return () => query.removeEventListener('change', update);
    }, []);

    // Same adaptation the feed applies before handing a listing to the card,
    // so the mobile title and salary handling cannot drift from the feed's.
    const mobileJob: JobCardOpportunity = {
        ...opp,
        normalizedRole: opp.title,
        salary:
            opp.salaryMin !== undefined && opp.salaryMax !== undefined
                ? { min: opp.salaryMin, max: opp.salaryMax }
                : undefined,
    };
    const jobId = opp.id || opp.slug || '';

    return (
        <>
            {detectedDesktop !== true && (
                <div className="min-w-0 [@media(min-width:64rem)_and_(pointer:fine)]:hidden">
                    <Suspense fallback={<CompanyRoleCard opp={opp} applyHref={applyHref} />}>
                        <JobCardMobile job={mobileJob} jobId={jobId} />
                    </Suspense>
                </div>
            )}
            {detectedDesktop !== false && (
                <div className="hidden min-w-0 [@media(min-width:64rem)_and_(pointer:fine)]:block">
                    <CompanyRoleCard opp={opp} applyHref={applyHref} />
                </div>
            )}
        </>
    );
}