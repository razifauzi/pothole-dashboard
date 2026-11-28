# Pothole Reporting Portal — Design Spec

**Date:** 2026-11-28
**Repo:** https://github.com/razifauzi/pothole-dashboard
**Status:** Draft for review

## 1. Goal

Build a portal for road authorities to receive, triage, assign and track pothole reports sent automatically by ESP Mosaico devices mounted on vehicles. Each device detects a pothole (accelerometer spike), captures a camera photo, GPS position, severity and measurements, and posts it over WiFi. The portal groups duplicate reports into a single pothole ticket, verifies photos with an AI vision model, and drives a repair workflow from detection to fix.

### In scope
- Device ingestion API (contract the firmware team builds against)
- Device simulator for development and demo
- Authority portal: dashboard, map, ticket list/detail, devices, zones, ignore zones, users
- Crew mobile-friendly job view with repair workflow and proof-of-fix photo
- AI photo verification (provider-agnostic)
- Self-hosted deployment on a VPS via Dokploy

### Out of scope (deferred)
- ESP Mosaico firmware
- Public/citizen-facing map and notifications
- Automatic face / licence-plate blurring
- Multiple photos per device report
- Custom-trained detection model

## 2. Architecture

```
ESP Mosaico ──HTTPS(multipart)──▶ ┌──────────────────────────────┐
Simulator   ──────────────────────▶│ app (Node/Express, TS)       │
Browser (React SPA) ──HTTPS/SSE──▶│  /api/v1/*  REST + SSE       │
                                  │  /*         built React SPA  │
                                  │  AI worker (in-process)      │──▶ AI provider (Anthropic/OpenAI/…)
                                  └──────────┬───────────────────┘
                                             │ Prisma
                                  ┌──────────▼───────────┐   volume: photos
                                  │ db (Postgres+PostGIS)│
                                  └──────────────────────┘
        Dokploy (Traefik: domain + Let's Encrypt TLS, GitHub auto-deploy, backups)
```

### Repository layout
```
/server      Express + TypeScript API, Prisma, Zod, AI adapters, worker
/web         React (Vite) + TypeScript + shadcn/ui + Tailwind + Leaflet
/simulator   Node CLI posting realistic fake device reports
/shared      Zod schemas + types shared by server, web, simulator
Dockerfile   multi-stage: build web + server → single runtime image
docker-compose.yml   db + app (used by Dokploy Compose service)
.env.example
```

### Tech choices
- **Backend:** Node 22, Express, TypeScript, Prisma (with raw SQL for PostGIS queries), Zod, `multer` (uploads), `sharp` (re-encode/strip EXIF/thumbnail), `bcrypt`, `jsonwebtoken`, `helmet`, `express-rate-limit`.
- **Database:** PostgreSQL 16 + PostGIS.
- **Frontend:** React + Vite, shadcn/ui, Tailwind, TanStack Query, React Router, Leaflet + `react-leaflet` + marker clustering, `leaflet-geoman` (zone drawing), Recharts via shadcn Chart.
- **Realtime:** Server-Sent Events, fallback to 30 s polling.
- **Testing:** Vitest, Supertest, React Testing Library, Playwright.

## 3. Data Model

All tables have `id` (uuid) and `createdAt`/`updatedAt` unless noted.

**User** — `name`, `email` (unique), `passwordHash`, `role` (`ADMIN` | `CREW`), `zoneId?` (required for CREW), `active`.

**Zone** — `name`, `boundary` (PostGIS Polygon, SRID 4326).

**Device** — `name`, `apiKeyHash`, `firmwareVersion?`, `lastSeenAt?`, `batteryPct?`, `active`.

**IgnoreZone** — `label`, `area` (PostGIS Polygon), `createdById`. Reports whose location falls inside are stored with `suppressed = true` and do not create/update potholes.

**Pothole** (ticket)
- `location` (Point), `zoneId?`, `address?`
- `status`: `NEW` | `VERIFIED` | `ASSIGNED` | `IN_REPAIR` | `FIXED` | `REJECTED`
- `rejectionReason?`: `SPEED_BUMP` | `MANHOLE` | `DUPLICATE` | `NOT_POTHOLE` | `OTHER`
- `severityLevel` (max across reports), `lengthCm?`, `widthCm?`, `depthCm?`, `areaCm2?` (from the report with the highest `measurementConfidence`)
- `reportCount`, `priorityScore`, `aiVerdict`: `PENDING` | `CONFIRMED` | `SUSPECTED_FALSE` | `NEEDS_REVIEW` | `UNAVAILABLE`
- `assignedToId?`, `previousPotholeId?`, `isRecurring`
- `firstReportedAt`, `lastReportedAt`, `verifiedAt?`, `assignedAt?`, `fixedAt?`

