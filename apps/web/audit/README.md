# Automated website audit (Lighthouse + Playwright)

Repeatable baseline audit for the FresherFlow web app. This is tooling only —
it never modifies application code. Fix issues from the report, then rerun
the same command to prove the fix.

## Run

```bash
# Local: reuses a running server on 3101, else starts the standalone
# production build if present, else `next dev` (pessimistic scores).
pnpm test:audit

# Against the deployed site
pnpm test:audit:prod

# Subsets / options
node apps/web/audit/run-audit.mjs --routes=/,/jobs,/login --devices=mobile,desktop
node apps/web/audit/run-audit.mjs --devices=mobile375,mobile390,desktop --limit=5
node apps/web/audit/run-audit.mjs --base-url https://fresherflow.in --concurrency=2
node apps/web/audit/run-audit.mjs --strict --fail-under=70   # exit 1 below threshold
```

Root alias: `pnpm test:audit` (same command).

## What it does

1. **Discovers routes** — static pages under `src/app/(public)` plus `/login`
   and `/signup`; dynamic patterns (`/jobs/[slug]`, …) get one live sample
   each from `/sitemap.xml`. Admin/user/moderator/dev routes are excluded:
   unauthenticated they only measure a login redirect.
2. **Lighthouse** per route × device using the official presets — mobile:
   `lighthouse:default` (Moto G Power emulation + mobile throttling, the
   Chrome DevTools default), desktop: the official desktop preset
   (formFactor + desktopDense4G throttling + desktop UA, widened to
   1440px). `mobile375`/`mobile390` are available for extra viewport depth.
   Mobile scores are expected to be lower: mobile throttling (slow 4G +
   CPU slowdown) is far stricter than the desktop preset. Configs land in
   `reports/latest/configs/`, full JSON LHRs in `reports/latest/lighthouse/`.
3. **Playwright** functional pass over the same routes at 375 / 390 / 1440:
   console and page errors, failed requests, horizontal overflow, broken
   images, missing titles. Screenshots are saved only for failing checks.
4. **Report** — `summary.json` (machine-readable) and `report.html`
   (average scores per device, route-by-route table with LCP/CLS/TBT,
   most frequent failed audits, and a separate failed-to-load list — routes
   are never silently dropped).

## Exit codes

- Baseline (default): `0`, unless at least one route/device run failed to load.
- `--strict --fail-under=N`: also `1` when any category score is below `N`.
- `2`: the audit itself could not run (e.g. target unreachable).

## Caveats

- Emulated mobile/desktop Lighthouse ≠ a physical phone. Spot-check real
  devices for layout-critical pages.
- `next dev` scores are pessimistic (no production optimisation). For a true
  baseline use the standalone build (`pnpm build:web`) or `--base-url` the
  deployed site.
- Lighthouse is a devDependency of `apps/web`; nothing here ships at runtime.

## CI

`.github/workflows/lighthouse-audit.yml` runs this weekly and on manual
dispatch against production, uploading the report as an artifact. It is
deliberately not a PR gate yet — turn on `--strict` once the baseline is green.