import type { captureRequestError } from "@sentry/nextjs";

/**
 * Sentry is loaded lazily and only when a DSN is configured. A static
 * `import * as Sentry` pulls the whole SDK into every Worker isolate at
 * startup (memory/CPU on every cold start); with no DSN set — the current
 * production state — it is pure overhead and contributes to Error 1102
 * resource exceedances on first-hit renders.
 *
 * Runs on both the Node and the Edge runtime, so the reads below stay raw:
 * `env` from @fresherflow/utils pulls node:crypto and the logger in, which the
 * Edge bundle rejects outright. `NEXT_RUNTIME` is set by Next and statically
 * replaced in every bundle, so the proxy would see it too late anyway.
 */
export async function register() {
  if (!process.env.NEXT_PUBLIC_SENTRY_DSN) return;

  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("../sentry.server.config");
  }

  if (process.env.NEXT_RUNTIME === "edge") {
    await import("../sentry.edge.config");
  }
}

type CaptureRequestErrorParams = Parameters<typeof captureRequestError>;

export async function onRequestError(...args: CaptureRequestErrorParams) {
  if (!process.env.NEXT_PUBLIC_SENTRY_DSN) return;
  const Sentry = await import("@sentry/nextjs");
  return Sentry.captureRequestError(...args);
}
