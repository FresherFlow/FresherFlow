import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";
import kvNextTagCache from "@opennextjs/cloudflare/overrides/tag-cache/kv-next-tag-cache";
import doQueue from "@opennextjs/cloudflare/overrides/queue/do-queue";

// Prerendered/ISR pages are stored in R2 (binding NEXT_INC_CACHE_R2_BUCKET,
// bucket fresherflow-web-cache in wrangler.jsonc). Create the bucket before
// the first deploy: wrangler r2 bucket create fresherflow-web-cache
//
// Tag cache is KV (binding NEXT_TAG_CACHE_KV): revalidateTag() busts from
// /api/revalidate only take effect if the tags are recorded somewhere every
// isolate can read. The dummy default made tag busts a no-op, freezing
// list/hub pages at their prerendered snapshot until the next deploy.
// KV is eventually consistent (busts land within ~60s) - acceptable for
// publish-driven refresh. Namespace: wrangler kv namespace create
// fresherflow-web-tag-cache (id is in wrangler.jsonc).
//
// Queue is a Durable Object (binding NEXT_CACHE_DO_QUEUE, class
// DOQueueHandler): stale entries regenerate in the background instead of
// throwing "Dummy queue is not implemented" and forcing a foreground
// cold render on the next visitor.
export default defineCloudflareConfig({
  incrementalCache: r2IncrementalCache,
  tagCache: kvNextTagCache,
  queue: doQueue,
});
