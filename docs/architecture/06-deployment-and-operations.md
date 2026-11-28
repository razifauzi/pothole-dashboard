# 06 · Deployment and Operations

[← 05 Data model](05-data-model.md) · [Index](README.md)

> **Status: [IN PROGRESS].** The production artefacts (`Dockerfile`, `docker-compose.yml`, `.env.production.example`,
> `.dockerignore`, `docs/deploy/dokploy.md`) are committed on branch `feat/deploy` (worktree `agora-wt-deploy`,
> [Plan 6](../superpowers/plans/2026-11-28-plan-6-dokploy-deploy.md) Tasks 1–5). The first production deploy
> (Task 6, done by the operator on Dokploy) has **not** happened yet. The full step-by-step runbook is
> `docs/deploy/dokploy.md` on that branch.

## Deployment topology

```mermaid
flowchart LR
    DEV["ESP Mosaico devices"] -- "HTTPS :443" --> CF
    USR["Browsers (ADMIN/CREW)"] -- "HTTPS :443 + SSE" --> CF
    CF["Cloudflare edge<br/>proxied DNS agora-hack.razifauzi.com<br/>SSL/TLS: Full (strict)"]
    subgraph VPS["VPS (x86_64) running Dokploy"]
        TR["Traefik (Dokploy)<br/>Let's Encrypt cert, HTTP→HTTPS"]
        subgraph STACK["Compose service 'pothole' (docker-compose.yml)"]
            APP["app<br/>node:24-bookworm-slim, user node<br/>prisma migrate deploy → node --import tsx src/index.ts<br/>:3000, HEALTHCHECK /api/health"]
            PDB[("pothole-db<br/>postgis/postgis:18-3.6<br/>profile 'bundled' (option b)")]
        end
        EXT[("Dokploy Postgres service<br/>image switched to postgis/postgis:18-3.6<br/>(option a, default)")]
        VPH[("named volume photos<br/>→ /data/photos")]
        VPG[("named volume pgdata")]
    end
    S3[("S3-compatible<br/>backup destination")]
    OAI["OpenAI API (planned)"]

    CF -- "HTTPS (origin cert validated)" --> TR
    TR -- "HTTP over dokploy-network" --> APP
    APP --> VPH
    APP -- "DATABASE_URL" --> EXT
    APP -. "or" .-> PDB
    PDB --> VPG
    APP -. "AI_API_KEY" .-> OAI
    EXT -. "scheduled backups" .-> S3
    VPH -. "volume backups" .-> S3
```

### Container image (multi-stage `Dockerfile`)

| Stage | Does |
|---|---|
| `base` | `node:24-bookworm-slim` + `openssl`, `ca-certificates` |
| `web-build` | `npm ci`, then `npm run build -w @pothole/web` **if `web/` exists**. Otherwise creates an empty `web/dist`, so the image builds before Plan 5 merges |
| `prod-deps` | `npm ci --omit=dev -w @pothole/server` and `prisma generate`. Linux-native `sharp` and Prisma engines are resolved here (`prisma` moved to production dependencies) |
| `runtime` | Copies `node_modules`, `shared`, `server`, `web/dist`. `ENV NODE_ENV=production PORT=3000 PHOTO_DIR=/data/photos WEB_DIST_DIR=/app/web/dist`. Runs as `USER node`. `HEALTHCHECK` fetches `/api/health` every 10 s (start period 60 s). `CMD prisma migrate deploy && exec node --import tsx src/index.ts` |

## Environments

| Environment | Database | App | Notes |
|---|---|---|---|
| Local dev | `docker-compose.dev.yml`: `postgis/postgis:18-3.6` on **`localhost:5433`**, DB `pothole`, volume `pgdata18-dev`. Init script creates `pothole_test` | `npm run dev -w @pothole/server` on `:3000` (`tsx watch --env-file=.env`). Web: `npm run dev -w @pothole/web` on `:5173` (mocks on by default) | `npm run db:up` / `db:down`. Copy `server/.env.example` → `server/.env` (git-ignored) |
| Tests | `pothole_test` on the same container. Override with `TEST_DATABASE_URL` so parallel worktrees can each use their own DB | Vitest + Supertest, migrations in `test/global-setup.ts`, truncation per test | `npm test` needs `npm run db:up` |
| Local prod-like | `docker-compose.yml` + `docker-compose.local.yml` (host port 3100, local network), project `-p pothole-local` | Real image | Avoids colliding with the dev DB project |
| Production | Option (a) existing Dokploy Postgres 18 service switched to the PostGIS image (default), or option (b) bundled `pothole-db` (`COMPOSE_PROFILES=bundled`) | Dokploy Compose service, GitHub `razifauzi/pothole-dashboard`, branch `main`, autodeploy | https://agora-hack.razifauzi.com. No host ports; Traefik routes to `app:3000` |

