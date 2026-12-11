import type { Metadata } from 'next';
import { LegalPage, type LegalSection } from '@/features/legal/LegalPage';

export const metadata: Metadata = {
    title: 'Terms of Service',
    description:
        'The rules for using FresherFlow: what the board is, what we expect from posts, and what we do not promise.',
    alternates: {
        canonical: '/terms',
    },
};

/**
 * Terms of Service. The rules in short sentences: what the board is, what your
 * account covers, what we expect from posts, and what we do not promise.
 */

const SECTIONS: readonly LegalSection[] = [
    {
        n: '01',
        title: 'Definitions',
        body: 'Words used in these terms mean the following throughout FresherFlow:',
        points: [
            '“FresherFlow” and “the Service”: the FresherFlow website, mobile apps and official integrations, including AI-assistant (MCP) access.',
            '“Listing”: a job, internship, walk-in drive or government notification shown on the board.',
            '“Employer page”: the employer’s own careers or application page that a listing links to.',
            '“Your content”: listings, comments, reports and feedback you post.',
        ],
    },
    {
        n: '02',
        title: 'Accepting these terms',
        body: 'Using FresherFlow — the website, the mobile apps or an official integration — means you accept these terms and the Privacy Policy. If you do not, please do not use the platform. Using it after an update takes effect means you accept the updated terms.',
    },
    {
        n: '03',
        title: 'What FresherFlow is',
        body: 'A community board of job, internship and walk-in listings, each linking to the employer’s own application page. We are not a recruitment agency and we do not run hiring. We cannot promise an interview, an offer, or a reply to any application.',
    },
    {
        n: '04',
        title: 'AI assistants and ChatGPT (MCP)',
        body: 'FresherFlow may be reachable through assistants such as ChatGPT. That integration is read-only: it can search and show published listings, and cannot post, apply, create alerts or reach your account. Treat anything an assistant says about a listing as a summary, and check the listing or the employer page before acting on it.',
    },
    {
        n: '05',
        title: 'Your account',
        body: 'Give accurate information when you sign up, and keep your sign-in secure — you are responsible for activity under your account, including anything posted through it. If you suspect someone else is using your account, tell us at support@fresherflow.in so we can help secure it.',
    },
    {
        n: '06',
        title: 'Community rules',
        body: 'Do not post fake openings, misleading salary claims, referral spam, or anything abusive or unlawful. Use Report on a listing that breaks these rules. Listings that break them are removed, and repeat offenders lose posting access.',
    },
    {
        n: '07',
        title: 'What you post',
        body: 'Listings, comments, reports and feedback must be truthful, lawful, and yours to share. You keep ownership of what you post and grant FresherFlow a non-exclusive, worldwide licence to host, display and distribute it on the platform. We may edit, reject or remove content, and may suspend accounts that spam, post fraudulent listings or disrupt the service.',
    },
    {
        n: '08',
        title: 'Free for candidates',
        body: 'FresherFlow never charges candidates. We reject paid training packages, paid interview guarantees, and anyone asking a fresher to pay to apply. Report it if you see it.',
    },
    {
        n: '09',
        title: 'Accuracy and expiry',
        body: 'Listings are shared by the community and carry their source. We run automated checks, but details change, roles fill and drives expire. Verify on the official employer page before you apply or travel. We are not responsible for the accuracy of employer information or for the outcome of an application.',
    },
    {
        n: '10',
        title: 'Third-party sites',
        body: 'Applications, interviews and walk-in drives happen on employer websites, under their terms and privacy policies. We are not responsible for their content, security or practices.',
    },
    {
        n: '11',
        title: 'Acceptable use',
        body: 'Use the platform lawfully and fairly. No scraping or bulk extraction beyond normal use, no attempts to breach, overload or get around security and rate limits, no impersonation, and no use of the service to mislead other freshers. Automated access that degrades the service for others may be blocked.',
    },
    {
        n: '12',
        title: 'Intellectual property',
        body: 'The FresherFlow name, design and platform content belong to FresherFlow or its licensors, and may not be copied except as the service allows — sharing a listing link, for example. Employer names, logos and posting content belong to their owners.',
    },
    {
        n: '13',
        title: 'Availability',
        body: 'We aim to keep the board up, but we do not promise uninterrupted or error-free operation. Features can change or be withdrawn, and listings can be edited, expired or removed at any time.',
    },
    {
        n: '14',
        title: 'Limitation of liability',
        body: 'To the extent the law allows, FresherFlow is provided as is, and we are not liable for indirect, incidental or consequential damages from using it — including relying on a listing, travelling to a drive, or acting on a third-party site. Nothing in these terms limits liability where the law does not allow it to be limited.',
    },
    {
        n: '15',
        title: 'Governing law',
        body: 'These terms are governed by the laws of India, and disputes fall to the competent courts in India. If any clause is found unenforceable, the rest still applies. These terms and the Privacy Policy together are the agreement between you and FresherFlow. Questions about them can go to support@fresherflow.in.',
    },
    {
        n: '16',
        title: 'Changes to these terms',
        body: 'These terms will change as the platform does. Material changes are reflected in the date on this page, and continuing to use FresherFlow after they take effect means you accept them.',
    },
];

export default function TermsPage() {
    return (
        <LegalPage
            title="Terms of Service"
            intro="The rules that keep the board honest: real openings, links to the employer, and no charge for anyone applying."
            updated="9 December 2026"
            glance={[
                { label: 'The service', value: 'A community board linking to employers’ own application pages.' },
                { label: 'Cost', value: 'Free for candidates, always.' },
                { label: 'Your posts', value: 'Yours to share; we review, host and display them on the board.' },
                { label: 'Our limits', value: 'No promise of interviews, offers or uninterrupted service.' },
                { label: 'Questions', value: 'support@fresherflow.in' },
            ]}
            sections={SECTIONS}
            contactEmail="support@fresherflow.in"
            crossLink={{ href: '/privacy', label: 'Read the Privacy Policy' }}
        />
    );
}