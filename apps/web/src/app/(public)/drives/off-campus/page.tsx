import { buildCategoryMetadata, CategoryFeedPage } from '@/features/jobs/components/CategoryFeedPage';
import { matchesFeedType } from '@/features/jobs/utils/walkinMapUtils';

export const revalidate = false;

export const metadata = buildCategoryMetadata({
    title: 'Off-Campus Drives for Freshers in India',
    description:
        'Off-campus hiring drives open to freshers across India — eligibility, registration deadlines and direct apply links.',
    socialDescription:
        'Off-campus hiring drives open to freshers, with eligibility, deadlines and apply links.',
    canonical: '/drives/off-campus',
    imageAlt: 'Off-campus drives on FresherFlow',
});

export default function OffCampusDrivesPage() {
    return <CategoryFeedPage type="OFF_CAMPUS" matches={(o) => matchesFeedType(o, 'OFF_CAMPUS')} />;
}
