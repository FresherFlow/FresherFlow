import { buildCategoryMetadata, loadWalkInCategoryData } from '@/features/jobs/components/CategoryFeedPage';
import { WalkInsClient } from './WalkInsClient';

export const revalidate = false;

export const metadata = buildCategoryMetadata({
    title: 'Walk-in Interviews for Freshers | India',
    description:
        'Find verified walk-in interviews and direct hiring drives for freshers across India with interview dates, venues and eligibility details.',
    socialDescription:
        'Verified walk-in interviews and direct hiring drives for freshers across India.',
    canonical: '/drives/walk-in',
    imageAlt: 'Walk-in interviews on FresherFlow',
});

/* SEO note: the H1 + intro copy that used to render here was removed from the
   visible page. Crawlers still get the title/description via metadata above. */

export default async function WalkInDrivesPage() {
    const initialData = await loadWalkInCategoryData();

    return <WalkInsClient initialData={initialData} />;
}
