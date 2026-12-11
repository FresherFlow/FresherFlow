import { Skeleton } from '@/ui/Skeleton';
import { SkeletonJobCard } from '@/features/jobs/components/OpportunitySkeletons';
function KeyDatesSkeleton() {
    return (
        <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                <Skeleton variant="pill" className="h-4 w-4 shrink-0" />
                <Skeleton className="h-4 w-24" />
            </div>
            <div className="space-y-2">
                {Array.from({ length: 6 }).map((_, index) => (
                    <div key={index} className="flex items-center justify-between py-1.5 border-b border-border/30 last:border-0">
                        <Skeleton className="h-3.5 w-28" />
                        <Skeleton className="h-3.5 w-24" />
                    </div>
                ))}
            </div>
        </div>
    );
}

function ImportantLinksSkeleton() {
    return (
        <div className="bg-card border-2 border-primary/20 rounded-xl overflow-hidden shadow-sm">
            <div className="bg-primary/5 border-b-2 border-primary/20 p-3">
                <Skeleton className="h-4 w-32" />
            </div>
            <div className="p-3 space-y-3">
                <Skeleton variant="panel" className="h-11 w-full" />
                <div className="divide-y divide-border/50 border border-border rounded-lg overflow-hidden">
                    {Array.from({ length: 3 }).map((_, index) => (
                        <div key={index} className="flex items-center justify-between gap-2 p-2.5">
                            <Skeleton className="h-3 w-28" />
                            <Skeleton variant="pill" className="h-6 w-20" />
                        </div>
                    ))}
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1">
                    {Array.from({ length: 3 }).map((_, index) => (
                        <Skeleton key={index} variant="panel" className="h-9 w-full" />
                    ))}
                </div>
            </div>
        </div>
    );
}

function FeeSkeleton() {
    return (
        <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                <Skeleton variant="pill" className="h-4 w-4 shrink-0" />
                <Skeleton className="h-4 w-32" />
            </div>
            <div className="space-y-2">
                {Array.from({ length: 2 }).map((_, index) => (
                    <div key={index} className="flex items-center justify-between bg-muted/10 border border-border/50 p-2.5 rounded-lg">
                        <Skeleton className="h-3.5 w-28" />
                        <Skeleton className="h-3.5 w-16" />
                    </div>
                ))}
            </div>
            <Skeleton className="h-3 w-4/5" />
        </div>
    );
}

function AgeSkeleton() {
    return (
        <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                <Skeleton variant="pill" className="h-4 w-4 shrink-0" />
                <Skeleton className="h-4 w-28" />
            </div>
            <div className="space-y-4">
                <div className="space-y-1">
                    <Skeleton className="h-3 w-16" />
                    <Skeleton className="h-4 w-28" />
                </div>
                <Skeleton variant="pill" className="h-5 w-44" />
            </div>
        </div>
    );
}

/**
 * Mirrors GovernmentJobDetailView, block for block: header summary card
 * (badges row, recruiting body, title, category chips, logo, tight
 * description, 3-up meta), Quick Overview table, Key Dates / Important
 * Links / Fee / Age (stacked on mobile, sidebar on desktop), a salary
 * section card, then Related. Heights follow the real cards so the
 * streamed-in page does not jump when data lands.
 */
export default function GovernmentDetailSkeleton() {
    return (
        <div className="min-h-screen pb-16 bg-background" aria-hidden="true">
            <div className="mx-auto max-w-7xl px-4 pt-4 pb-4 md:py-8 space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start space-y-4 lg:space-y-0">
                    <div className="lg:col-span-2 space-y-4">
                        <div className="bg-card border border-border rounded-xl p-5 md:p-6 shadow-sm space-y-4">
                            <div className="flex flex-col-reverse md:flex-row items-start justify-between gap-4 md:gap-6">
                                <div className="flex-1 min-w-0 space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <Skeleton variant="pill" className="h-6 w-24" />
                                            <Skeleton variant="pill" className="h-6 w-16" />
                                        </div>
                                        <Skeleton variant="pill" className="h-7 w-36 hidden sm:block" />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Skeleton className="h-3 w-40" />
                                        <Skeleton className="h-7 w-4/5 md:h-8" />
                                        <div className="flex gap-1.5 pt-1">
                                            <Skeleton variant="pill" className="h-5 w-16" />
                                            <Skeleton variant="pill" className="h-5 w-20" />
                                        </div>
                                    </div>
                                </div>
                                <div className="shrink-0 self-start md:self-center">
                                    <Skeleton variant="panel" className="h-14 w-14 md:h-20 md:w-20" />
                                </div>
                            </div>
                            <div className="space-y-2">
                                <Skeleton className="h-4 w-full" />
                                <Skeleton className="h-4 w-5/6" />
                                <Skeleton className="h-4 w-2/3" />
                            </div>
                            <div className="grid grid-cols-3 gap-4 pt-4 border-t border-border/50">
                                {Array.from({ length: 3 }).map((_, index) => (
                                    <div key={index} className="space-y-1.5">
                                        <Skeleton className="h-3 w-16" />
                                        <Skeleton className="h-4 w-20" />
                                    </div>
                                ))}
                            </div>
                        </div>

                        <div className="bg-card border border-border rounded-xl overflow-hidden shadow-sm">
                            <div className="px-5 py-3.5 border-b border-border bg-muted/30">
                                <Skeleton className="h-4 w-32" />
                            </div>
                            <div>
                                {Array.from({ length: 8 }).map((_, index) => (
                                    <div key={index} className="flex items-center justify-between gap-4 px-4 py-3 border-b border-border/40 last:border-0">
                                        <Skeleton className="h-3.5 w-32" />
                                        <Skeleton className="h-3.5 w-40" />
                                    </div>
                                ))}
                            </div>
                        </div>

                        <div className="lg:hidden space-y-4">
                            <KeyDatesSkeleton />
                            <ImportantLinksSkeleton />
                            <FeeSkeleton />
                            <AgeSkeleton />
                        </div>

                        <div className="bg-card border border-border rounded-xl p-5 shadow-sm space-y-4">
                            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                                <Skeleton variant="pill" className="h-5 w-5 shrink-0" />
                                <Skeleton className="h-4 w-52" />
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {Array.from({ length: 2 }).map((_, index) => (
                                    <div key={index} className="bg-muted/10 border border-border/40 p-4 rounded-xl space-y-2">
                                        <Skeleton className="h-3 w-32" />
                                        <Skeleton className="h-6 w-36" />
                                        <Skeleton className="h-3 w-24" />
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>

                    <div className="space-y-4">
                        <div className="hidden lg:block"><KeyDatesSkeleton /></div>
                        <div className="hidden lg:block"><ImportantLinksSkeleton /></div>
                        <div className="hidden lg:block"><FeeSkeleton /></div>
                        <div className="hidden lg:block"><AgeSkeleton /></div>
                    </div>
                </div>

                <div className="pt-6 border-t border-border space-y-4">
                    <Skeleton className="h-5 w-44" />
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {Array.from({ length: 3 }).map((_, index) => (
                            <SkeletonJobCard key={index} variant="compact" />
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
}
