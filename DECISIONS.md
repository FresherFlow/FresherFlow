# FresherFlow — frozen platform decisions

**Status:** authoritative. This file wins over `docs/deploy.md`, every
`docs/reviews/*` document, and any dashboard state. A decision changes only by
editing this file in the same pull request that changes the behaviour.

**Why this file exists:** the postmortems were correct and were never executed.
Until the decisions below are written in one place and treated as frozen, every
session re-litigates the platform and the product moves sideways.

---

## 0. Why the last year felt random — measured, not opinion

Three deployment stories exist in this tree at the same time:

| Artifact | Says the web runs on |
|---|---|
| `docs/deploy.md` | Cloudflare Workers, behind `web-ci.yml` -> Wrangler deploy |
| `.github/workflows/web-ci.yml` | Cloudflare Workers (last step: `opennextjs-cloudflare deploy`) |
| `apps/web/wrangler.jsonc` + `open-next.config.ts` | Cloudflare Workers (`.open-next/worker.js`) — the live web config since 2026-12-05 |

And the one plan that had measurements behind it was not started:

- `docs/reviews/2026-12-04-deployment-postmortem/TASKS.md` — **no box checked**.
  The same tree still has `export const revalidate = false` on all 29 public
  routes, and `apps/api/src/routes/admin/system.ts` still POSTs `/api/revalidate`.
- Four days after that plan was written, 12 platform files were still churning
  (`.github/*`, `wrangler.jsonc`, `open-next.config.ts`, `render.yaml`, CI).
- `render.yaml` runs the API, the worker **and Redis** on `plan: free`, and
  documents `.github/workflows/cron.yml` as the keep-alive for them. That
  workflow no longer exists. Nothing pings the API, so it spins down and the
  first real visitor pays a cold start of tens of seconds. The worker — a
  BullMQ consumer that must be always-on — spins down with it.

**Conclusion.** The product is not unstable because the architecture is wrong.
It is unstable because decisions were never frozen, so each fix added a layer
instead of removing a cause. The correction is subtraction and ownership, not
another migration.

---

## 1. Frozen decisions

| # | Decision | Frozen value |
|---|---|---|
| D-1 | Web runtime | **Cloudflare Workers** (OpenNext), one target. `apps/web/wrangler.jsonc` + `apps/web/open-next.config.ts`, deployed by `web-ci.yml` via Wrangler. Supersedes the 2026-12-04 Vercel freeze — recorded here in the same change per section 5.5. |
| D-2 | Cloudflare on app hostnames | **Proxied — Cloudflare is the origin.** `fresherflow.in` and `admin.fresherflow.in` are custom-domain routes to the `fresherflow-web` Worker; `www` redirects to the apex. One cache only: the Worker and its R2 incremental cache. |
| D-3 | Cloudflare proxy | **Only** `cdn.fresherflow.in` (R2 artifacts, versioned URLs). |
| D-4 | Public page caching | ISR storage in the R2 incremental cache (`NEXT_INC_CACHE_R2_BUCKET`) on Workers. Supersedes the 2026-12-04 on-demand-only freeze: the Vercel ISR-write pricing behind it no longer applies; revisit if R2 ops or Worker CPU are measured high. |
| D-5 | Publish freshness | A 5-minute TTL. No revalidation webhook in the publish path. |
| D-6 | API + worker hosting | **Render**, on a **paid** instance. `render.yaml` is the only source of Render config. |
| D-7 | Database | Neon Postgres via Prisma. Migrations run by `pnpm deploy:api`, only on API deploy. |
| D-8 | Artifacts | R2 behind `cdn.fresherflow.in`, versioned keys, signed reads. |
| D-9 | Env surface | `apps/*/env.contract.json`. One reader (`env` from `@fresherflow/utils`). |
| D-10 | Release path | CI -> `opennextjs-cloudflare deploy` (Wrangler) for web; `render.yaml` sync for API/worker. No second path. |
| D-11 | Adding a layer | Requires naming the layer it replaces. Otherwise it is not merged. |

### D-1 / D-2 / D-3 — one cache, one purge path

> Updated 2026-12-05: the Worker is now the origin, so there is no second cache in front of it; the paragraphs below are the pre-migration rationale.

The Dec 4 postmortem measured `fresherflow.in` answering from **Cloudflare →
Vercel**, with only the Vercel layer purgeable. The publish webhook reaches
Vercel; Cloudflare keeps serving the previous HTML for up to two hours, and a
bogus URL stayed a cached 404 for four days. That is the bug that was repeatedly
diagnosed as "ISR broke after deploy".