**Report** (one device submission)
- `clientReportId` (unique per device: unique index on `(deviceId, clientReportId)`), `deviceId`, `potholeId?`
- `capturedAt` (device time, falls back to `receivedAt`), `receivedAt`
- `lat`, `lng`, `gpsAccuracyM?`, `headingDeg?`, `speedKmh?`, `lowConfidenceLocation`
- `trigger`: `ACCEL_SPIKE` | `MANUAL` | `VISION`
- `peakG?`, `severityScore`, `severityLevel`: `LOW` | `MEDIUM` | `HIGH` | `CRITICAL`
- `lengthCm?`, `widthCm?`, `depthCm?`, `areaCm2?`, `measurementMethod?` (`ULTRASONIC` | `TOF` | `VISION` | `ACCEL_ESTIMATE` | `MANUAL`), `measurementConfidence?` (0–1)
- `photoPath`, `thumbPath`, `suppressed`

**AiAnalysis** (one per Report) — `reportId` (unique), `provider`, `model`, `status` (`PENDING` | `DONE` | `FAILED`), `attempts`, `nextAttemptAt`, `isPothole?`, `confidence?`, `damageType?` (`POTHOLE` | `CRACK` | `DEPRESSION` | `PATCH_FAILURE` | `SPEED_BUMP` | `MANHOLE` | `OTHER` | `NONE`), `visualSeverity?` (same enum as severityLevel), `photoQuality?` (`GOOD` | `POOR` | `UNUSABLE`), `description?`, `rawResponse?` (json), `analyzedAt?`.

**Note** — `potholeId`, `authorId`, `text`, `photoPath?`.

**AuditEvent** — `potholeId`, `actorType` (`USER` | `DEVICE` | `SYSTEM` | `AI`), `actorId?`, `action` (`CREATED` | `REPORT_ADDED` | `STATUS_CHANGED` | `ASSIGNED` | `UNASSIGNED` | `NOTE_ADDED` | `AI_ANALYZED` | `REOPENED`), `oldValue?` (json), `newValue?` (json), `createdAt`.

## 4. Core Rules

### 4.1 Severity (server-side)
`severityScore = peakG × speedFactor(speedKmh)`, where `speedFactor = clamp(30 / max(speedKmh, 1), 0.5, 2.0)` (normalises to a 30 km/h reference). If `speedKmh` is missing, `speedFactor = 1`. If `peakG` is missing, score = 0 and level derives from AI visual severity once available, else `LOW`.
Levels (configurable in `server/src/config/scoring.ts`): `<1.5 LOW`, `<2.5 MEDIUM`, `<3.5 HIGH`, `≥3.5 CRITICAL`.

### 4.2 Grouping
On report ingest (non-suppressed):
1. If `gpsAccuracyM > 25` → `lowConfidenceLocation = true`; always create a new pothole (do not merge).
2. Find open potholes (status not `FIXED`/`REJECTED`) within **10 m** whose most recent report heading differs by **≤45°** (heading check skipped if either heading missing). Pick the nearest.
3. Match → attach report, `reportCount++`, update `lastReportedAt`, `severityLevel = max`, measurements from highest-confidence report, recompute priority.
4. No match → create pothole, assign `zoneId` by `ST_Contains`. If a `FIXED` pothole exists within 10 m with `fixedAt` in the last **90 days**, set `previousPotholeId` and `isRecurring = true`.
5. Steps 2–4 run in one transaction holding `pg_advisory_xact_lock` keyed on a ~20 m grid cell hash of the location, so concurrent reports at the same spot cannot create duplicate potholes.

All thresholds live in config.

### 4.3 Priority score
`priority = 40·sev + 20·min(log2(1+reportCount)/log2(11), 1) + 15·min(areaCm2/2000,1) + 15·min(daysOpen/30,1) + 10·ai`
where `sev` = LOW 0.25 / MEDIUM 0.5 / HIGH 0.75 / CRITICAL 1.0; `ai` = CONFIRMED 1, PENDING/NEEDS_REVIEW/UNAVAILABLE 0.5, SUSPECTED_FALSE 0. Range 0–100. Recomputed on report add, AI result, and nightly (for age). Weights in config.

