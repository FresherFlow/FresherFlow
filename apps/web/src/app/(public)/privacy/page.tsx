import type { Metadata } from 'next';
import { LegalPage, type LegalSection } from '@/features/legal/LegalPage';

export const metadata: Metadata = {
    title: 'Privacy Policy',
    description:
        'What FresherFlow collects, why it exists, how long it is kept, and how to delete it.',
    alternates: {
        canonical: '/privacy',
    },
};

/**
 * Privacy Policy. Written to be read: what we hold, why it exists, what is
 * public, and what you can do about any of it. Every factual claim here maps
 * to a real product behaviour (auth cookies, manual-only location, public
 * profile fields, conditional analytics) — nothing aspirational.
 */

const SECTIONS: readonly LegalSection[] = [
    {
        n: '01',
        title: 'Who we are',
        body: 'FresherFlow is a job and walk-in board for freshers in India. For any privacy question, request or grievance — access, correction or deletion — write to privacy@fresherflow.in. The same address reaches a person, not a ticket queue.',
    },
    {
        n: '02',
        title: 'What you give us',
        body: 'We store what you enter, plus the limited operational data described below.',
        points: [
            'Account: your name, email address and username. Sign-in itself is handled by Firebase Authentication (Google); there is no password stored here.',
            'Profile: headline, about, education, passout year, skills, links and projects you add.',
            'Government-exam details you choose to add, such as date of birth and category, used only to match eligibility on government listings.',
            'Activity you choose: job alerts, saved jobs, application-tracker entries and feedback.',
            'Automatically: IP address, device and browser details, and request data processed by our hosting and measurement providers to run and secure the site.',
            'Things you post: comments, listings you share and reports, visible as described in the next section.',
            'Support: if you email us, we keep the message so we can reply.',
        ],
    },
    {
        n: '03',
        title: 'What is public',
        body: 'Your public profile at fresherflow.in/u/yourname shows your name, headline, skills, education, preferences, links and projects — the details you entered for it. Your email address and phone number are never shown on it. You can set your profile to public, unlisted or private in your settings. Comments you post are visible to other signed-in members.',
    },
    {
        n: '04',
        title: 'What stays tied to your account',
        body: 'Saved jobs, tracker entries, alert preferences, listing feedback and profile views are account-linked: they exist so Saved Jobs and alerts work, and they are deleted with your account. Separately, we keep aggregate counts — how often a listing was clicked, saved or shared — to rank the board. A count cannot identify you. The underlying event may carry a random session identifier for abuse prevention, and if you were signed in it may reference your account; that reference is removed when the account is deleted.',
    },
    {
        n: '05',
        title: 'Cookies and browser storage',
        body: 'We use a small number of cookies and browser storage items, and no advertising cookies.',
        points: [
            'Sign-in cookies keep you signed in as you move between pages, and expire when you sign out or your session ends.',
            'Preferences such as your theme are remembered in your browser so the site looks the way you left it.',
            'If you use “near me” location, your coordinates are cached in your browser for a few minutes at a time (see Location below).',
            'Measurement providers we enable — such as Google Analytics, Vercel Analytics and Cloudflare — receive aggregate visit and performance data. They do not receive your profile or application data, and we do not sell data to advertisers or build advertising profiles.',
        ],
    },
    {
        n: '06',
        title: 'Location',
        body: 'Your location is only ever requested when you tap to use it, for example to measure distance to walk-in drives. Coordinates are used on your device to calculate those distances and are cached in your browser for a few minutes at a time. You can remove them any time by clearing this site’s data in your browser.',
    },
    {
        n: '07',
        title: 'Search and recommendations',
        body: 'Your queries and filters are used to return results and are not stored against your identity. Feed ranking and alerts are produced by fixed rules over listings and the preferences you set, which includes AI-assisted extraction of public job-listing content. There is no automated decision-making about you: an alert only ever reflects criteria you chose.',
    },
    {
        n: '08',
        title: 'AI assistants and ChatGPT (MCP)',
        body: 'FresherFlow can be used through AI assistants such as ChatGPT. Public job search needs no account and returns published listings.',
        points: [
            'Account tools require you to sign in to FresherFlow through OAuth; the assistant then acts as that account.',
            'The whoami tool returns an opaque account id, your display name, email address and a label showing your FresherFlow role.',
            'The get_my_profile tool returns the education, preferred cities, skills and resume link stored in your profile.',
            'We use this information only to carry out the tool requests you make. Requests through an assistant can log the same limited technical data as a normal request — IP address and request identifier — for rate limiting and security.',
        ],
    },
    {
        n: '09',
        title: 'Security and operational data',
        body: 'Traffic is encrypted in transit with TLS, and production data stores are access-controlled. IP addresses and request identifiers are processed transiently for rate limiting, and short-lived error logs are kept for debugging. Those records are not used to build user profiles and expire on their own.',
    },
    {
        n: '10',
        title: 'Third parties and external links',
        body: 'We do not sell your personal data to advertisers or anyone else. The providers we rely on process only what they need to run their part:',
        points: [
            'Firebase (Google): authentication and, where enabled, push notifications, subject to Google’s privacy policies.',
            'Hosting and infrastructure providers: delivery, storage and security for the site itself.',
            'Measurement providers listed under Cookies: aggregate usage and performance only.',
            'Employers: applying to a job or travelling to a drive happens on the employer’s own site, where that site’s policy applies.',
        ],
    },
    {
        n: '11',
        title: 'Retention and deletion',
        body: 'Account-linked data lives as long as the account does. You can delete your profile, saved jobs, tracker data and account from Account Settings; account-linked rows go with it, and remaining analytics hold no reference to you. Aggregate and de-identified records may be kept for platform analytics, and where the law requires a longer retention we keep only what is required. Sign-in cookies expire with your session, location is cached in your browser for minutes at a time, and operational logs are short-lived.',
    },
    {
        n: '12',
        title: 'Your rights',
        body: 'Under applicable data protection law, including India’s DPDP Act where it applies, you can ask to see, correct or delete your personal data, and you can withdraw consent for optional processing such as alerts. Make the request from Account Settings or by writing to privacy@fresherflow.in; we respond within a reasonable time. If you are not satisfied with our response, you may complain to the Data Protection Board of India.',
    },
    {
        n: '13',
        title: 'Students and younger users',
        body: 'FresherFlow is intended for students and graduates aged 18 or older. If you are under 18, please use FresherFlow with a parent or guardian.',
    },
    {
        n: '14',
        title: 'International transfers',
        body: 'Our providers may process data on servers outside India, including in the United States (for example, Google services). By using FresherFlow you understand that your data may be transferred to and processed in those countries. We share only the limited data each provider needs to run its part, as described under Third parties.',
    },
    {
        n: '15',
        title: 'Changes to this policy',
        body: 'When a change is material we update the date on this page and highlight it in the product where practical. The version published here is the one in force.',
    },
];

export default function PrivacyPage() {
    return (
        <LegalPage
            title="Privacy Policy"
            intro="You should not need a law degree to know what a job board holds about you. This page says what we collect, why it exists, what is public, and how to remove it."
            updated="9 December 2026"
            glance={[
                { label: 'We collect', value: 'Account, profile, activity you choose, and limited technical data (see section 02).' },
                { label: 'Why', value: 'To run the boards, alerts, saved jobs and security — never to sell your data.' },
                { label: 'Shared with', value: 'Firebase, hosting and measurement providers, and employers whose pages you open.' },
                { label: 'Kept', value: 'Until your account is deleted; operational logs are short-lived.' },
                { label: 'Your controls', value: 'Account Settings, or write to privacy@fresherflow.in.' },
            ]}
            sections={SECTIONS}
            contactEmail="privacy@fresherflow.in"
            crossLink={{ href: '/terms', label: 'Read the Terms of Service' }}
        />
    );
}