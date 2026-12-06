import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";
import doShardedTagCache from "@opennextjs/cloudflare/overrides/tag-cache/do-sharded-tag-cache";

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
// Queue intentionally left as the OpenNext dummy default: wiring the
// Durable Object queue enlarged cold-start memory enough to intermittently
// exceed Worker resource limits (Error 1102) on first hits. Dummy-queue
// background revalidation errors are log noise only; regeneration happens
// in-foreground on the next hit (REVALIDATED) which measured far more
// reliable. Revisit only with a startup-memory budget check.
export default defineCloudflareConfig({
  incrementalCache: r2IncrementalCache,
  tagCache: doShardedTagCache(),
});
