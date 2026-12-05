<table>
  <tr>
    <td width="100" valign="center" style="border: none;">
      <img src="apps/web/public/icon-512x512.png" alt="FresherFlow" width="100" style="border-radius: 20px;" />
    </td>
    <td valign="center" style="border: none; padding-left: 20px;">
      <h1 style="margin: 0; padding: 0; border: none;">FresherFlow</h1>
      <p style="margin: 5px 0; font-size: 1.1em;">Find verified fresher jobs, internships, and walk-ins directly from company career portals—before they get buried on job boards.</p>
    </td>
  </tr>
</table>

---

<p align="center">
  <a href="https://fresherflow.in">
    <img src="https://img.shields.io/badge/Website-000000?style=for-the-badge&logo=google-chrome&logoColor=white" alt="Website" />
  </a>
  <a href="https://github.com/MukeshCheekatla/FresherFlow">
    <img src="https://img.shields.io/badge/GitHub-181717?style=for-the-badge&logo=github&logoColor=white" alt="GitHub" />
  </a>
  <a href="https://discord.gg/CcPAnWSHD">
    <img src="https://img.shields.io/badge/Discord-5865F2?style=for-the-badge&logo=discord&logoColor=white" alt="Discord" />
  </a>
  <a href="https://t.me/fresherflowin">
    <img src="https://img.shields.io/badge/Telegram-26A5E4?style=for-the-badge&logo=telegram&logoColor=white" alt="Telegram" />
  </a>
  <a href="https://whatsapp.com/channel/0029VbCkZu6FHWq0qJOOU73D">
    <img src="https://img.shields.io/badge/WhatsApp-25D366?style=for-the-badge&logo=whatsapp&logoColor=white" alt="WhatsApp" />
  </a>
  <a href="https://www.linkedin.com/company/fresherflow-in">
    <img src="https://img.shields.io/badge/LinkedIn-0A66C2?style=for-the-badge&logo=linkedin&logoColor=white" alt="LinkedIn" />
  </a>
  <a href="https://x.com/Fresherflow">
    <img src="https://img.shields.io/badge/X-000000?style=for-the-badge&logo=x&logoColor=white" alt="X" />
  </a>
  <a href="https://instagram.com/fresherflow">
    <img src="https://img.shields.io/badge/Instagram-E4405F?style=for-the-badge&logo=instagram&logoColor=white" alt="Instagram" />
  </a>
  <a href="https://www.facebook.com/FresherFlow.in">
    <img src="https://img.shields.io/badge/Facebook-1877F2?style=for-the-badge&logo=facebook&logoColor=white" alt="Facebook" />
  </a>
</p>

---

## Source visibility

FresherFlow is open source (MIT) by design. The production client bundle links the
public GitHub repository deliberately; this is not an accidental source
disclosure. See `.issues/bugs/production-bundle-links-public-source-repo.md` for the
recorded decision.

---

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| Web | Next.js 16 App Router |
| Mobile | React Native + Expo (user app + admin app) |
| Backend | Node.js + Express, TypeScript (strict) |
| Queue / Workers | BullMQ + Redis |
| Database | PostgreSQL via Prisma ORM |
| Cache | Redis |
| CDN / Storage | Cloudflare R2 (bootstrap feed, logos, assets) |
| Monorepo | Turborepo + pnpm workspaces |

---

## 📱 Android App

### Direct APK
👉 **[Download Latest APK](https://github.com/MukeshCheekatla/FresherFlow/releases/latest/download/FresherFlow.apk)**

> Enable **"Install from Unknown Sources"** in Android settings when installing.

### OTA Updates (for developers)
Hot-fix JS changes without a new binary build:
```bash
# Push to staging
eas update --branch staging --message "fix: description"

# Promote to production
eas update:republish --from-branch staging --to-branch production
```

---

## 📂 Monorepo Structure

```
├── apps/
│   ├── web/              # Next.js web portal (port 3000)
│   ├── mobile/           # User mobile app (React Native / Expo)
│   ├── api/              # Express REST API (port 5000)
│   └── worker/           # BullMQ background processor (port 5001)
├── packages/
│   ├── database/         # Prisma schema + PostgreSQL client
│   ├── types/            # Shared TypeScript types (source of truth)
│   ├── api-client/       # Typed API wrapper used by all frontends
│   ├── domain/           # Core business logic + eligibility matching
│   ├── ui/               # Shared UI components
│   └── parser/           # NLP job description parser
└── scripts/
    ├── job-discovery/    # ATS scrapers + aggregator pipeline
    └── job-processor/    # Job ingestion and submission
```

---

## 🖼️ Screenshots

<table width="100%">
  <tr>
    <td width="50%" align="center">
      <b>Opportunity Discovery</b><br/>
      <img src="apps/web/public/screenshots/discover.png" alt="Discover Feed" width="280" />
    </td>
    <td width="50%" align="center">
      <b>Structured Details</b><br/>
      <img src="apps/web/public/screenshots/details.png" alt="Job Details" width="280" />
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <b>Interactive Actions</b><br/>
      <img src="apps/web/public/screenshots/overlay.png" alt="Filters & Actions" width="280" />
    </td>
    <td width="50%" align="center">
      <b>Sharing Canvas</b><br/>
      <img src="apps/web/public/screenshots/shares.png" alt="Share Generator" width="280" />
    </td>
  </tr>
</table>

---

## 🚀 Getting Started

See **[QUICKSTART.md](./QUICKSTART.md)** for the full local setup guide.

**Short version:**

```bash
# 1. Install dependencies
pnpm install

# 2. Start Redis locally
docker compose up -d

# 3. Set up environment variables
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
# Fill in DATABASE_URL (Neon) and REDIS_URL in apps/api/.env

# 4. Run API + Web
pnpm dev:stack
```

### See a walk-in locally (no database write)

There is no seeded walk-in data, so a fresh local stack shows an empty walk-ins feed. Two dev-only paths use the checked-in fixture in `fixtures/walkins.demo.ts`:

1. **Web UI:** run `pnpm dev:web`, then open `/break-ui/walkin`. It renders the real walk-in card, date chip, venue copy and directions link against three demo drives — one deliberately has no venue, so you can check the honest empty copy. The route 404s in production and is `noindex`.
2. **MCP:** in `apps/mcp`, set `FF_DEMO_WALKINS=true` in `.dev.vars` (or wrangler vars), run `pnpm --filter fresherflow-mcp dev`, then call `find_walkins` with `{"city":"Hyderabad"}`. The tool returns the same three drives without calling the API. The deployed Worker keeps the switch at `false`.

To see a real walk-in in the product feed, publish a drive through the admin form or `submit_opportunity`, then let the feed regenerate. Nothing in these demo paths writes to the database or the CDN.

### Dev Commands

| Command | What it runs |
|---|---|
| `pnpm dev:api` | API only (port 5000) |
| `pnpm dev:web` | Web only (port 3000) |
| `pnpm dev:stack` | API + Web together |
| `pnpm dev:mobile` | Expo mobile app |
| `pnpm typecheck` | TypeScript check across all packages |
| `pnpm build` | Production build |
| `pnpm db:generate` | Regenerate Prisma client after schema changes |

---

## 🗺️ Roadmap

👉 **[ROADMAP.md](./ROADMAP.md)**

---

## 🤝 Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) to get started.

---

## ⚖️ License

Distributed under the **MIT License**. See [`LICENSE`](./LICENSE) for more details.
