import type { Metadata } from 'next';
import Link from 'next/link';

/**
 * The questions used to sit on the landing page as a seven item block, where
 * they added a full screen of reading for a visitor who had not decided yet.
 * They live here now: grouped by intent (using the board, listings and
 * posting, account and privacy), linked from the landing page and the
 * footer, and quotable in search answers via the FAQPage schema below.
 */
const QUESTION_GROUPS: Array<{ title: string; items: Array<{ q: string; a: string }> }> = [
    {
        title: 'Using FresherFlow',
        items: [
            {
                q: 'Is FresherFlow free to use?',
                a: 'Yes. Browsing every board, saving roles and reading discussions costs nothing, and there is no paid tier for freshers. Posting an opportunity is free too.',
            },
            {
                q: 'Do I need an account to browse jobs?',
                a: 'No. The boards are open without signing in. An account only becomes useful when you want to save roles, follow companies or set alerts.',
            },
            {
                q: 'How do I apply to a role?',
                a: 'Open the listing and use its Apply button. It takes you to the employer’s official application page, where the application actually happens. FresherFlow never asks you to pay to apply.',
            },
            {
                q: 'Is FresherFlow the employer?',
                a: 'No. FresherFlow is a community board: listings link to the employer’s own page, and hiring decisions are always the employer’s. We cannot promise an interview or an offer.',
            },
        ],
    },
    {
        title: 'Listings and posting',
        items: [
            {
                q: 'Where do the job listings come from?',
                a: 'They are shared by the community and pulled from official company pages. Every listing links through to the original source so you can verify it before applying.',
            },
            {
                q: 'Are the walk in drives verified?',
                a: 'Each drive links to its official notification with the venue, date and timing. Check the linked source before you travel, since drives can be postponed.',
            },
            {
                q: 'Can I post a job for my company?',
                a: 'Yes. Use Contribute to submit a role or a drive. Submissions are reviewed before they appear on the public boards.',
            },
            {
                q: 'What happens after I submit a job?',
                a: 'A moderator reviews every submission before it appears on the public boards. You can track your submissions and their status from the Contribute page.',
            },
            {
                q: 'How do I report a listing that is stale?',
                a: 'Open the listing and use the report action. Reports go to the moderators who remove dead roles and keep the counts honest.',
            },
        ],
    },
    {
        title: 'Account and privacy',
        items: [
            {
                q: 'How do job alerts work?',
                a: 'Create an account, set the cities, roles and skills you care about, and matching new roles surface in your alerts instead of you having to refresh every board.',
            },
            {
                q: 'How is my data handled, and how do I delete my account?',
                a: 'Your profile, saved jobs and alerts exist to make the board useful to you, and your data is never sold. The Privacy Policy at fresherflow.in/privacy explains everything we hold. You can delete your account and everything tied to it from Account Settings, or write to privacy@fresherflow.in.',
            },
        ],
    },
];

const QUESTIONS = QUESTION_GROUPS.flatMap((group) => group.items);

const TITLE = 'Frequently asked questions';
const DESCRIPTION =
    'How FresherFlow works: free to use, no account needed to browse, every listing linked to its official source, and how to post or report a role.';

export const metadata: Metadata = {
    title: { absolute: `${TITLE} | FresherFlow` },
    description: DESCRIPTION,
    alternates: { canonical: '/faq' },
    openGraph: {
        title: TITLE,
        description: DESCRIPTION,
        url: '/faq',
        type: 'website',
    },
};

const FAQ_SCHEMA = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: QUESTIONS.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
};

export default function FaqPage() {
    return (
        <div className="mx-auto w-full max-w-300 px-5 sm:px-8 py-10 sm:py-20">
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{ __html: JSON.stringify(FAQ_SCHEMA).replace(/</g, '\\u003c') }}
            />
            <p className="flex items-center gap-2.5">
                <span aria-hidden className="h-4 w-1 rounded-full bg-primary" />
                <span className="text-sm font-semibold text-foreground">Frequently asked questions</span>
            </p>
            <h1 className="ff-h1 font-display mt-5 max-w-3xl text-balance">Questions about the board.</h1>
            <p className="ff-body-3 mt-5 max-w-140 text-muted-foreground">
                Short answers to what people ask before they sign up. If yours is missing, ask it
                on the discussions board.
            </p>

            {QUESTION_GROUPS.map((group) => (
                <section key={group.title} aria-labelledby={`faq-${group.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`} className="mt-12">
                    <h2 id={`faq-${group.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`} className="text-lg font-semibold text-foreground">
                        {group.title}
                    </h2>
                    <dl className="mt-6 grid gap-x-12 gap-y-8 border-t border-border pt-8 sm:grid-cols-2">
                        {group.items.map((item) => (
                            <div key={item.q}>
                                <dt className="ff-body-1">{item.q}</dt>
                                <dd className="ff-body-6 mt-2 text-muted-foreground text-pretty">{item.a}</dd>
                            </div>
                        ))}
                    </dl>
                </section>
            ))}

            <div className="mt-12 flex flex-wrap items-center gap-3 border-t border-border pt-8">
                <Link href="/jobs" className="ff-btn ff-btn-primary">
                    Browse jobs
                </Link>
                <Link href="/contact" className="ff-btn ff-btn-secondary">
                    Ask us directly
                </Link>
            </div>
        </div>
    );
}