Cloudflare stays, because it is the CDN for R2 in the same zone. It just stops
caching the app. One purge path, one explanation for staleness.

### D-4 / D-5 — stop paying for prerender storage

Measured 2026-12-04, over 8 days with no human traffic: **62 K ISR writes of a
200 K allowance**, **107 K function invocations**, **1 h 28 m of a 4 h CPU
allowance**. At that pace both walls return around **Dec 26**.

A CDN hit under `s-maxage` costs zero ISR writes and zero invocations. Storing
573 pages and re-storing them on every crawl costs both. So public pages render
on demand and are cached by the CDN; 404/410 answers are `no-store`; the tag
lists, `/api/revalidate` callers and the worker version-gate sweep are deleted.
This removes code — it adds nothing.

### D-6 — Render free tier is the sleeping, and it is a money decision

`render.yaml` sets `plan: free` on `fresherflow-api`, `fresherflow-worker` and
`fresherflow-redis`. A Render free web service spins down when idle. That gives:

- first request after idle: tens of seconds of cold start, visible to users and
  to crawlers, and it counts against every health check that wakes it;
- the worker stops consuming BullMQ while asleep, so OG cards, feed rebuilds,
  alerts and expiry **queue up instead of failing** — a correctness bug that
  looks like "the site is stale again";
- free Redis has no persistence guarantee, so queued work can vanish.

**No code change fixes this.** A keep-alive ping was the previous workaround; its
workflow no longer exists, which is why the symptom came back. Reinstating the
ping would treat a symptom, and Render itself does not support keeping a free
instance up. The decision is to pay for the two always-on services. This is the
highest-impact change available in this repository and it needs no PR.

### D-11 — the rule that would have prevented most of this

Every expensive layer here was added to compensate for the cost of the one
before it: R2 feeds to avoid DB reads → signed URLs to protect them → Cloudflare
to save CPU → revalidation fan-out to keep it fresh → ISR-spike mitigations to
survive the fan-out. At 573 rows, none of it was necessary.

A change that adds a system must name the system it deletes. This is the
non-negotiable one.

---

## 2. Cloudflare Workers for `apps/web` — live since 2026-12-05

Supersedes the 2026-12-04 parked state. Owner decision 2026-12-05: finish the
Workers migration and deploy web from `web-ci.yml` via Wrangler (GitHub
Actions), with the R2 incremental cache (`NEXT_INC_CACHE_R2_BUCKET`, bucket
`fresherflow-web-cache`) storing prerendered pages.

Prerequisites before the first deploy (see `docs/deploy.md` -> Web —
Cloudflare Workers): create the R2 bucket, set repo secrets
`CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`, `wrangler secret put` the
server secrets, set repo Variables for the build-time `NEXT_PUBLIC_*` values,
and confirm the custom-domain routes. The old parked copy under
`infrastructure/cloudflare-workers-web/` is deleted; `apps/web/wrangler.jsonc`
is the only web runtime config.

Tag cache storage (measured 2026-12-09): the sharded Durable Object tag cache breached the 100,000/day Free Durable Objects cap on 2026-12-08 (57,613 / 53,728 / 75,834 sampled DO requests on Dec 6/7/8; billable DO operations higher) and operations were blocked until the 2026-12-09 00:00 UTC reset. Tag cache moves to D1 (`NEXT_TAG_CACHE_D1`, database `fresherflow-web-tag-cache`, schema `apps/web/tag-cache-schema.sql`); no Durable Object remains on the request path (the queue was already the memory queue). Done when DO requests for `fresherflow-web` measure 0/day after deploy and no DO-limit alert fires.

## 3. What is broken right now

Ordered by user impact, each verified in this worktree:

| # | Fault | Evidence | Owner |
|---|---|---|---|
| P0-1 | API sleeps; worker stops consuming | `render.yaml` `plan: free` on api + worker; the keep-alive `cron.yml` it cites is absent | ops (money) |
| P0-2 | Two caches, one purgeable | postmortem §F1: `cf-cache-status: HIT` + `x-vercel-cache: HIT` | ops (dashboard) |
| P0-3 | Public pages still store ISR | 29 `export const revalidate = false` under `apps/web/src/app` | web |
| P1-4 | `/jobs` is uncrawlable | measured 746 KB HTML, 2 job links, both category pages | web |
| P1-5 | 404s cached for days | 4-day cached 404 measured 2026-12-04 | web |
| P1-6 | Expired listings keep `JobPosting` markup | sitemap lists expired rows; manual-action risk | web |
| P1-7 | `apps/ingestion` has no declared host or owner | the `render.yaml` header block | owner |
| P2-8 | A dead Vercel worker project | 12 deployments, all `Canceled` | ops |

