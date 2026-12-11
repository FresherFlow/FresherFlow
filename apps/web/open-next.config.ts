import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";
import d1NextTagCache from "@opennextjs/cloudflare/overrides/tag-cache/d1-next-tag-cache";
import memoryQueue from "@opennextjs/cloudflare/overrides/queue/memory-queue";

// Prerendered/ISR pages are stored in R2 (binding NEXT_INC_CACHE_R2_BUCKET,
// bucket fresherflow-web-cache in wrangler.jsonc). Create the bucket before
// the first deploy: wrangler r2 bucket create fresherflow-web-cache
//
// Tag cache is D1 (binding NEXT_TAG_CACHE_D1, database
// fresherflow-web-tag-cache, table `revalidations` - schema in
// tag-cache-schema.sql). It replaces the sharded Durable Object tag
// cache measured 2026-12-09: 57,613 / 53,728 / 75,834 sampled DO
// requests on Dec 6/7/8 (billable DO operations higher), breaching
// the 100,000/day Free Durable Objects cap on Dec 8 - operations
// blocked until the 2026-12-09 00:00 UTC reset, with DO-error hours
// coinciding with the worker exceededResources/503 and /jobs 500
// spikes. D1 batches each lookup into one query plus a per-request
// in-memory cache, against Free allowances of 5M reads/day and
// 100k writes/day. No Durable Object is touched on the request
// path. KV was rejected: ~3.6 reads/request against a 100k/day
// Free read cap (the reason DO was adopted originally).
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
  tagCache: d1NextTagCache,
  queue: memoryQueue,
});
