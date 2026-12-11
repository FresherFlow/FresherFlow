import { buildCategoryMetadata, CategoryFeedPage } from '@/features/jobs/components/CategoryFeedPage';
import { matchesFeedType } from '@/features/jobs/utils/walkinMapUtils';

export const revalidate = false;

export const metadata = buildCategoryMetadata({
    title: 'Full-Time Jobs for Freshers in India',
    description:
        'Full-time fresher jobs across India — permanent entry-level roles from verified company career pages with direct apply links.',
    socialDescription:
        'Permanent entry-level full-time jobs for freshers in India, verified against official company career pages.',
    canonical: '/jobs/full-time',
    imageAlt: 'Full-time fresher jobs on FresherFlow',
});

export default function FullTimeJobsPage() {
    return <CategoryFeedPage type="FULL_TIME" matches={(o) => matchesFeedType(o, 'FULL_TIME')} />;
}
