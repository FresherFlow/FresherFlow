import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeftIcon, ArrowRightIcon, CalendarIcon, ClockIcon } from '@heroicons/react/24/outline';
import { Button } from '@/ui/Button';
import { BLOG_POSTS, getBlogPost } from '../posts';

export function generateStaticParams() {
    return BLOG_POSTS.map((post) => ({ slug: post.id }));
}

export async function generateMetadata({
    params,
}: {
    params: Promise<{ slug: string }>;
}): Promise<Metadata> {
    const { slug } = await params;
    const post = getBlogPost(slug);
    if (!post) return { title: 'Article not found' };
    return {
        title: post.title,
        description: post.excerpt,
        alternates: { canonical: `/blog/${post.id}` },
        openGraph: {
            title: post.title,
            description: post.excerpt,
            type: 'article',
            url: `/blog/${post.id}`,
            publishedTime: post.date,
        },
    };
}

/** **Bold lead-ins** and [links](/app) inside otherwise plain paragraphs, as the posts are written. */
function renderParagraph(text: string) {
    const parts = text.split(/(\*\*.*?\*\*|\[[^\]]+\]\([^)]+\))/g).filter(Boolean);
    return parts.map((part, index) => {
        if (part.startsWith('**') && part.endsWith('**')) {
            return (
                <strong key={index} className="font-semibold text-foreground">
                    {part.slice(2, -2)}
                </strong>
            );
        }
        const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
        if (link) {
            return (
                <Link
                    key={index}
                    href={link[2]}
                    className="font-semibold text-primary underline-offset-4 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    {link[1]}
                </Link>
            );
        }
        return part;
    });
}

export default async function BlogPostPage({
    params,
}: {
    params: Promise<{ slug: string }>;
}) {
    const { slug } = await params;
    const post = getBlogPost(slug);
    if (!post) notFound();

    const others = BLOG_POSTS.filter((p) => p.id !== post.id);

    return (
        <main className="mx-auto w-full max-w-280 px-6 pb-24 pt-14 sm:pt-20">
            <Link
                href="/blog"
                className="inline-flex items-center gap-2 rounded-sm text-sm font-medium text-muted-foreground transition-colors duration-150 ease-out hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                <ArrowLeftIcon className="h-4 w-4" aria-hidden="true" />
                All posts
            </Link>

            <article className="mt-10 max-w-3xl">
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

                <h1 className="mt-4 text-balance font-display text-4xl font-bold ff-leading-display tracking-tight sm:text-5xl">
                    {post.title}
                </h1>
                <p className="mt-5 text-lg leading-relaxed text-muted-foreground text-pretty">
                    {post.excerpt}
                </p>

                <div className="mt-10 space-y-5 border-t border-border pt-10 text-base leading-relaxed text-muted-foreground">
                    {post.content.map((paragraph, index) => (
                        <p key={index} className="max-w-2xl text-pretty">
                            {renderParagraph(paragraph)}
                        </p>
                    ))}
                </div>

                <div className="mt-12 flex flex-col gap-4 rounded-2xl border border-border bg-surface-sunken p-6 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <p className="text-base font-bold text-foreground">Put this into practice</p>
                        <p className="mt-1 max-w-md text-sm leading-relaxed text-muted-foreground">
                            Browse today’s openings, or get the Android app for alerts and your tracker on the go.
                        </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                        <Button asChild>
                            <Link href="/jobs">Browse jobs</Link>
                        </Button>
                        <Button asChild variant="outline">
                            <Link href="/app">Get the app</Link>
                        </Button>
                    </div>
                </div>
            </article>

            {others.length > 0 && (
                <section aria-labelledby="more-posts" className="mt-16 max-w-3xl">
                    <h2 id="more-posts" className="text-sm font-semibold text-foreground">
                        More from the blog
                    </h2>
                    <div className="mt-4 border-t border-border">
                        {others.map((other) => (
                            <Link
                                key={other.id}
                                href={`/blog/${other.id}`}
                                className="group flex items-center justify-between gap-4 border-b border-border py-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                            >
                                <span>
                                    <span className="block text-xs font-semibold uppercase tracking-wider text-primary">
                                        {other.category} · {other.date}
                                    </span>
                                    <span className="mt-1.5 block font-display text-lg font-bold leading-snug tracking-tight transition-colors group-hover:text-primary">
                                        {other.title}
                                    </span>
                                </span>
                                <ArrowRightIcon className="h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-150 ease-out group-hover:translate-x-0.5 group-hover:text-primary motion-reduce:transform-none" aria-hidden="true" />
                            </Link>
                        ))}
                    </div>
                </section>
            )}
        </main>
    );
}