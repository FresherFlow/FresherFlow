import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";
import doShardedTagCache from "@opennextjs/cloudflare/overrides/tag-cache/do-sharded-tag-cache";
import memoryQueue from "@opennextjs/cloudflare/overrides/queue/memory-queue";

// Prerendered/ISR pages are stored in R2 (binding NEXT_INC_CACHE_R2_BUCKET,
// bucket fresherflow-web-cache in wrangler.jsonc). Create the bucket before
// the first deploy: wrangler r2 bucket create fresherflow-web-cache
//
// Tag cache is a sharded Durable Object cache (binding
// NEXT_TAG_CACHE_DO_SHARDED, class DOShardedTagCache): revalidateTag()
// busts from /api/revalidate record timestamps there, batched per page
// serve, instead of KV where every tag lookup billed a KV read
// (~3.6 reads/request, ~50k/day - half the Free daily allowance). The
// KV namespace fresherflow-web-tag-cache is kept bound (unused) so
// rollback is a config-only revert. DO class migration: v2 in wrangler.
//
// Queue: memory queue (not the DO queue). The DO queue enlarged
// cold-start memory enough to intermittently exceed Worker resource
// limits (Error 1102) on first hits. The dummy default threw on every
// stale hit ("Failed to revalidate stale page" error logs) and never
// revalidated in the background. Memory queue revalidates via the
// WORKER_SELF_REFERENCE service binding with per-isolate dedupe \u2014
// no DO class, no extra startup weight.
export default defineCloudflareConfig({
  incrementalCache: r2IncrementalCache,
  tagCache: doShardedTagCache(),
  queue: memoryQueue,
});
