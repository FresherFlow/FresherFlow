import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ContributeHub } from '@/features/contribute/components/ContributeHub';
import { Skeleton } from '@/ui/Skeleton';

export const metadata: Metadata = {
    title: 'Contribute',
    description:
        'Share a job, walk-in drive, or interview experience with other freshers. Reviewed before it goes live.',
};

export default function ContributePage() {
    return (
        <main className="mx-auto w-full max-w-4xl px-4 py-8 md:py-12 space-y-8">
            <header className="space-y-2">
                <h1 className="text-2xl font-bold tracking-tight text-foreground">Contribute</h1>
                <p className="text-sm text-muted-foreground">
                    Share opportunities. Help other candidates.
                </p>
            </header>
            <Suspense
                fallback={
                    // Mirrors the real ContributeHub layout: the link-first
                    // share card, then the submissions heading with its
                    // history button. History rows are on demand now, so the
                    // skeleton stops where the real page stops.
                    <div className="space-y-8" aria-hidden>
                        <section className="space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
                            <Skeleton className="h-6 w-40" />
                            <Skeleton className="h-4 w-2/3" />
                            <div className="flex flex-col gap-2 sm:flex-row">
                                <Skeleton className="h-11 flex-1" />
                                <Skeleton className="h-11 w-full shrink-0 sm:w-28" />
                            </div>
                            <div className="flex flex-wrap gap-2 pt-1">
                                <Skeleton className="h-8 w-28" />
                                <Skeleton className="h-8 w-32" />
                                <Skeleton className="h-8 w-40" />
                            </div>
                        </section>
                        <section className="space-y-3">
                            <div className="flex items-center justify-between">
                                <Skeleton className="h-6 w-44" />
                                <Skeleton className="h-8 w-28" />
                            </div>
                        </section>
                    </div>
                }
            >
                <ContributeHub />
            </Suspense>
        </main>
    );
}
