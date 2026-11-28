# 03 · Backend (`@pothole/server`)

[← 02 Device](02-esp-mosaico-device.md) · [Index](README.md) · Next: [04 Dashboard →](04-dashboard.md)

Stack: Node 22+ (Node 24 in the container), Express 5, TypeScript, Prisma 6 (+ raw SQL for PostGIS), Zod 4,
multer 2, sharp, helmet, express-rate-limit 8, pino. Tests use Vitest + Supertest against a real PostGIS database.

## Module map

| Path | Status | Responsibility |
|---|---|---|
| `src/index.ts` | **[DONE]** | Loads env, creates `PrismaClient`, starts HTTP, graceful shutdown on SIGTERM/SIGINT |
| `src/config/env.ts` | **[DONE]** (+ fields on `feat/portal-api`, `feat/deploy`) | Zod-validated env (`loadEnv`) |
| `src/config/scoring.ts` | **[DONE]** | Severity, priority and grouping constants (`scoring`, `grouping`) |
| `src/http/app.ts` | **[DONE]** | `createApp(deps)`: `trust proxy`, helmet, routers, API 404, error handler |
| `src/http/device-auth.ts` | **[DONE]** | `X-Device-Key` → SHA-256 → `Device` lookup, rejects inactive devices |
| `src/http/error-handler.ts` | **[DONE]** | Maps `AppError`, multer and body-parser errors to the error envelope |
| `src/http/routes/device.ts` | **[DONE]** | `POST /reports`, `POST /heartbeat`, per-device rate limit, multer limits |
| `src/http/routes/health.ts` | **[DONE]** | `GET /api/health` (`SELECT 1`) |
| `src/ingest/ingest-report.ts` | **[DONE]** | Dedupe → photo → transaction → compensating delete, `P2002` race handling |
| `src/ingest/grouping.ts` | **[DONE]** | `placeReport`: ignore zone, advisory locks, match/merge/create, zone, recurring, audit |
| `src/domain/severity.ts` · `priority.ts` · `geo.ts` | **[DONE]** | Pure functions, unit tested |
| `src/storage/photos.ts` | **[DONE]** | Magic-byte check, sharp re-encode (EXIF dropped), 320 px thumbnail, delete |
| `src/lib/{errors,device-key,logger}.ts` | **[DONE]** | `AppError`, `validationError`, `zodFields`, key generation/hash, pino |
| `scripts/create-device.ts` | **[DONE]** | `device:create` CLI, prints the key once |
| `src/domain/transitions.ts` | **[IN PROGRESS]** (`feat/portal-api`, committed) | Spec §4.5 rule table (`canTransition`, `transitionExists`) |
| `src/auth/{password,session}.ts` | **[IN PROGRESS]** (committed) | bcrypt hashing. HS256 JWT in the `pothole_session` cookie, 8 h TTL |
| `src/http/{user-auth,validate}.ts` | **[IN PROGRESS]** (committed) | `requireAuth` (reloads the user on every request), `requireRole`, Zod validation helpers |
| `src/portal/*` | **[IN PROGRESS]** | `pothole-queries`, `transition-pothole`, `serializers`, `ai-lookup`, `users`, `actor` |
| `src/events/bus.ts` | **[IN PROGRESS]** (committed) | In-process `EventBus` with per-crew audience |
| `src/http/routes/{auth,potholes}.ts` | **[IN PROGRESS]** (committed) | See [portal API surface](#portal-api-surface) |
| `scripts/create-user.ts` | **[IN PROGRESS]** (committed) | `user:create` CLI for the first ADMIN (password from prompt, stdin or `NEW_USER_PASSWORD`) |
| `src/ai/*`, `src/config/ai.ts`, `src/domain/ai-verdict.ts`, `scripts/ai-try.ts` | **[PLANNED]** (Plan 2) | Analyzer interface + adapters, sampling, worker |

## Device ingestion request lifecycle

```mermaid
flowchart TD
    REQ["POST /api/v1/device/reports<br/>multipart: data + photo"] --> AUTH{"deviceAuth<br/>sha256(X-Device-Key) → Device"}
    AUTH -- "missing / unknown / inactive" --> E401["401 UNAUTHORIZED"]
    AUTH --> RL{"rateLimit<br/>60/min per device id"}
    RL -- exceeded --> E429["429 RATE_LIMITED + Retry-After"]
    RL --> MUL{"multer memoryStorage<br/>photo ≤ 2 MB, 1 file, 1 field,<br/>2 parts, data ≤ 64 KB"}
    MUL -- "file too big" --> E413["413 PAYLOAD_TOO_LARGE"]
    MUL -- "extra/unknown parts" --> E400a["400 VALIDATION_ERROR"]
    MUL --> ZOD{"JSON.parse + DeviceReportData (Zod)"}
    ZOD -- invalid --> E400b["400 VALIDATION_ERROR + fields"]
    ZOD --> DUP{"Report exists for<br/>(deviceId, clientReportId)?"}
    DUP -- yes --> R200["200 same reportId / potholeId"]
    DUP -- no --> PHOTO{"savePhoto: magic bytes,<br/>sharp re-encode q85 + thumb 320px"}
    PHOTO -- "not JPEG/PNG or undecodable" --> E400c["400 VALIDATION_ERROR photo"]
    PHOTO --> TX["prisma.$transaction (maxWait 10 s, timeout 15 s)<br/>placeReport()"]
    TX -- error --> DEL["delete photo files"] --> P2002{"P2002 unique race?"}
    P2002 -- yes --> R200
    P2002 -- no --> E500["500 INTERNAL_ERROR (device retries)"]
    TX --> SEEN["device.lastSeenAt, firmwareVersion, batteryPct"] --> R201["201 {reportId, potholeId, isNewPothole}"]
```

Severity is computed in `toReportInput` before the transaction. `capturedAt` falls back to `now()` when it is null.
`areaCm2 = lengthCm × widthCm` when both are present. `lowConfidenceLocation = accuracyM > 25`.

Not yet in the ingestion path: the AI enqueue (**[PLANNED]**, Plan 2 adds it inside the same transaction) and the
`report.created` SSE event (**[IN PROGRESS]**, Plan 3 Task 15).

`POST /api/v1/device/heartbeat`: same auth and rate limit, JSON ≤ 10 KB, `HeartbeatData`, updates `lastSeenAt` /
`firmwareVersion` / `batteryPct`, responds `204`. `queuedReports` is validated but not stored.

## Grouping algorithm

Implemented in `server/src/ingest/grouping.ts` with constants from `grouping` in `server/src/config/scoring.ts`.

| Constant | Value | Effect |
|---|---|---|
| `radiusM` | 10 | Match radius (geography distance) |
| `maxHeadingDiffDeg` | 45 | Lane separation. Skipped when either heading is missing |
| `maxAccuracyM` | 25 | Worse accuracy means a low-confidence location, which never merges |
| `recurringWindowDays` | 90 | A FIXED pothole within 10 m in this window links as `previousPotholeId` |
| `lockCellM` | 20 | Advisory-lock grid cell size |

```mermaid
flowchart TD
    A["placeReport(tx, r)"] --> IZ{"ST_Contains(IgnoreZone.area, point)?"}
    IZ -- yes --> SUP["insert Report suppressed=true<br/>potholeId=null (no lock, no audit)"]
    IZ -- no --> LOCK["pg_advisory_xact_lock on 9 cells<br/>(3x3 around point, sorted)"]
    LOCK --> LC{"lowConfidenceLocation?"}
    LC -- yes --> NEW
    LC -- no --> FIND["open potholes (not FIXED/REJECTED)<br/>ST_DWithin 10 m, ordered by distance"]
    FIND --> H{"first candidate with heading diff ≤ 45°<br/>(or a heading missing)"}
    H -- none --> NEW["createPothole: zoneId via ST_Contains(Zone.boundary),<br/>recently FIXED within 10 m / 90 d → isRecurring"]
    H -- found --> ROW["SELECT … FOR UPDATE (row lock)"]
    ROW --> CLOSED{"closed meanwhile?"}
    CLOSED -- yes --> NEW
    CLOSED -- no --> MERGE["reportCount+1, severity=max, first/lastReportedAt,<br/>heading from newest report, measurements if higher confidence,<br/>recompute priority"]
    NEW --> INS["insert Report (potholeId)"]
    MERGE --> INS
    INS --> AUD["AuditEvent DEVICE: CREATED or REPORT_ADDED"]
```

**Why the lock scheme is deadlock-free and sufficient** (`neighbourhoodCells` in `src/domain/geo.ts`):
- The point maps to a 20 m grid cell `(floor(lat·111320/20), floor(lng·111320·cos(lat)/20))`. The transaction locks
  all **9 cells** of the surrounding 3×3 block with `pg_advisory_xact_lock(a, b)`, **always in the same sorted order**.
  Every transaction acquires locks in one global order, so no cycle can form and therefore no deadlock.
- Two points whose cell indices differ by ≤ 2 on each axis share at least one locked cell. At 20 m cells that covers
  points up to about 40 m apart, well beyond the 10 m radius. Any two reports that could match the same pothole are
  therefore serialised.
- Locks are transaction-scoped (`xact`) and released on commit or rollback. Under READ COMMITTED, each statement after
  the lock sees potholes committed by the previous holder.
- The extra `FOR UPDATE` on the matched pothole serialises against portal transitions. A report never merges into a
  ticket that was marked FIXED or REJECTED a moment earlier. It opens a new ticket instead (and may link as recurring).

## Severity and priority

`server/src/domain/severity.ts`, `server/src/domain/priority.ts`, constants in `server/src/config/scoring.ts`:

| Formula | Definition |
|---|---|
| Speed factor | `clamp(30 / max(speedKmh, 1), 0.5, 2.0)`. `1` when speed is missing |
| Severity score | `round2(peakG × speedFactor)`. `0` (LOW) when `peakG` is missing |
| Severity level | `< 1.5 LOW`, `< 2.5 MEDIUM`, `< 3.5 HIGH`, `≥ 3.5 CRITICAL`. A pothole keeps the max over its reports |
| Priority | `40·sev + 20·min(log2(1+reportCount)/log2(11), 1) + 15·min(areaCm2/2000, 1) + 15·min(daysOpen/30, 1) + 10·ai`, rounded to 0.1 |
| `sev` | LOW 0.25 · MEDIUM 0.5 · HIGH 0.75 · CRITICAL 1.0 |
| `ai` | CONFIRMED 1 · PENDING / NEEDS_REVIEW / UNAVAILABLE 0.5 · SUSPECTED_FALSE 0 |

Priority is recomputed on pothole create and merge (**[DONE]**) and on AI result (**[PLANNED]**). The spec's **nightly
recompute for age is not implemented or planned**, so `daysOpen` only refreshes when a ticket changes. The spec's rule
"peakG missing → level from AI visual severity" is assigned to Plan 2.

## Errors and status codes

Envelope everywhere: `{ "error": { "code": "...", "message": "...", "fields": { } } }`. `fields` appears only for
validation errors.

| Status | Code | Raised by |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Zod (`zodFields` maps path → message), missing photo, bad magic bytes, multer field errors, malformed JSON, other body-parser 4xx |
| 401 | `UNAUTHORIZED` | Device API: bad or inactive key |
| 401 | `UNAUTHENTICATED` | Portal: no or invalid session **[IN PROGRESS]** |
| 403 | `FORBIDDEN` | Portal: role, or a transition that exists but not for this actor **[IN PROGRESS]** |
| 404 | `NOT_FOUND` | Unknown `/api` route. Portal: a CREW asking for someone else's pothole |
| 409 | `INVALID_TRANSITION`, `CREW_NOT_IN_ZONE`, `PROOF_PHOTO_REQUIRED`, `CONFLICT` | Portal workflow and admin rules **[IN PROGRESS]** |
| 413 | `PAYLOAD_TOO_LARGE` | multer `LIMIT_FILE_SIZE`, body-parser 413 |
| 429 | `RATE_LIMITED` | Device (60/min/device), login (5/min/IP) |
| 500 | `INTERNAL_ERROR` | Anything else, logged with pino, no stack sent to the client |
| 503 | — | `/api/health` with the DB down: `{status:"error", db:"down"}` |

Design rule: **client errors must be 4xx**, because devices retry every 5xx (`fix(server): return 4xx for body-parser client errors`).

## AI verification architecture [PLANNED]

Source: spec §4.4 and §7, [Plan 2](../superpowers/plans/2026-11-28-plan-2-ai-verification.md).

```mermaid
flowchart LR
    ING["placeReport tx"] -- "sampled? insert AiAnalysis PENDING" --> T[("AiAnalysis<br/>status, attempts, nextAttemptAt")]
    subgraph W["In-process worker (startAiWorker)"]
        CL["claim due rows<br/>FOR UPDATE SKIP LOCKED<br/>lease 10 min, concurrency 2"] --> IMG["prepareImage<br/>≤512 px JPEG q80"]
        IMG --> AN["VisionAnalyzer.analyze()<br/>OpenAI / Anthropic / Noop"]
        AN --> PARSE["parseAiResult (shared Zod AiResult)"]
        PARSE --> UPD["under pothole row lock:<br/>store result, aggregateVerdict,<br/>computePriority, audit AI_ANALYZED"]
    end
    T --> CL
    AN -- "OpenAI Responses API" --> OAI["gpt-5.4-nano<br/>detail low, effort none,<br/>store false, 400 tokens"]
    UPD -- onAnalyzed --> BUS["EventBus → SSE ai.analyzed"]
    PARSE -- "invalid / transient error" --> RETRY["attempts++, backoff 1 min → 5 min,<br/>FAILED after 3 attempts"]
    AN -- "permanent (400/401/403/404/422, disabled)" --> FAIL["FAILED immediately"]
```

| Aspect | Design |
|---|---|
| Interface | `VisionAnalyzer.analyze({ image, mimeType, context })`. Adding a provider means one adapter file plus a registry entry (`src/ai/registry.ts`) |
| Config | `AI_PROVIDER` = openai, anthropic or none (code default `none`, deployment `openai`), `AI_MODEL` (default `gpt-5.4-nano`, anthropic `claude-haiku-5-5`), `AI_API_KEY`, `AI_TIMEOUT_MS` (30000), `AI_REASONING_EFFORT` (default `none`) |
| Sampling | First report of a pothole, every 5th report, and the next report after a `POOR`/`UNUSABLE` photo (only if nothing is already pending) |
| Verdict (per pothole, latest DONE) | `isPothole && conf ≥ 0.7` → CONFIRMED. `!isPothole && conf ≥ 0.7` → SUSPECTED_FALSE. Low confidence, sensor/visual severity ≥ 2 levels apart, or `UNUSABLE` → NEEDS_REVIEW. All FAILED → UNAVAILABLE. None yet → PENDING |
| Guarantees | Never blocks ingestion, never changes `status`, invalid model output counts as a failure (never guessed), no test calls a real API |
| Cost controls | Cheapest vision model, low-detail image, no reasoning, strict JSON schema, 400 output tokens, SDK `maxRetries: 1`, sampling |

## Portal API surface

Base `/api/v1`. Same-origin cookie session. The contract is `shared/src/portal-api.ts`. Branch `feat/portal-api`.

| Endpoint | Roles | Status |
|---|---|---|
| `POST /auth/login` → `{user}` + `pothole_session` cookie (httpOnly, SameSite=Lax, Secure unless `COOKIE_SECURE=false`, 8 h). Rate limit `LOGIN_RATE_LIMIT_PER_MIN` (5) per IP | public | committed |
| `POST /auth/logout` → 204 · `GET /auth/me` → `{user}` | any | committed |
| `GET /potholes` (status, severity, zoneId, aiVerdict, recurring, from, to, q, bbox, sort `priority\|newest\|oldest`, page, pageSize ≤ 500) | ADMIN, CREW (own assignments only) | committed |
| `GET /potholes/:id` (reports with an embedded `ai` object, notes) · `GET /potholes/:id/audit` | ADMIN, CREW (own, otherwise 404) | committed |
| `POST /potholes/:id/transition` `{to, assignedToId?, rejectionReason?}` | per §4.5 | committed |
| `POST /potholes/bulk-transition` `{ids (1–100), to, …}` → `{updated[], failed[]}` | ADMIN | committed |
| `POST /potholes/:id/notes` (multipart, optional photo) · `GET /photos/:id`, `/photos/:id/thumb` (`:id` = report or note id) | ADMIN, CREW (own) | **in progress** (test file uncommitted) |
| `GET /stats/dashboard` (KPIs, 30-day reports, open by zone, status breakdown, top priority, needs review, recurring; `TIMEZONE`) | ADMIN | planned (Task 11) |
| `GET/POST/PATCH /devices`, `POST /devices/:id/rotate-key` (key shown once) | ADMIN | planned (Task 12) |
| `GET /zones` (any user), `POST/PATCH/DELETE /zones`, `/ignore-zones` (GeoJSON Polygon) | ADMIN for writes | planned (Task 13) |
| `GET/POST/PATCH /users` | ADMIN | planned (Task 14) |
| `GET /events` SSE: `report.created`, `pothole.updated`, `ai.analyzed`. Keepalive `SSE_KEEPALIVE_MS` (25 s, under Cloudflare's ~100 s idle limit). CREW gets only events for their potholes | any | `EventBus` committed, route planned (Task 15) |
| SPA static serving from `WEB_DIST_DIR` + CSP for OSM tiles | — | planned (Task 16) |

Transition side effects (spec §4.5): `verifiedAt` / `assignedAt` / `fixedAt` are set, an `AuditEvent` is written
(`STATUS_CHANGED`, `ASSIGNED`, `UNASSIGNED`, `REOPENED`), and `pothole.updated` is published. FIXED requires a photo
note added since repair started (`409 PROOF_PHOTO_REQUIRED`). ASSIGNED requires a CREW in the pothole's zone
(`409 CREW_NOT_IN_ZONE`).

## Testing strategy

| Layer | Where | What |
|---|---|---|
| Unit | `src/**/*.test.ts` | severity, priority, geo/lock cells, device key, photo storage. On `feat/portal-api`: transitions matrix, password, session, env, event bus |
| Integration | `test/integration/*.test.ts` against `pothole_test` (PostGIS on :5433, migrated in `test/global-setup.ts`, truncated per test) | device auth, health, report ingest, validation, grouping (incl. concurrency), zones/ignore zones/recurring, schema constraints. On `feat/portal-api`: auth, create-user CLI, list, detail, transitions |
| Contract | `shared/src/*.test.ts` | Zod schemas. Portal integration tests `parse()` responses with the shared schemas |
| Parallel worktrees | `TEST_DATABASE_URL` override | Each worktree can use its own test DB |
| AI | **[PLANNED]** | Mocked SDK clients, fake analyzer for worker retry/backoff |
| E2E | **[PLANNED]** | Playwright flow (spec §11). No plan task yet |

Commands: `npm run db:up`, `npm test`, `npm test -w @pothole/server`, `npm run typecheck`.
