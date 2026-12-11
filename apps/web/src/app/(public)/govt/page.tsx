import CategoryPage from '@/features/jobs/components/CategoryPage';
import { buildCategoryMetadata, loadGovernmentCategoryData } from '@/features/jobs/components/CategoryFeedPage';

export const revalidate = false;

export const metadata = buildCategoryMetadata({
    title: 'Government Jobs in India | Govt Jobs & Recruitment',
    description: 'Find verified government job notifications, SSC, banking, railway, UPSC and public sector recruitment opportunities with official apply links.',
    canonical: '/govt',
    imageAlt: 'Verified government jobs on FresherFlow',
});

export default async function GovernmentJobsPage() {
    const initialData = await loadGovernmentCategoryData();

    return <CategoryPage type="GOVERNMENT" initialData={initialData} />;
}
