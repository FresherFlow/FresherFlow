import { buildCategoryMetadata, CategoryFeedPage } from '@/features/jobs/components/CategoryFeedPage';
import { isInternshipOpportunity } from '@/features/jobs/utils/walkinMapUtils';

export const revalidate = false;

export const metadata = buildCategoryMetadata({
    title: 'Internships for Students & Freshers in India',
    description: 'Find verified internships for students and freshers in India, including paid internships, technical internships and career-start opportunities.',
    canonical: '/jobs/internships',
    imageAlt: 'Verified internships on FresherFlow',
});

export default function InternshipsPage() {
    return <CategoryFeedPage type="INTERNSHIP" matches={isInternshipOpportunity} />;
}