### 4.4 AI verdict aggregation (per pothole)
From the latest DONE analysis:
- `isPothole && confidence ≥ 0.7` → `CONFIRMED`
- `!isPothole && confidence ≥ 0.7` → `SUSPECTED_FALSE`
- otherwise, or AI says pothole but `severityLevel` from sensor is LOW while visual is HIGH/CRITICAL (or vice-versa by ≥2 levels), or `photoQuality = UNUSABLE` → `NEEDS_REVIEW`
- all analyses FAILED → `UNAVAILABLE`; none yet → `PENDING`

AI never changes ticket status; it only sets `aiVerdict` and affects priority.

**Cost control:** analyse the first report of a pothole, then every 5th report, plus any report whose photo the first analysis rated `POOR`/`UNUSABLE`.

### 4.5 Status transitions (server-enforced)
| From | To | Allowed role |
|---|---|---|
| NEW | VERIFIED, REJECTED | ADMIN |
| VERIFIED | ASSIGNED (requires `assignedToId`, crew in pothole's zone) | ADMIN |
| ASSIGNED | VERIFIED (unassign) | ADMIN |
| ASSIGNED | IN_REPAIR | assigned CREW, ADMIN |
| IN_REPAIR | FIXED (requires proof photo note) | assigned CREW, ADMIN |
| NEW, VERIFIED, ASSIGNED, IN_REPAIR | REJECTED (requires `rejectionReason`) | ADMIN |
| FIXED, REJECTED | NEW (reopen) | ADMIN |

Invalid transitions return `409 INVALID_TRANSITION`. Each transition writes an AuditEvent and sets `verifiedAt`/`assignedAt`/`fixedAt`. A report arriving for a pothole is only attached while it is open (see 4.2).

## 5. Device API

Auth header: `X-Device-Key: <key>` (32 random bytes, base64url; stored as SHA-256 hash; constant-time compare). Inactive devices → 401.

### `POST /api/v1/device/reports` — multipart/form-data
- `photo`: JPEG/PNG, ≤2 MB (magic-byte checked)
- `data`: JSON

```json
{
  "clientReportId": "uuid-v4",
  "capturedAt": "2026-11-28T03:12:45Z",
  "trigger": "ACCEL_SPIKE",
  "gps":   { "lat": 3.1390, "lng": 101.6869, "accuracyM": 4.5, "headingDeg": 92, "speedKmh": 38 },
  "accel": { "peakG": 2.7, "axis": "Z" },
  "measurement": { "lengthCm": 45, "widthCm": 30, "depthCm": 6, "method": "ULTRASONIC", "confidence": 0.8 },
  "firmwareVersion": "1.0.3",
  "batteryPct": 87
}
```
Required: `clientReportId`, `gps.lat`, `gps.lng`, `photo`. All else optional; `capturedAt` may be null. `areaCm2` is computed server-side as `lengthCm × widthCm` when both present.

Responses:
| Code | Meaning | Device action |
|---|---|---|
| 201 | `{ reportId, potholeId, isNewPothole }` | done |
| 200 | duplicate `clientReportId`; same `reportId`/`potholeId`, `isNewPothole: false` | done |
| 400 | `VALIDATION_ERROR` with `fields` | drop |
| 401 | bad/inactive key | stop, alert |
| 413 | photo too large | drop / re-capture smaller |
| 429 | rate limit (60/min/device), `Retry-After` | wait |
| 5xx | server error | keep queued, retry with backoff |

Firmware guidance: queue offline in flash/SD, flush in order, reuse `clientReportId` on retry.

Processing: auth → validate → dedupe → save photo (sharp re-encode, strip EXIF, thumbnail) → severity → ignore-zone check → grouping (transaction) → priority → audit → enqueue AiAnalysis (if sampling rule matches) → update `device.lastSeenAt` → emit SSE `report.created` → 201. If photo save fails, nothing is written.

### `POST /api/v1/device/heartbeat` — JSON
`{ firmwareVersion?, batteryPct?, queuedReports? }` → 204. Updates `lastSeenAt`. Device considered offline after 30 min without report or heartbeat.

## 6. Portal API (summary)

Auth: `POST /api/v1/auth/login` → httpOnly, Secure, SameSite=Lax cookie with 8 h JWT; `POST /auth/logout`; `GET /auth/me`. Login rate-limited 5/min/IP.

- `GET /potholes` (filters: status, severity, zoneId, aiVerdict, recurring, from, to, q, bbox; sort; pagination) — CREW gets only own assignments
- `GET /potholes/:id` (with reports, AI analyses, notes)
- `POST /potholes/:id/transition` `{ to, assignedToId?, rejectionReason? }`
- `POST /potholes/bulk-transition` (ADMIN)
- `POST /potholes/:id/notes` (multipart, optional photo)
- `GET /potholes/:id/audit`
- `GET /photos/:id` and `/photos/:id/thumb` (authenticated stream)
- `GET /stats/dashboard`
- `GET|POST|PATCH /devices`, `POST /devices/:id/rotate-key` (ADMIN; key shown once)
- `GET|POST|PATCH|DELETE /zones`, `/ignore-zones` (ADMIN; GeoJSON geometry)
- `GET|POST|PATCH /users` (ADMIN)
- `GET /events` — SSE stream: `report.created`, `pothole.updated`, `ai.analyzed`

Error format everywhere: `{ "error": { "code": "...", "message": "...", "fields": { } } }`.

## 7. AI Photo Verification (provider-agnostic)

```ts
interface VisionAnalyzer {
  analyze(input: { image: Buffer; mimeType: string; context: SensorContext }): Promise<AiResult>;
}
```
- `AiResult` is validated with a shared Zod schema (`isPothole`, `confidence`, `damageType`, `visualSeverity`, `photoQuality`, `description`). Invalid output = failure (never guessed).
- Adapters: `AnthropicAnalyzer` (`@anthropic-ai/sdk`, image content block + structured output), `OpenAIAnalyzer` (`openai` SDK, image input + JSON schema response format). `NoopAnalyzer` when disabled. Adding a provider = one new file implementing the interface + registry entry.
- Config: `AI_PROVIDER=anthropic|openai|none` (deployment uses **openai**), `AI_MODEL` (cost-first: default `gpt-5.4-nano` for openai, `claude-haiku-5-5` for anthropic), `AI_API_KEY`, `AI_TIMEOUT_MS=30000`.
- Cost controls: cheapest vision-capable model by default; images sent at low detail (downscaled to ≤512 px, `detail: "low"` for OpenAI); minimal reasoning effort; short structured output; sampling rule in 4.4 (first report + every 5th).
- Worker: in-process loop polls `AiAnalysis` where `status=PENDING and nextAttemptAt<=now` (`FOR UPDATE SKIP LOCKED`), concurrency 2. On failure: `attempts++`, backoff 1 min / 5 min / 30 min, then `FAILED`. On success: store result, recompute pothole `aiVerdict` + priority, audit `AI_ANALYZED`, emit SSE.
- Prompt sends the photo plus sensor context (peak g, speed, measurements) and asks for a classification; it instructs the model not to invent precise dimensions.
- Privacy note in README: photos are sent to the configured provider.

## 8. Portal UI

Layout: shadcn Sidebar + top bar (user menu, theme toggle). Toasts via Sonner.

**ADMIN**
1. **Dashboard** — KPI cards (open, new today, critical open, avg days-to-fix, overdue > SLA default 14 days, devices offline), charts (reports/day 30d, open by zone, status breakdown), "Needs attention" (top 10 priority + NEEDS_REVIEW + recurring).
2. **Map** — clustered Leaflet markers coloured by severity, shape by status; filter bar; click → side Sheet with photo + quick actions.
3. **Potholes** — data table sorted by priority; columns thumbnail, ID, zone, severity, status, AI, reports, age, assignee; filters + search; bulk verify/reject/assign.
4. **Pothole detail** — header (status, severity, priority, AI verdict, recurring banner linking previous), photo gallery with AI descriptions, measurements panel (method + confidence, low confidence greyed), mini-map with report points, actions (Verify / Reject / Assign / Reopen), tabs Reports / Notes / History.
5. **Devices** — table (online, last seen, firmware, battery, reports 24 h); register (key shown once), disable, rotate key.
6. **Zones / Ignore Zones** — map with draw tools.
7. **Users** — create, deactivate, role, zone, reset password.

**CREW** (mobile-first)
- **My Jobs** — cards by priority, "Navigate" opens Google Maps/Waze deep link.
- **Job detail** — photos, measurements, notes; **Start Repair**; **Mark Fixed** requires proof photo (camera capture input). Add notes.

Realtime: SSE updates map/list/dashboard and shows a toast on new reports; falls back to 30 s polling.

## 9. Error Handling

- Central Express error middleware maps typed `AppError`s to status + code; unknown errors → 500 `INTERNAL_ERROR` with no stack in production; structured JSON logs (pino).
- Zod validation on every body/query/params.
- Photo write + DB insert are ordered so failures leave no orphan rows; orphaned files from crashes are cleaned by a daily job.
- AI failures degrade to `aiVerdict = UNAVAILABLE`; ingestion never depends on AI.
- `/api/health` checks DB connectivity (used by Docker healthcheck).

## 10. Security

- bcrypt (cost 12) passwords; JWT in httpOnly cookie; login rate limit.
- Role and ownership enforced in server queries (crew can only access assigned potholes).
- Device keys hashed, rotatable, per-device rate limits.
- Photos only via authenticated endpoints; re-encoded with sharp (EXIF/GPS metadata stripped), random filenames, magic-byte validation, size limits.
- `helmet`, same-origin SPA (no CORS needed), request body limit 3 MB.
- Secrets via environment (Dokploy env settings); `.env` git-ignored, `.env.example` committed.

## 11. Testing

- **Unit (Vitest):** severity, priority, AI verdict aggregation, transition matrix (all role × from × to), grouping decisions, AI adapter response parsing with mocked SDK responses, Zod schemas.
- **Integration (Vitest + Supertest, real Postgres+PostGIS via docker compose test profile):** full device report flow, duplicate → 200, concurrent same-spot reports → one pothole, ignore-zone suppression, recurring linkage, crew authorization boundaries, AI worker retry/backoff with a fake analyzer.
- **Frontend (Vitest + RTL):** filter bar, role-based action buttons, status badges.
- **E2E (Playwright):** admin verifies + assigns → crew starts repair → marks fixed with photo; data via simulator.
- **Seed:** `npm run seed` creates zones, 1 admin, 2 crews, 3 devices, then runs simulator for a ready demo.

## 12. Simulator

`npm run sim -- --devices 3 --reports 50 --center 3.139,101.687 --radius 2km --interval 2s [--false-rate 0.15] [--retry-dup] [--offline-burst]`
- Seeds N true pothole locations; simulates vehicle passes producing reports with GPS noise (σ ≈ 3 m per axis), varied speed/heading, consistent g-spike.
- ~15 % false triggers using speed-bump/manhole photos.
- `--retry-dup` resends same `clientReportId`; `--offline-burst` sends backdated queued reports.
- Uses the real device API; sample photos (openly licensed, attribution in `simulator/photos/ATTRIBUTION.md`).

## 13. Deployment (Dokploy)

- Dokploy **Docker Compose** service pointing at the GitHub repo, branch `main`, auto-deploy on push.
- `docker-compose.yml` services:
  - `db`: `postgis/postgis:16-3.4`, named volume `pgdata`, healthcheck.
  - `app`: built from multi-stage `Dockerfile` (build `/web` → static assets; build `/server`; runtime Node 22 slim). On start: `prisma migrate deploy` then server. Named volume `photos` mounted at `/data/photos`. Exposes port 3000, healthcheck `/api/health`.
- Domain + TLS configured in Dokploy UI (Traefik, Let's Encrypt) → `app:3000`.
- Environment variables set in Dokploy: `DATABASE_URL`, `JWT_SECRET`, `AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY`, `PHOTO_DIR`, `PUBLIC_URL`, scoring/grouping overrides.
- Backups: Dokploy volume backups for `pgdata` (or `pg_dump` schedule) and `photos` to configured S3-compatible destination.
- Express sets `trust proxy` so rate limiting sees real client IPs behind Traefik.

## 14. Success Criteria

1. Simulator posting 50 reports across 3 devices produces correctly grouped potholes (duplicates merged, opposite-lane reports separate) visible on map and list within 2 s via SSE.
2. Re-sent `clientReportId` returns 200 with no new rows.
3. False-trigger photos are marked `SUSPECTED_FALSE` by AI with either provider configured; `AI_PROVIDER=none` still works end to end.
4. Admin can verify, assign, reject; crew can start and fix with proof photo; illegal transitions return 409; crew cannot read others' jobs.
5. Dashboard KPIs match database counts.
6. `git push` to `main` deploys to the VPS via Dokploy with HTTPS and data persisting across redeploys.
7. All unit, integration and E2E tests pass via `npm test` and `npm run test:e2e`.