## Environment variables

Names only. **Real values live only in Dokploy → Environment (production) or the git-ignored `server/.env`
(dev). Never commit or print them.** `.env.production.example` contains placeholders only.

| Variable | Used by | Required | Default | Status | Notes |
|---|---|---|---|---|---|
| `DATABASE_URL` | Prisma | yes | — | DONE | Secret (contains credentials). URL-encode special characters |
| `PORT` | server | no | `3000` | DONE | |
| `PHOTO_DIR` | server | no | `./data/photos` | DONE | Forced to `/data/photos` by compose |
| `LOG_LEVEL` | pino | no | `info` | DONE | |
| `DEVICE_RATE_LIMIT_PER_MIN` | device routes | no | `60` | DONE | Per device id |
| `TRUST_PROXY` | Express `trust proxy` | no | `1` | IN PROGRESS (`feat/deploy`) | Hop count. `1` = Traefik. `2` only after Traefik trusts Cloudflare IPs. Never `true`. `main` hard-codes `1` |
| `JWT_SECRET` | sessions | yes once Plan 3 lands | — | IN PROGRESS | Secret, ≥ 32 chars (`openssl rand -hex 32`) |
| `COOKIE_SECURE` | sessions | no | `true` | IN PROGRESS | `false` only for local plain HTTP |
| `LOGIN_RATE_LIMIT_PER_MIN` | login | no | `5` | IN PROGRESS | Per IP |
| `SSE_KEEPALIVE_MS` | SSE | no | `25000` | IN PROGRESS | Must stay under Cloudflare's ~100 s idle timeout |
| `TIMEZONE` | dashboard stats | no | `Asia/Kuala_Lumpur` | IN PROGRESS | "Today" and the daily buckets |
| `WEB_DIST_DIR` | SPA serving | no | unset (API only) | IN PROGRESS | Forced to `/app/web/dist` by compose |
| `NEW_USER_PASSWORD` | `user:create` CLI | no | — | IN PROGRESS | Secret. Optional non-interactive input |
| `AI_PROVIDER` | AI worker | no | `none` | PLANNED | One of openai, anthropic, none. Deployment sets `openai` |
| `AI_MODEL` | AI worker | no | `gpt-5.4-nano` | PLANNED | Anthropic default `claude-haiku-5-5` |
| `AI_API_KEY` | AI worker | if provider ≠ none | — | PLANNED | Secret |
| `AI_TIMEOUT_MS` | AI worker | no | `30000` | PLANNED | |
| `AI_REASONING_EFFORT` | AI worker | no | `none` | PLANNED | |
| `PUBLIC_URL` | (reserved) | no | — | set in template, **not read by any code yet** | |
| `COMPOSE_PROFILES`, `POSTGRES_PASSWORD` | Docker Compose | option (b) only | — | IN PROGRESS | `POSTGRES_PASSWORD` is secret |
| `VITE_USE_MOCKS` | web build | no | dev on / build off | IN REVIEW | Build-time only |
| `TEST_DATABASE_URL`, `SIM_URL`, `SIM_KEYS` | tests, simulator | no | — | DONE | `SIM_KEYS` are device keys and therefore secret |

## Build and release flow

```mermaid
flowchart LR
    PR["feature branch<br/>(worktree)"] -- "review + npm test + typecheck" --> MAIN["push / merge to main"]
    MAIN -- "GitHub webhook" --> DK["Dokploy autodeploy"]
    DK --> BUILD["docker build (multi-stage)"]
    BUILD --> UP["compose up app"]
    UP --> MIG["prisma migrate deploy"]
    MIG --> RUN["node server"]
    RUN --> HC{"/api/health 200?"}
    HC -- yes --> LIVE["healthy, Traefik routes traffic"]
    HC -- no --> FIX["unhealthy, check logs (Zod env errors name the variable)"]
```

