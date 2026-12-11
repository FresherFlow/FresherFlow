'use client';

import { Opportunity, OpportunityCardDTO } from '@fresherflow/types';
import { JobCardResponsive } from './JobCard';
import { SkeletonJobCard } from '@/features/jobs/components/OpportunitySkeletons';
import { ErrorMessage } from '@/ui/ErrorMessage';
import { cn } from '@fresherflow/ui/utils/cn';

interface OpportunityGridProps {
    opportunities: (Opportunity | OpportunityCardDTO)[];
    isLoading: boolean;
    error: string | null;
    isAdmin: boolean;
    onToggleSave: (id: string) => void;
    onClearFilters: () => void;
    onRetry: () => void;
    isSplitView?: boolean;
    selectedOppId?: string | null;
    onSelectOpportunity?: (opp: Opportunity | OpportunityCardDTO) => void;
    searchQuery?: string;
}

export function OpportunityGrid({
    opportunities,
    isLoading,
    error,
    isAdmin,
    onToggleSave,
    onClearFilters,
    onRetry,
    isSplitView = false,
    selectedOppId = null,
    onSelectOpportunity,
    searchQuery
}: OpportunityGridProps) {

    // Grid layout remains static and independent of selection in Drawer architecture
    if (isLoading && opportunities.length === 0) {
        return (
            <div className={cn(
                "grid gap-4 md:gap-6",
                isSplitView ? "grid-cols-1" : "grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
            )} role="status" aria-label="Loading opportunities">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((item) => (
                    <SkeletonJobCard key={item} variant={isSplitView ? "compact" : "wide"} />
                ))}
            </div>
        );
    }

    if (error) {
        return (
            <ErrorMessage
                title="Feed unavailable"
                message={error}
                onRetry={onRetry}
                variant="card"
            />
        );
    }

    if (opportunities.length === 0) {
        return (
            <ErrorMessage
                title="No results found"
                message="Try adjusting your filters or search keywords to find matching current openings."
                onRetry={onClearFilters}
                variant="card"
            />
        );
    }

    return (
        <div className={cn(
            "grid gap-4 md:gap-6",
            isSplitView ? "grid-cols-1" : "grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
        )} role="list" aria-label="Job listings">
                {opportunities.map((opp, index) => (
                    <div 
                        key={opp.id} 
                        role="listitem" 
                        data-opp-id={opp.id}
                        className="min-w-0"
                    >
                        <JobCardResponsive
                                job={
                                    {
                                        ...opp,
                                        normalizedRole: opp.title,
                                        salary: (opp.salaryMin !== undefined && opp.salaryMax !== undefined) ? { min: opp.salaryMin, max: opp.salaryMax } : undefined,
                                    } as unknown as Opportunity
                                }
                                jobId={opp.id}
                                isSaved={('isSaved' in opp ? opp.isSaved : undefined) || false}
                                isApplied={((('actions' in opp ? opp.actions : undefined) || []).some((a) => a.actionType === 'APPLIED'))}
                                onToggleSave={() => onToggleSave(opp.id)}
                                isAdmin={isAdmin}
                                priority={index < 4}
                                variant={isSplitView ? 'compact' : 'wide'}
                                isSelected={opp.id === selectedOppId || opp.slug === selectedOppId}
                                searchQuery={searchQuery}
                                onClick={(e) => {
                                    if (onSelectOpportunity) {
                                        e.preventDefault();
                                        onSelectOpportunity(opp);
                                    }
                                }}
                            />
                    </div>
                ))}
        </div>
    );
}
