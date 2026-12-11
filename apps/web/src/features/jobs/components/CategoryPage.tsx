'use client';

import { Suspense } from 'react';
import type { FeedOpportunityRow } from '@fresherflow/types';
import type { CategoryFeedType } from '@/features/jobs/utils/walkinMapUtils';
import { FeedPageSkeleton } from '@/features/jobs/components/OpportunitySkeletons';
import { useCategoryPageState } from '@/features/jobs/hooks/useCategoryPageState';
import { CategoryPageView } from '@/features/jobs/components/CategoryPageView';

interface CategoryPageProps {
    type: CategoryFeedType | null;
    initialData?: { opportunities: FeedOpportunityRow[]; total: number; cachedAt?: number } | null;
    initialFilters?: Partial<import('@/features/jobs/components/filterTypes').FilterBarFilters>;
    canonicalRedirect?: boolean;
    customTitle?: string;
    topContent?: React.ReactNode;
    bottomContent?: React.ReactNode;
    userLocation?: { latitude: number; longitude: number } | null;
    onLocationRequest?: () => void;
    onLocationClear?: () => void;
    locationLoading?: boolean;
    locationRequested?: boolean;
    locationDenied?: boolean;
}

function CategoryPageContainer({ type, initialData, initialFilters, canonicalRedirect, customTitle, topContent, bottomContent, userLocation, onLocationRequest, onLocationClear, locationLoading, locationRequested, locationDenied }: CategoryPageProps) {
    const state = useCategoryPageState({ type, initialData, initialFilters, canonicalRedirect, customTitle, topContent, bottomContent, userLocation });
    return (
        <CategoryPageView
            {...state}
            onLocationRequest={onLocationRequest}
            onLocationClear={onLocationClear}
            locationLoading={locationLoading}
            locationRequested={locationRequested}
            locationDenied={locationDenied}
        />
    );
}

export default function CategoryPage({ type, initialData, initialFilters, canonicalRedirect, customTitle, topContent, bottomContent, userLocation, onLocationRequest, onLocationClear, locationLoading, locationRequested, locationDenied }: CategoryPageProps) {
    return (
        <Suspense fallback={<FeedPageSkeleton isGovt={type === 'GOVERNMENT'} />}>
            <CategoryPageContainer type={type} initialData={initialData} initialFilters={initialFilters} canonicalRedirect={canonicalRedirect} customTitle={customTitle} topContent={topContent} bottomContent={bottomContent} userLocation={userLocation} onLocationRequest={onLocationRequest} onLocationClear={onLocationClear} locationLoading={locationLoading} locationRequested={locationRequested} locationDenied={locationDenied} />
        </Suspense>
    );
}