| Step | Detail |
|---|---|
| Pre-merge gates | `npm test` (unit + integration on PostGIS), `npm run typecheck`. CI is not configured in the repo, so the gates are run manually |
| Migrations | Forward-only `prisma migrate deploy` on every start. **Take a manual DB backup before deploying a release that contains a migration** |
| First admin | After Plan 3: Dokploy container terminal → `tsx scripts/create-user.ts --email … --name … --role ADMIN` (hidden password prompt) |
| Devices | Container terminal → `npm run device:create -- --name "Car 1"`. The key is printed once |
| Smoke test | `curl /api/health` → `{"status":"ok","db":"ok"}`. A report twice → 201 then 200. A wrong key → 401. Small simulator run with `--seed 42` |
| Rollback | `git revert <sha> && git push origin main`. A bad migration means: stop, restore the pre-deploy backup, revert, redeploy. Configuration fixes go in the Environment tab, then Redeploy |

## Backups

| Data | Mechanism | Schedule (runbook) |
|---|---|---|
| DB, option (a) | Dokploy Postgres service → Backups → S3 destination, database `pothole` | daily `0 3 * * *`, keep ≥ 14 |
| DB, option (b) | Scheduled `pg_dump -Fc` inside `pothole-db` (7 rolling files), then volume backup of `<appName>_pgdata` | daily |
| Photos | Dokploy Volume Backup of `<appName>_photos` → S3 | daily `30 3 * * *` |
| Restore drill | `pg_restore` into `pothole_restore` and count `"Report"` rows | once, then periodically |

DB and photo backups run at different times, so a restore can briefly leave rows without photos or photos without
rows. The photo serving code must tolerate a missing file (recommendation).

## Observability

| Signal | Where |
|---|---|
| Logs | pino JSON to stdout (`LOG_LEVEL`), visible in Dokploy → Logs. Unhandled errors log `err` with the stack, and clients get no stack |
| Health | `GET /api/health` → `200 {status:"ok",db:"ok"}` or `503 {status:"error",db:"down"}`. Used by the Docker `HEALTHCHECK` and by Dokploy |
| Device liveness | `Device.lastSeenAt` (reports + heartbeats every 5 min). Offline after 30 min. Dashboard KPI `devicesOffline` (in progress) |
| AI | `AiAnalysis.status/attempts/lastError` (planned). `scripts/ai-try.ts` for manual checks |
| Missing | No metrics/tracing, no alerting, no request-id correlation. Recommended next: uptime monitor on `/api/health`, log-based alert on 5xx rate |

## Security summary

| Area | Control | Status |
|---|---|---|
| Secrets | Env vars only, from Dokploy Environment. `.env` files git-ignored and excluded by `.dockerignore`. Placeholders in `.env.production.example`. Plans forbid printing `server/.env` | DONE / IN PROGRESS |
| TLS | Cloudflare proxy with **SSL Full (strict)**. Traefik holds a Let's Encrypt cert (first issued with the record DNS-only. Renewals need `/.well-known/acme-challenge/*` to reach port 80, so leave "Always Use HTTPS" off for that path) or a Cloudflare Origin CA cert | IN PROGRESS |
| Proxy trust | `trust proxy` = hop count (`TRUST_PROXY`, default 1). The app otherwise sees Cloudflare edge IPs unless Traefik trusts Cloudflare ranges, which matters for the per-IP login limit. Optional: firewall 80/443 to Cloudflare ranges | IN PROGRESS |
| Device auth | 32-byte random key, SHA-256 hash stored, lookup by unique hash, inactive → 401. Rotation via portal is in progress | DONE |
| Portal auth | bcrypt passwords. HS256 JWT in an httpOnly, SameSite=Lax, Secure cookie, 8 h. User reloaded on each request (deactivation takes effect immediately). Role + ownership in queries. CREW gets 404 on others' potholes | IN PROGRESS |
| Rate limits | 60 req/min per device. 5 logins/min per IP | DONE / IN PROGRESS |
| Input | Zod on every body. multer limits (2 MB photo, 64 KB data, 2 parts). JSON 10 KB (heartbeat), 100 KB (portal). Photo magic bytes + sharp decode | DONE |
| Headers | `helmet` defaults. CSP to be extended for OSM tiles (Plan 3 Task 16) | DONE / PLANNED |
| Photo privacy | Re-encoded with sharp (**EXIF/GPS metadata stripped**), random UUID names, served only through authenticated endpoints (in progress), never from a public static path | DONE / IN PROGRESS |
| Third parties | Sampled photos go to the AI provider (OpenAI, `store: false`). Browsers load OSM tiles | PLANNED |
| Container | Runs as non-root `node`. No DB port exposed. Bundled DB stays on the internal network | IN PROGRESS |

