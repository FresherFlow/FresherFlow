# Infrastructure

One page for what runs where. Decisions are frozen in `../DECISIONS.md`; per-service
build commands and env ownership are in `docs/deploy.md`. If this page and a
dashboard disagree, the dashboard is wrong and this page plus the config file it
names are right.

## Runtimes

| Surface | Runs on | Config in repo | Health |
|---|---|---|---|
| Web (Next.js) | Cloudflare Workers (OpenNext) | `apps/web/wrangler.jsonc`, `apps/web/open-next.config.ts`, `.github/workflows/web-ci.yml` | `/` |
| API (Express) | Render | `render.yaml` | `/api/health` |
| Worker (BullMQ) | Render | `render.yaml` | `/` |
| Ingestion (scrapers) | Render — **not declared** | none | `/health` |
| MCP | Cloudflare Workers | `apps/mcp/wrangler.jsonc` | `/` |
| Artifacts | Cloudflare + R2 | env only | — |
| Database | Neon Postgres | env `DATABASE_URL` | — |
| Queue | Render Redis | `render.yaml` (`fromService`) | — |

`apps/ingestion` is a real production service with no entry in `render.yaml`. Its
callers are `apps/api/src/routes/admin/targets.ts`, `apps/web/src/app/api/search/route.ts`
and `apps/web/src/app/api/admin/discovery/jobs/process/route.ts`; its address
arrives only through `INGESTION_URL`. Until its host and owner are recorded here,
production cannot be rebuilt from this repository.

## Cloudflare zone matrix

This is the part that lives only in the dashboard, and the part that caused the
"publish worked but the site is old" bug. **Proxied is only correct when
Cloudflare is the origin, or when the objects behind it are versioned.**

| Hostname | Proxied | Behind it | Why |
|---|---|---|---|
| `fresherflow.in` | Proxied | Cloudflare Worker (`fresherflow-web`) | The Worker **is** the origin; custom-domain route in `apps/web/wrangler.jsonc` |
| `www.fresherflow.in` | Proxied | Cloudflare redirect -> apex | 301 www -> apex (dashboard redirect rule); never serve duplicate content |
| `admin.fresherflow.in` | Proxied | Cloudflare Worker (`fresherflow-web`) | Same app, admin host; `ADMIN_WEB_HOST` var + blanket noindex |
| `api.fresherflow.in` | **DNS-only** | Render | no HTML to cache; keeps API latency direct |
| `cdn.fresherflow.in` | Proxied | R2 | keys are versioned, so a stale copy is harmless |
| `mcp.fresherflow.in` | Proxied | Cloudflare Worker | the Worker *is* the origin |

Changing a row above is a platform decision (`DECISIONS.md` D-2 / D-3), not a
dashboard tweak.

## Release paths

Only these exist. There is no second way to ship any surface.

| Surface | Trigger | Steps |
|---|---|---|
| Web | push to `main` | `web-ci.yml`: typecheck -> structure gate -> `cf:build` -> smoke -> `cf:deploy` (Wrangler). The deploy step **fails the build** if `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` secrets are missing |
| API | Render blueprint sync on deploy | `pnpm install --frozen-lockfile && pnpm deploy:api` (this applies Prisma migrations) |
| Worker | Render blueprint sync on deploy | build `fresherflow-worker`, then `pnpm --filter fresherflow-worker start` |
| MCP | manual | `wrangler deploy` from `apps/mcp` |

There is no Vercel in the path any more (`vercel.json` is deleted): the Wrangler deploy in `web-ci.yml` is the only path, so a red CI cannot ship.

## Deploy order

1. **Migrations** — deploying the API runs them.
2. **Worker** — must be up before the first publish, or OG/feed jobs queue.
3. **Web** — reads the API and the worker's artifacts.
4. **Publish one listing** and confirm in the worker log: `[og-render] Uploaded OG card`, `[feed] job <id> completed`.

## Rollback

| Surface | How | Notes |
|---|---|---|
| Web | `wrangler rollback` from `apps/web`, or Dashboard -> Workers -> `fresherflow-web` -> Deployments -> Rollback | previous Worker version |
| API / worker | Render → Deploys → previous → Rollback | independent; an old worker can consume jobs a new API wrote |
| Env | not versioned | restore the previous values too, or old code runs against a new contract |

## Not here, on purpose

- No Terraform, no ECS, no Kubernetes. There is no AWS account in the release path.
- Web runtime config lives in `apps/web/wrangler.jsonc` (the former parked copy under `infrastructure/cloudflare-workers-web/` was deleted when the migration finished on 2026-12-05).
