// This file configures the initialization of Sentry on the client.
// The added config here will be used whenever a users loads a page in their browser.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/
//
// The SDK (~140 KB gzip core + ~40 KB Replay) is loaded lazily after window
// load / idle instead of as a static import: a static import puts Sentry in
// the root main chunks and its parse + replay recording compete with first
// paint and hydration on every page, including anonymous ones. Config and
// sample rates are unchanged — only the timing moves.

import type * as SentryTypes from "@sentry/nextjs";

type SentryModule = typeof SentryTypes;

let initPromise: Promise<SentryModule> | null = null;

function initSentry(): Promise<SentryModule> {
  initPromise ??= import("@sentry/nextjs").then((Sentry) => {
    Sentry.init({
      dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,

      // Adjust this value in production, or use tracesSampler for greater control
      tracesSampleRate: 1,

      // Setting this option to true will print useful information to the console while you're setting up Sentry.
      debug: false,

      replaysOnErrorSampleRate: 1.0,

      // This sets the sample rate to be 10%. You may want this to be 100% while
      // in development and sample at a lower rate in production
      replaysSessionSampleRate: 0.1,

      // You can remove this option if you're not planning to use the Sentry browser profiling integration
      profilesSampleRate: 1.0,

      integrations: [
        Sentry.replayIntegration(),
      ],
    });
    return Sentry;
  });
  return initPromise;
}

export async function onRouterTransitionStart(
  ...args: Parameters<typeof SentryTypes.captureRouterTransitionStart>
) {
  if (!process.env.NEXT_PUBLIC_SENTRY_DSN) return;
  const Sentry = await initSentry();
  return Sentry.captureRouterTransitionStart(...args);
}

if (process.env.NEXT_PUBLIC_SENTRY_DSN && typeof window !== "undefined") {
  const start = () => {
    const idle = window.requestIdleCallback?.bind(window);
    if (idle) idle(() => void initSentry(), { timeout: 3000 });
    else window.setTimeout(() => void initSentry(), 2000);
  };
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
}