import { buildCategoryMetadata, CategoryFeedPage } from '@/features/jobs/components/CategoryFeedPage';
import { isRemoteOpportunity } from '@/features/jobs/utils/walkinMapUtils';

export const revalidate = false;

export const metadata = buildCategoryMetadata({
    title: 'Remote Jobs for Freshers | Work From Home Jobs',
    description:
        'Find verified remote jobs and work-from-home opportunities for freshers, including entry-level roles and remote internships.',
    canonical: '/jobs/remote',
    imageAlt: 'Remote fresher jobs on FresherFlow',
});

export default function RemotePage() {
    return <CategoryFeedPage type="REMOTE" matches={isRemoteOpportunity} />;
}
