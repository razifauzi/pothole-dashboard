# 01 · System Overview

[← Index](README.md) · Next: [02 ESP Mosaico device →](02-esp-mosaico-device.md)

## Containers and components (C4 level 2)

```mermaid
flowchart TB
    DEV["ESP Mosaico / simulator"]
    BROWSER["Browser<br/>React SPA (web/)"]

    subgraph APP["app container (Node, Express 5, one process)"]
        direction TB
        HELMET["helmet + trust proxy"]
        subgraph API["/api"]
            HEALTH["GET /api/health<br/>[DONE]"]
            DEVAPI["/api/v1/device/*<br/>reports, heartbeat<br/>[DONE]"]
            PORTAL["/api/v1/{auth,potholes,...}<br/>portal REST<br/>[IN PROGRESS]"]
            SSE["GET /api/v1/events<br/>SSE<br/>[IN PROGRESS]"]
        end
        INGEST["ingest/<br/>dedupe → photo → grouping tx<br/>[DONE]"]
        DOMAIN["domain/<br/>severity, priority, geo, transitions"]
        BUS["events/EventBus<br/>in-process fan-out<br/>[IN PROGRESS]"]
        WORKER["ai/worker<br/>in-process poll loop<br/>[PLANNED]"]
        STATIC["static SPA from WEB_DIST_DIR<br/>[IN PROGRESS]"]
    end

    PHOTOS[("photos volume<br/>PHOTO_DIR=/data/photos")]
    DB[("PostgreSQL 18 + PostGIS 3.6")]
    AI["Vision model provider<br/>OpenAI / Anthropic / none"]

    DEV --> DEVAPI --> INGEST
    BROWSER --> PORTAL
    BROWSER --> SSE
    BROWSER --> STATIC
    INGEST --> DOMAIN
    INGEST --> PHOTOS
    INGEST --> DB
    PORTAL --> DB
    PORTAL --> PHOTOS
    PORTAL --> BUS
    INGEST -. "report.created" .-> BUS
    BUS --> SSE
    WORKER --> DB
    WORKER --> PHOTOS
    WORKER -.-> AI
    WORKER -. "ai.analyzed" .-> BUS
```

## Monorepo layout

npm workspaces. Root `package.json` requires `engines.node >= 22`. TypeScript uses `moduleResolution: "Bundler"` with
extension-less imports. The server runs through `tsx`, and `tsc` is used only for type checking.

| Workspace | Package | Branch | Purpose | Key deps |
|---|---|---|---|---|
| `shared/` | `@pothole/shared` | `main` (+ `portal-api.ts` on feature branches) | Zod contracts shared by every other workspace: `device-report.ts` **[DONE]**, `portal-api.ts` **[IN REVIEW]**, `ai-result.ts` **[PLANNED]** | zod 4 |
| `server/` | `@pothole/server` | `main` | Express API, ingestion, grouping, Prisma schema and migrations, CLIs | express 5, @prisma/client 6, multer 2, sharp, helmet, express-rate-limit, pino |
| `simulator/` | `@pothole/simulator` | `main` | CLI fake fleet that posts to the real device API | sharp (synthetic JPEGs), Node `fetch` |
| `web/` | `@pothole/web` | `feat/web-portal` | React portal (ADMIN + CREW) | React 19, Vite 8, Tailwind 4, shadcn/ui, TanStack Query 5, React Router 8, react-leaflet 5, MSW 2 |

Files at the repo root:

| File | Status | Purpose |
|---|---|---|
| `docker-compose.dev.yml` | **[DONE]** | Local PostGIS 18 on `localhost:5433`. The init script creates `pothole_test` |
| `docker/initdb/01-create-test-db.sql` | **[DONE]** | `CREATE DATABASE pothole_test;` |
| `Dockerfile`, `docker-compose.yml`, `.env.production.example`, `.dockerignore` | **[IN PROGRESS]** (`feat/deploy`) | Production image and Dokploy stack |
| `docs/deploy/dokploy.md` | **[IN PROGRESS]** (`feat/deploy`) | Operator runbook |

## Key design decisions

