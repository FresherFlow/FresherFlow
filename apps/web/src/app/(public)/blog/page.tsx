import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRightIcon, CalendarIcon, ClockIcon } from '@heroicons/react/24/outline';
import { BLOG_POSTS, type BlogPost } from './posts';

// This page had no metadata at all, so every post here shared the root layout's title and
// description and none of them carried a canonical — on a page whose whole job is search traffic.
export const metadata: Metadata = {
    // `absolute` because the title already carries the brand: the root layout's
    // "%s | FresherFlow" template appended a second one.
    title: { absolute: 'Blog — hiring notes for freshers | FresherFlow' },
    description:
        'Product notes, hiring data and honest reports on the entry-level job market in India — written for freshers and the people who hire them.',
    alternates: {
        canonical: '/blog',
    },
    openGraph: {
        title: 'FresherFlow Blog',
        description:
            'Product notes, hiring data and honest reports on the entry-level job market in India.',
        url: '/blog',
        type: 'website',
    },
};

function PostMeta({ post }: { post: BlogPost }) {
    return (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-record text-xs uppercase tracking-wider text-muted-foreground">
            <span className="font-semibold text-primary">{post.category}</span>
            <span className="inline-flex items-center gap-1.5">
                <CalendarIcon className="h-3.5 w-3.5" aria-hidden="true" />
                {post.date}
            </span>
            <span className="inline-flex items-center gap-1.5">
                <ClockIcon className="h-3.5 w-3.5" aria-hidden="true" />
                {post.readingTime}
            </span>
        </div>
    );
}

export default function BlogPage() {
    const [featured, ...rest] = BLOG_POSTS;

    return (
        <main className="mx-auto w-full max-w-280 px-6 pb-24 pt-16">
            <header className="max-w-3xl">
                <p className="flex items-center gap-2.5">
                    <span aria-hidden className="h-4 w-1 rounded-full bg-primary" />
                    <span className="text-sm font-semibold text-foreground">Company blog</span>
                </p>
                <h1 className="mt-5 text-balance font-display text-5xl font-bold ff-leading-display tracking-tight">
                    Blog
                </h1>
                <p className="mt-4 max-w-2xl text-lg leading-relaxed text-muted-foreground text-pretty">
                    Engineering details, product decisions, and honest notes on the entry-level
                    job market in India — from the team building FresherFlow.
                </p>
            </header>

            {featured && (
                <section aria-labelledby="featured-post" className="mt-14">
                    <h2 id="featured-post" className="text-sm font-semibold text-foreground">
                        Featured article
                    </h2>
                    <Link
                        href={`/blog/${featured.id}`}
                        className="group mt-4 block rounded-2xl border border-border-strong bg-card p-6 shadow-sm transition-colors duration-150 ease-out hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-10"
                    >
                        <PostMeta post={featured} />
                        <h3 className="mt-4 max-w-3xl text-balance font-display text-3xl font-bold leading-tight tracking-tight transition-colors group-hover:text-primary sm:text-4xl">
                            {featured.title}
                        </h3>
                        <p className="mt-3 max-w-2xl text-base leading-relaxed text-muted-foreground">
                            {featured.excerpt}
                        </p>
                        <span className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                            Read article
                            <ArrowRightIcon className="h-4 w-4 transition-transform duration-150 ease-out group-hover:translate-x-0.5 motion-reduce:transform-none" aria-hidden="true" />
                        </span>
                    </Link>
                </section>
            )}

            {rest.length > 0 && (
                <section aria-labelledby="all-posts" className="mt-16">
                    <h2 id="all-posts" className="text-sm font-semibold text-foreground">
                        All posts
                    </h2>
                    <div className="mt-4 border-t border-border">
                        {rest.map((post) => (
                            <Link
                                key={post.id}
                                href={`/blog/${post.id}`}
                                className="group block border-b border-border py-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                            >
                                <PostMeta post={post} />
                                <h3 className="mt-3 max-w-3xl text-balance font-display text-2xl font-bold leading-tight tracking-tight transition-colors group-hover:text-primary">
                                    {post.title}
                                </h3>
                                <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                                    {post.excerpt}
                                </p>
                                <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                                    Read article
                                    <ArrowRightIcon className="h-4 w-4 transition-transform duration-150 ease-out group-hover:translate-x-0.5 motion-reduce:transform-none" aria-hidden="true" />
                                </span>
                            </Link>
                        ))}
                    </div>
                </section>
            )}
        </main>
    );
}