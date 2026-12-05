import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";

// Prerendered/ISR pages are stored in R2 (binding NEXT_INC_CACHE_R2_BUCKET,
// bucket fresherflow-web-cache in wrangler.jsonc). Create the bucket before
// the first deploy: wrangler r2 bucket create fresherflow-web-cache
export default defineCloudflareConfig({
  incrementalCache: r2IncrementalCache,
});
