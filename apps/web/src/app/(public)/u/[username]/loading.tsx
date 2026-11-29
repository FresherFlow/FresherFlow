import { cn } from '@/ui/cn';

/**
 * Profile page skeleton.
 *
 * Mirrors the live page's single-column shape — identity header, action row, then
 * hairline-separated sections — so the page does not reflow when data resolves.
 * Only the tokens the design system already uses for loading (`animate-pulse` +
 * `bg-muted`) appear here.
 */
export default function ProfilePageLoading() {
    return (
        <div className="min-h-screen w-full bg-background">
            <nav aria-label="Loading profile sections" className="border-b border-border px-4 py-2 sm:px-6">
                <div className="mx-auto flex w-full max-w-3xl gap-2">
                    {['w-20', 'w-18', 'w-22', 'w-18'].map((width, index) => (
                        <div key={index} className={cn('h-8 animate-pulse rounded-md bg-muted', width)} />
                    ))}
                </div>
            </nav>
            <main className="mx-auto w-full max-w-3xl px-4 pb-12 sm:px-6">
                <div className="flex items-start gap-4 border-b border-border pb-8">
                    <div className="h-20 w-20 shrink-0 animate-pulse rounded-xl bg-muted sm:h-24 sm:w-24" />
                    <div className="min-w-0 flex-1 space-y-3 pt-1">
                        <div className="h-8 w-56 animate-pulse rounded-md bg-muted" />
                        <div className="h-4 w-32 animate-pulse rounded-md bg-muted/60" />
                        <div className="h-4 w-72 max-w-full animate-pulse rounded-md bg-muted/60" />
                        <div className="flex gap-2 pt-1">
                            <div className="h-4 w-24 animate-pulse rounded-md bg-muted/60" />
                            <div className="h-4 w-20 animate-pulse rounded-md bg-muted/60" />
                        </div>
                    </div>
                </div>

                <div className="flex gap-2 border-b border-border py-5">
                    <div className="h-10 w-32 animate-pulse rounded-md bg-muted" />
                    <div className="h-10 w-24 animate-pulse rounded-md bg-muted/60" />
                </div>

                {[0, 1].map((block) => (
                    <div key={block} className="space-y-4 border-b border-border py-8">
                        <div className="h-5 w-28 animate-pulse rounded-md bg-muted" />
                        <div className="h-4 w-full animate-pulse rounded-md bg-muted/60" />
                        <div className="h-4 w-5/6 animate-pulse rounded-md bg-muted/60" />
                        <div className="h-4 w-2/3 animate-pulse rounded-md bg-muted/60" />
                    </div>
                ))}
            </main>
        </div>
    );
}
