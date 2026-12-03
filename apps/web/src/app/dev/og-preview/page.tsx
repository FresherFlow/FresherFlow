const CARDS = [
    {
        title: 'Main site',
        mode: 'site',
        note: 'The existing card, used as the parity reference.',
    },
    {
        title: 'Job',
        mode: 'job',
        note: 'Role, employer mark, location and batch.',
    },
    {
        title: 'Internship',
        mode: 'internship',
        note: 'Same frame, internship label.',
    },
    {
        title: 'Walk-in',
        mode: 'walkin',
        note: 'Walk-in label; nothing here changes with the clock.',
    },
    {
        title: 'Campus drive',
        mode: 'drive',
        note: 'Long title, balanced across two lines.',
    },
    {
        title: 'Company',
        mode: 'company',
        note: 'Employer and hiring cities. No live count: the image is cached for a year.',
    },
] as const;

export default function OgPreviewPage() {
    return (
        <main className="min-h-screen bg-background px-4 py-8 md:px-6">
            <div className="mx-auto w-full max-w-6xl space-y-6">
                <div className="space-y-2">
                    <h1 className="text-xl font-bold text-foreground">OG Card Preview</h1>
                    <p className="text-sm text-muted-foreground">
                        Every surface uses the same warm-paper card. Review the job and company
                        variants here before they are generated in the worker.
                    </p>
                </div>

                <div className="grid gap-5 md:grid-cols-2">
                    {CARDS.map((card) => {
                        const src = `/api/og/job/preview?mode=${card.mode}`;
                        return (
                            <section key={card.mode} className="space-y-2">
                                <div className="flex items-baseline justify-between gap-3">
                                    <h2 className="text-sm font-bold text-foreground">{card.title}</h2>
                                    <code className="text-micro text-muted-foreground">{src}</code>
                                </div>
                                <div className="overflow-hidden rounded-xl border border-border bg-card">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={src} alt={`${card.title} OG card preview`} className="h-auto w-full" />
                                </div>
                                <p className="text-xs text-muted-foreground">{card.note}</p>
                            </section>
                        );
                    })}
                </div>
            </div>
        </main>
    );
}