---

## 4. Work now — in this order, one at a time

Each row is a separate release. Do not batch them. Every row has a done-test
that a machine can check.

| # | Change | Done when |
|---|---|---|
| W1 | Freeze decisions: this file, corrected `docs/deploy.md` | `grep` finds no contradicting platform claim |
| W2 | Cloudflare → DNS-only for `fresherflow.in`, `www`, `admin` | `curl -sSI https://fresherflow.in/ \| grep -c cf-cache-status` → `0`; `cdn.fresherflow.in` still proxied |
| W3 | Paid instances for `fresherflow-api`, `fresherflow-worker`, Redis | `curl -w '%{time_total}'` on `/api/health` < 1 s after 30 idle min; worker up 24 h |
| W4 | Execute postmortem `T0a`–`T0c` (delete ISR + revalidation, reject bad slugs early) | `s-maxage=300` on a job page; ISR writes flat 24 h while ~500 URLs crawl; `POST /api/revalidate` = 0 |
| W5 | `/jobs` links every listing with a real `<a>` | `curl -s .../jobs \| grep -oE 'href="/jobs/[a-z0-9-]+"' \| sort -u \| wc -l` ≥ 20 |
| W6 | Decide `apps/ingestion`: declare it in `render.yaml` with an owner, or delete the callers | the header block in `render.yaml` is deleted, not annotated |

W4 is blocked on W2 **on purpose**: `s-maxage` is only worth adopting when there
is exactly one cache to honour it. Doing W4 first means tuning a TTL that
Cloudflare will override — which is the mistake that produced 62 K ISR writes.

Only after W1–W5 is "rebuild from zero" a real option, and it is a separate
decision — not something to start while the current deploy path is unstable.

---

## 5. Change control

These are the rules that stop a year repeating. They apply to humans and agents.

1. **One kind of change per release**: platform, cache, or feature. Never two.
   The postmortem's last rule — do not migrate and restructure at the same
   time — is the whole of this rule.
2. **A done-test before the change.** No verifiable acceptance, no merge.
3. **Delete before add.** See D-11. Name the layer being removed.
4. **Freeze window.** Seven days after a platform change, features only. No
   cache or deploy-config edits in that window.
5. **Needs an explicit decision here** (not a drive-by PR): changing a runtime,
   adding a cache layer, adding a service to a blueprint, changing the release
   path, or adding an env var to more than one service.
6. **Measure, then claim.** No "faster" or "fixed" without a number observed
   before and after — the postmortem's M1 is that the baseline template is still
   blank a year in.
7. **Dashboards are not sources of truth.** `render.yaml`, `vercel.json`,
   `web-ci.yml` and this file are. A dashboard edit that disagrees with them is
   overwritten on the next sync — that is how the worker's start command broke.

---

## 6. Do not

- Do not put a second cache in front of the app (D-2). Cloudflare is the origin now, so the Worker is the cache — there is no second layer in front of it.
- Do not add a `revalidate` timer to a public route other than the D-5 five-minute TTL (`300`), and do not rely on the `/api/revalidate` webhook as a freshness guarantee — verified Dec 2026: it does not deliver, and pages served stale HITs until the TTL landed.
- Do not call `revalidatePath()` for a hub or list page.
- Do not keep a free instance alive with a ping. Pay for the instance (D-6).
- Do not migrate the platform and change the app in the same release.
- Do not start a from-zero rebuild without the budget in the postmortem §D3.
- Do not treat the generic architecture write-ups under `docs/` as authoritative.
  They are reference reading. This file is the decision.

---

## 7. Open decisions — need the owner, not an agent

| # | Question | Blocks |
|---|---|---|
| O-1 | Is `apps/ingestion` production-critical, and who owns its host? | W6, `INGESTION_URL` for api + web |
| O-2 | Search Console: any manual action, and what does *Pages → Not indexed* say? | any SEO recovery claim |
| O-3 | Baseline numbers: visitors, returns, apply clicks, signups | every future "did it work" |

Until O-2 is answered, no one can honestly say the indexing work succeeded.
Until O-3 is filled, no one can say a change helped.
