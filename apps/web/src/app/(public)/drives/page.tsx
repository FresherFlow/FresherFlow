import { buildCategoryMetadata, CategoryFeedPage } from '@/features/jobs/components/CategoryFeedPage';
import { isDriveOpportunity, matchesFeedType } from '@/features/jobs/utils/walkinMapUtils';

export const revalidate = false;

export const metadata = buildCategoryMetadata({
    title: 'Campus & Walk-in Drives for Freshers in India',
    description:
        'Every campus and walk-in drive hiring freshers in India — off-campus drives, college recruitment drives and walk-in interviews, with venue, dates and direct apply links.',
    socialDescription:
        'Off-campus and walk-in drives hiring freshers across India, with venue, dates and apply links.',
    canonical: '/drives',
    imageAlt: 'Campus and walk-in drives on FresherFlow',
});

/**
 * Drives hub: every fresher-facing drive in one feed.
 *
 * Off-campus and walk-in are the two refinements of the same axis, so the hub
 * unions them rather than showing one and hiding the other.
 */
export default function DrivesHubPage() {
    return (
        <CategoryFeedPage
            type="DRIVES"
            matches={(o) => isDriveOpportunity(o) || matchesFeedType(o, 'WALKIN')}
        />
    );
}
