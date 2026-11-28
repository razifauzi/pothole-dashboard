# Pothole Dashboard

Portal for road authorities to receive pothole reports from ESP Mosaico devices.
Design: `docs/superpowers/specs/2026-11-28-pothole-portal-design.md`

## Requirements
- Node 22+, Docker Desktop, Git Bash (on Windows)

## Local setup
```bash
npm install
npm run db:up                         # PostGIS 18 on localhost:5433 (dev + test databases)
cp server/.env.example server/.env
npm run db:migrate -w @pothole/server
npm run device:create -w @pothole/server -- --name "Car 1"   # prints the device API key once
npm run dev -w @pothole/server        # API on http://localhost:3000
```

## Tests
```bash
npm test                              # unit + integration, all workspaces (needs `npm run db:up`)
npm test -w @pothole/server           # server only
npm run typecheck
```

## AI photo verification
A background worker checks sampled report photos with a vision model and sets each pothole's
`aiVerdict` (`CONFIRMED`, `SUSPECTED_FALSE`, `NEEDS_REVIEW`, `UNAVAILABLE`, `PENDING`), which feeds the
priority score. AI never changes a ticket's status. Ingestion never waits for AI.

Configure in `server/.env`:
| Variable | Default | Notes |
|---|---|---|
| `AI_PROVIDER` | `none` | `openai` (deployment), `anthropic`, or `none` (no calls; verdict becomes `UNAVAILABLE`) |
| `AI_MODEL` | provider default | `gpt-5.4-nano` (openai), `claude-haiku-5-5` (anthropic) |
| `AI_API_KEY` | — | required unless `AI_PROVIDER=none` |
| `AI_TIMEOUT_MS` | `30000` | per request |
| `AI_REASONING_EFFORT` | `none` | OpenAI only; use `minimal` for older gpt-5 models |

Cost controls: photos are downscaled to ≤512 px and sent at low detail, reasoning is off/minimal,
output is a short JSON object, and only the first report of a pothole, every 5th report, and the
next report after a poor photo are analysed. Failed calls retry after 1 and 5 minutes, then give up.

Try the configured model on one photo (prints result + token usage):
```bash
npm run ai:try -w @pothole/server -- /absolute/path/to/photo.jpg
```

**Privacy:** report photos (re-encoded, EXIF/GPS stripped) are sent to the configured AI provider.
With OpenAI, requests use `store: false`.

## Device API (for firmware)
`POST /api/v1/device/reports` — multipart with `photo` (JPEG/PNG ≤ 2 MB) and `data` (JSON), header `X-Device-Key`.
`POST /api/v1/device/heartbeat` — JSON `{ firmwareVersion?, batteryPct?, queuedReports? }`.
Full contract, response codes and retry rules: spec section 5.

Key rules for firmware:
- Generate a UUID `clientReportId` per report and **reuse it on every retry**.
- 201/200 = done. 400/413 = drop. 429 = wait `Retry-After`. 5xx/network = keep queued and retry with backoff.
- Queue reports offline and send them in order once WiFi returns; send `capturedAt` (NTP time) if available.

## Portal API
Contract: `shared/src/portal-api.ts` (Zod schemas shared with the web app). Overview: spec section 6.

Extra settings in `server/.env` (see `server/.env.example`; never commit or print the real file):
- `JWT_SECRET` — required, at least 32 random characters.
- `COOKIE_SECURE` — default `true`; set `false` only for local plain-http development.
- `LOGIN_RATE_LIMIT_PER_MIN` (5), `SSE_KEEPALIVE_MS` (25000; keep well under Cloudflare's ~100 s idle timeout), `TIMEZONE` (`Asia/Kuala_Lumpur`).
- `WEB_DIST_DIR` — directory of the built web app; when it contains `index.html`, the server also serves the SPA (otherwise non-API routes answer 404).

Create the first admin (password is prompted, piped or read from `NEW_USER_PASSWORD`; it is never echoed):
```bash
# PowerShell / Windows Terminal (hidden prompt)
npm run user:create -w @pothole/server -- --email admin@example.my --name "Admin" --role ADMIN
# Git Bash
read -rs PW && printf '%s\n' "$PW" | npm run user:create -w @pothole/server -- --email admin@example.my --name "Admin" --role ADMIN; unset PW
```
In a container, run `npm run user:create -- --email … --name … --role ADMIN` from the server directory (it reads the container environment; `.env` is optional).

## Seed initial data

Idempotent — safe to run repeatedly; existing records are reported as "exists" and left untouched.

```bash
# Minimal: creates 4 KL zones, 1 admin + 4 crew users, 1 device "Car 1".
# Generated passwords and the device API key are printed once — store them immediately.
npm run seed -w @pothole/server

# With explicit credentials (nothing is printed for provided passwords):
SEED_ADMIN_EMAIL=admin@agora.my \
SEED_ADMIN_PASSWORD=<strong-password> \
SEED_CREW_PASSWORD=<strong-password> \
SEED_DEVICES="Car 1,Car 2" \
  npm run seed -w @pothole/server

# With a demo dataset (~30 reports with varied statuses for a live-looking map):
npm run seed -w @pothole/server -- --demo
```

**Environment variables** (all optional):

| Variable | Default | Description |
|---|---|---|
| `SEED_ADMIN_EMAIL` | `admin@agora.my` | Email for the ADMIN user |
| `SEED_ADMIN_PASSWORD` | _(auto-generated)_ | Admin password; printed once if unset |
| `SEED_CREW_PASSWORD` | _(auto-generated per user)_ | Shared crew password; each user's password is printed once if unset |
| `SEED_DEVICES` | `Car 1` | Comma-separated device names to register |

## Deployment
Production runs on Dokploy from `main`: one Docker image (`Dockerfile`) started by `docker-compose.yml`, served at
https://agora-hack.razifauzi.com. Full runbook (database options, environment, domain/Cloudflare, devices,
smoke test, backups, rollback): `docs/deploy/dokploy.md`. Variables: `.env.production.example` (placeholders only).

Local check of the production image (host port 3100):
```bash
docker compose -p pothole-local -f docker-compose.yml -f docker-compose.local.yml up -d --build --wait
curl -s localhost:3100/api/health
```
(Needs a root `.env` with `COMPOSE_PROFILES=bundled`, `POSTGRES_PASSWORD` and a matching `DATABASE_URL` pointing at `pothole-db`; see Plan 6 Task 4.)
