/**
 * Blog post content, shared by the index and the article pages.
 *
 * Route-private data: only /blog and /blog/[slug] read this. Copy is held to
 * the same verified-claims rule as the rest of the site — features described
 * here exist in the shipped web/mobile apps, numbers were removed where they
 * could not be substantiated.
 */

export interface BlogPost {
    id: string;
    title: string;
    excerpt: string;
    date: string;
    readingTime: string;
    category: string;
    content: string[];
}

export const BLOG_POSTS: BlogPost[] = [
    {
        id: 'introducing-fresherflow-app',
        title: 'Announcing the FresherFlow Android App Launch',
        excerpt:
            'We are launching the official FresherFlow Android app to bring zero-redirect fresher opportunities, clipboard-detected job sharing, and native application tracking directly to your device.',
        date: 'May 28, 2026',
        readingTime: '4 min read',
        category: 'Product Launch',
        content: [
            '**Finding your first job** as a graduate is stressful enough. Today the search is made harder by sheer volume: duplicate listings, stale posts and pages that bounce you through redirects before showing a real opening. That is why we built the [official FresherFlow Android app](/app).',
            '**FresherFlow is community-first**: a job and walk-in opportunity platform designed specifically for students and recent graduates in India. The mobile client is built around fast native interactions and shared openings with source links — without the ad-heavy redirect hops of modern job portals.',
            'Four features matter most:',
            '1. **Clipboard-aware sharing**: Found a good opening on another site? Copy the link, open the app, and it will offer to pre-fill it for sharing with the community — and check whether the role is already listed.',
            '2. **Eligibility match scores**: The app compares your education, skills and batch year against the requirements of a listing and shows your match before you even open the details.',
            '3. **Application tracker**: Keep every application in one place and move it through its stages, from Applied to Interviewing to Offered or Rejected.',
            '4. **Direct-to-career apply**: Tap Apply and the app opens the employer’s official application page (Workday, Greenhouse, Lever and others) in a clean in-app browser. No ads, no redirect loops.',
            '**Get started**: Download the [FresherFlow Android app](/app) from the Google Play Store. The iOS app is in development and will launch soon.',
        ],
    },
    {
        id: 'the-problem-with-redirect-spam',
        title: 'The Redirect Loop Epidemic in Entry-Level Hiring',
        excerpt:
            'How current job boards profit off candidate frustration, and how our direct-to-career-portal apply model protects job seekers.',
        date: 'May 22, 2026',
        readingTime: '3 min read',
        category: 'Industry Insights',
        content: [
            'If you have searched for off-campus opportunities recently, you have likely encountered the “redirect loop”. You click a button labeled “Apply Now”, only to be taken to another search page. You click again, and you are redirected to an article. Three clicks later, you are looking at a popup asking for your email address, and the actual job listing is nowhere to be found.',
            'This happens because traditional job search engines monetize clicks. The more times they redirect you through pages with advertisements, the more revenue they generate. Your time and energy are treated as product inventory.',
            'We believe this model is fundamentally broken and disrespectful to job seekers.',
            'At FresherFlow, clicking Apply on an active listing opens the official employer site directly. We do not place ads, track cookies across sites, or collect referral commissions by redirecting you to third-party ad networks.',
            'By keeping the path to application direct, with source links you can check, we save candidates the time they would otherwise lose to redirect loops.',
        ],
    },
    {
        id: 'under-the-hood-static-sharding',
        title: 'Under the Hood: Building an Instant Job Feed via Static CDN Shards',
        excerpt:
            'A technical deep-dive into how we use Cloudflare R2 and in-memory sharding to scale FresherFlow feed deliveries from the edge.',
        date: 'May 15, 2026',
        readingTime: '5 min read',
        category: 'Engineering',
        content: [
            'As FresherFlow grew, we faced a classic engineering problem: our database connection limits were getting saturated during peak traffic periods when push alerts went out.',
            'Database queries for job searches and eligibility matching are highly repetitive. Querying PostgreSQL through Prisma for every single client load was slow and put unnecessary load on the database.',
            'Our solution was to implement “Distributed Static Data Shards” on our CDN.',
            'We wrote a static feed service in Express that debounces rapid database changes. Whenever a moderator approves or updates a job, the backend collapses these changes and runs exactly one query to pull all active opportunities. It then groups them in-memory by company name and category types, and compiles them into highly compressed JSON files.',
            'These tiny shard files are uploaded directly to our Cloudflare R2 CDN bucket. When a user opens the FresherFlow app or views a company profile, they download these tiny static files directly from the nearest edge CDN node in milliseconds, bypassing the Express API server and database entirely.',
            'This architecture keeps database connection usage flat and lets the platform serve many more users without a matching database bill.',
        ],
    },
];

export function getBlogPost(id: string): BlogPost | undefined {
    return BLOG_POSTS.find((post) => post.id === id);
}