import { buildCategoryMetadata, CategoryFeedPage } from '@/features/jobs/components/CategoryFeedPage';
import { matchesFeedType } from '@/features/jobs/utils/walkinMapUtils';

export const revalidate = false;

export const metadata = buildCategoryMetadata({
    title: 'Part-Time Jobs for Freshers in India',
    description:
        'Part-time fresher jobs across India — flexible entry-level roles verified against official company career pages, with direct apply links.',
    socialDescription:
        'Flexible part-time fresher jobs in India, verified against official company career pages.',
    canonical: '/jobs/part-time',
    imageAlt: 'Part-time fresher jobs on FresherFlow',
});

export default function PartTimeJobsPage() {
    return <CategoryFeedPage type="PART_TIME" matches={(o) => matchesFeedType(o, 'PART_TIME')} />;
}
