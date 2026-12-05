import * as Sentry from "@sentry/nextjs";

/**
 * Runs on both the Node and the Edge runtime, so the reads below stay raw:
 * `env` from @fresherflow/utils pulls node:crypto and the logger in, which the
 * Edge bundle rejects outright. `NEXT_RUNTIME` is set by Next and statically
 * replaced in every bundle, so the proxy would see it too late anyway.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("../sentry.server.config");
  }

  if (process.env.NEXT_RUNTIME === "edge") {
    await import("../sentry.edge.config");
  }
}

export const onRequestError = Sentry.captureRequestError;
