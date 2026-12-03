/**
 * One-off backfill for the versioned OG cards.
 *
 * Cards are only written on publish and on edit, and their R2 keys now include
 * `updatedAt`. Listings that were published before that change therefore have
 * no current-version object yet, while their metadata already points at one.
 * This enqueues a render for every published listing (and every company that
 * has one) so the worker can fill the gap in batches. Safe to re-run: each job
 * reads the row and overwrites its own versioned key.
 *
 * Usage: pnpm --filter fresherflow-api backfill:og
 * Requires Redis + a running worker (queue `media`).
 */
import 'dotenv/config';
import { prisma } from '@fresherflow/database';
import { getQueue, QUEUE_NAMES } from '@fresherflow/queue';

const BATCH_SIZE = 200;

async function main(): Promise<void> {
    const opportunities = await prisma.opportunity.findMany({
        where: { status: 'PUBLISHED', category: 'EMPLOYMENT' },
        select: { id: true, company: true },
        orderBy: { updatedAt: 'desc' },
    });

    const companies = [...new Set(opportunities.map((row) => row.company).filter(Boolean))];
    console.log(`[backfill-og] ${opportunities.length} jobs, ${companies.length} companies`);

    const queue = getQueue(QUEUE_NAMES.media);
    let queued = 0;

    for (let i = 0; i < opportunities.length; i += BATCH_SIZE) {
        const batch = opportunities.slice(i, i + BATCH_SIZE);
        await queue.addBulk(batch.map((row) => ({
            name: 'og-render',
            data: { kind: 'job' as const, id: row.id },
        })));
        queued += batch.length;
        console.log(`[backfill-og] queued ${queued}/${opportunities.length} jobs`);
    }

    for (let i = 0; i < companies.length; i += BATCH_SIZE) {
        const batch = companies.slice(i, i + BATCH_SIZE);
        await queue.addBulk(batch.map((company) => ({
            name: 'og-render',
            data: { kind: 'company' as const, id: company },
        })));
        console.log(`[backfill-og] queued companies ${Math.min(i + BATCH_SIZE, companies.length)}/${companies.length}`);
    }

    await queue.close();
    console.log('[backfill-og] done');
}

main()
    .catch((err) => {
        console.error('[backfill-og] failed', err);
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