**PDPA note (Malaysia, Personal Data Protection Act 2010):** photos from public roads can capture faces and number
plates, and GPS tracks plus timestamps can reveal vehicle movements. Before going live: decide a retention period for
photos and reports, document the purpose (road maintenance), limit portal access to authorised staff, record that
photos are processed by an overseas AI provider, and consider plate/face blurring (out of scope in the spec). This is
not legal advice. Confirm with the authority's data protection officer.

## Known risks and limitations

| # | Risk / limitation | Impact | Mitigation / next step |
|---|---|---|---|
| R1 | Single container: in-process `EventBus` and AI worker | Running 2+ replicas would split SSE audiences and duplicate worker loops (the worker is safe through `SKIP LOCKED`, SSE is not) | Stay at 1 replica, or move to Postgres `LISTEN/NOTIFY` / Redis pub-sub |
| R2 | No spatial index (lat/lng floats) | Grouping and zone lookups degrade at city scale | Expression GiST index or a `geography` column ([05](05-data-model.md#postgis-usage)) |
| R3 | No nightly priority recompute | The age component goes stale for untouched tickets | Add a scheduled job (spec §4.3) |
| R4 | No orphan-photo cleanup | A crash between photo write and commit leaves files behind | Daily job (spec §9) |
| R5 | Migration timestamp clash (`20261128010000_notes` vs the planned `_ai_analysis`) | Ambiguous ordering | Rename before Plan 2 |
| R6 | Branch merge conflicts: `env.ts` / `app.ts` / `index.ts` (Plan 3 vs Plan 6 `TRUST_PROXY`), duplicate `shared/src/portal-api.ts` (CRLF vs LF), root workspaces list | A lost `TRUST_PROXY` wiring or a broken build | Plan 6 Task 2's tests catch a lost edit. Normalise line endings (`.gitattributes`) |
| R7 | `peakG` definition not in the contract | Severity can be wrong by about 1 g | Agree with the firmware team ([02](02-esp-mosaico-device.md#4-detection-pipeline-design-choice)) |
| R8 | Per-IP login limit behind Cloudflare | Users sharing an edge IP share the limit | Traefik `forwardedHeaders.trustedIPs` + `TRUST_PROXY=2` |
| R9 | Build memory on a small VPS | `npm ci` + Vite can be OOM-killed (exit 137) | Add swap or build elsewhere |
| R10 | No CI, no E2E tests | Regressions found late | GitHub Actions running `npm test` with a PostGIS service. Playwright flow (spec §11) |
| R11 | `user:create` script uses `--env-file=.env` | `npm run user:create` fails in the container | Runbook calls `tsx` directly. Switch to `--env-file-if-exists` |

## Next steps (in dependency order)

1. Finish Plan 3 (notes/photos, stats, devices, zones, users, SSE, SPA serving + CSP) and merge it with `feat/web-portal`.
2. Merge `feat/deploy` and run Plan 6 Task 6 (first production deploy, admin user, devices, smoke test, backups).
3. Implement Plan 2 (AI verification) after renaming its migration.
4. Add CI, the Playwright E2E flow and the `npm run seed` demo script (spec §11).
5. Add the scheduled jobs: priority recompute, orphan-photo cleanup.
6. Settle the device questions with the hardware team (`peakG` definition, GNSS module, queue overflow policy).
