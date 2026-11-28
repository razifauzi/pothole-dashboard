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

## Device API (for firmware)
`POST /api/v1/device/reports` — multipart with `photo` (JPEG/PNG ≤ 2 MB) and `data` (JSON), header `X-Device-Key`.
`POST /api/v1/device/heartbeat` — JSON `{ firmwareVersion?, batteryPct?, queuedReports? }`.
Full contract, response codes and retry rules: spec section 5.

Key rules for firmware:
- Generate a UUID `clientReportId` per report and **reuse it on every retry**.
- 201/200 = done. 400/413 = drop. 429 = wait `Retry-After`. 5xx/network = keep queued and retry with backoff.
- Queue reports offline and send them in order once WiFi returns; send `capturedAt` (NTP time) if available.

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