| # | Decision | Rationale | Trade-off |
|---|---|---|---|
| D1 | **Monorepo with a shared Zod contract** (`@pothole/shared`) | The server validates with the same schemas the simulator builds payloads from and the web client parses responses with. Contract drift fails the type check or a test instead of turning up at runtime. The portal contract (`portal-api.ts`) was written first (Plan 5a) so web and API could be built in parallel. | Two branches currently carry their own copy of `portal-api.ts` and must be reconciled on merge. |
| D2 | **Single container**: API, SPA static files and AI worker in one Node process | Hackathon scale. One image, one deploy, same origin (no CORS), and the in-process `EventBus` feeds SSE without a broker. | No horizontal scaling. SSE fan-out and the AI worker assume a single instance (see [06 risks](06-deployment-and-operations.md#known-risks-and-limitations)). |
| D3 | **PostGIS grouping inside one transaction, guarded by advisory locks** | Concurrent reports for the same spot (several vehicles, or a device flushing its queue) must not create twin potholes. Locking a sorted 3×3 block of 20 m cells serialises nearby writers without deadlock. A `FOR UPDATE` row lock stops a merge into a ticket that was just closed. | Writers in the same neighbourhood are serialised. That is acceptable at the expected rate. |
| D4 | **Provider-agnostic AI, cost-first defaults** **[PLANNED]** | Spec §7 defines a `VisionAnalyzer` interface with OpenAI, Anthropic and Noop adapters. Deployment uses `gpt-5.4-nano`, low image detail (≤ 512 px), no reasoning, a strict JSON schema, and sampling (first report, every 5th, plus re-checks of poor photos). AI runs asynchronously and never blocks ingestion or changes ticket status. | The verdict lags ingestion by seconds. Each sampled photo leaves the system for the provider (privacy note). |
| D5 | **Idempotent device API** | Vehicle WiFi is unreliable, so devices queue and retry. The unique key `(deviceId, clientReportId)` means a retry returns `200` with the original ids. A race between two identical retries is resolved through the `P2002` unique-violation path. 4xx means drop, 5xx means retry. | The firmware has to keep the UUID with each queued report. |
| D6 | **Photo first, then DB transaction, then compensating delete** | No DB row ever points to a missing photo. If the transaction fails, the photo files are deleted. | A crash between the two steps can leave orphan files. The cleanup job is **[PLANNED]** (spec §9). |
| D7 | **Location stored as `lat`/`lng` floats, geography built per query** | Keeps the Prisma models simple. Spatial predicates use `ST_MakePoint(lng,lat)::geography` with `ST_DWithin`. | No spatial index on `Pothole` (see [05](05-data-model.md#postgis-usage)). This differs from the spec, which calls for a `Point` column. |
| D8 | **Cookie session (httpOnly JWT, 8 h) for the portal, per-device key for devices** **[IN PROGRESS]** | A same-origin SPA needs no token handling in JS. Devices cannot run interactive logins. | Revoking a session before expiry needs a user deactivation, which `requireAuth` checks against the database. |

## End-to-end data flow

```mermaid
sequenceDiagram
    autonumber
    participant D as ESP Mosaico
    participant Q as Device queue (SD/flash)
    participant CF as Cloudflare + Traefik
    participant API as Express /api/v1/device
    participant FS as Photo volume
    participant DB as PostGIS
    participant W as AI worker (planned)
    participant AI as Vision model (planned)
    participant BUS as EventBus + SSE (in progress)
    participant A as ADMIN portal
    participant C as CREW portal

    D->>D: accel spike over threshold, attach GPS/speed/heading
    D->>Q: persist report (new clientReportId, JSON + JPEG)
    D->>CF: POST /reports (multipart, X-Device-Key)
    CF->>API: forward
    API->>API: deviceAuth (SHA-256 lookup), rate limit 60/min, multer, Zod
    API->>DB: find (deviceId, clientReportId)
    alt duplicate
        API-->>D: 200 same reportId/potholeId
    else new
        API->>FS: sharp re-encode (strip EXIF) + 320px thumbnail
        API->>DB: BEGIN, ignore-zone check, advisory locks, match or create pothole, insert report, audit
        Note over API,DB: planned - enqueue AiAnalysis in same tx (sampling rule)
        API->>DB: COMMIT, then update device.lastSeenAt
        API-->>D: 201 {reportId, potholeId, isNewPothole}
        API-->>BUS: report.created (in progress)
    end
    D->>Q: delete from queue
    BUS-->>A: SSE event → refetch lists/stats, toast
    W->>DB: claim PENDING (FOR UPDATE SKIP LOCKED)
    W->>AI: ≤512px photo + sensor context
    AI-->>W: AiResult JSON (validated)
    W->>DB: store result, aiVerdict, priority, audit AI_ANALYZED
    W-->>BUS: ai.analyzed
    A->>API: POST /potholes/:id/transition NEW→VERIFIED→ASSIGNED (crew in zone)
    API-->>BUS: pothole.updated (to admins + assigned crew)
    C->>API: ASSIGNED→IN_REPAIR
    C->>API: POST /potholes/:id/notes (proof photo)
    C->>API: IN_REPAIR→FIXED (needs photo note)
    Note over DB: A new report within 10 m in the next 90 days opens a recurring pothole
```

## Where to go next

| Question | Document |
|---|---|
| How does the device detect, queue and retry? | [02-esp-mosaico-device.md](02-esp-mosaico-device.md) |
| How exactly are reports grouped and scored? | [03-backend.md](03-backend.md#grouping-algorithm) |
| Which screens exist and how do they get data? | [04-dashboard.md](04-dashboard.md) |
| What tables and constraints exist? | [05-data-model.md](05-data-model.md) |
| How is it deployed, backed up and secured? | [06-deployment-and-operations.md](06-deployment-and-operations.md) |
