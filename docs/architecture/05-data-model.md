# 05 · Data Model

[← 04 Dashboard](04-dashboard.md) · [Index](README.md) · Next: [06 Deployment →](06-deployment-and-operations.md)

Source of truth: `server/prisma/schema.prisma` and `server/prisma/migrations/`. Database: PostgreSQL 18 + PostGIS 3.6
(extension created by the first migration). IDs are UUID strings (`@default(uuid())`).

| Migration | Branch | Status | Adds |
|---|---|---|---|
| `20261128000000_init` | `main` | **[DONE]** | `postgis` extension, all enums, User, Zone, IgnoreZone, Device, Pothole, Report, AuditEvent |
| `20261128010000_notes` | `feat/portal-api` | **[IN PROGRESS]** | `Note` |
| `20261128010000_ai_analysis` (name from Plan 2) | — | **[PLANNED]** | `AiStatus`, `DamageType`, `PhotoQuality` enums, `AiAnalysis` |

> **Migration name clash:** Plan 2's planned folder has the **same timestamp** (`20261128010000`) as the existing
> `_notes` migration. Rename it (e.g. `20261128020000_ai_analysis`) before implementing, so migration order is
> unambiguous.

## Entity-relationship diagram

```mermaid
erDiagram
    User ||--o{ Pothole : "assignedTo"
    Zone |o--o{ User : "crew zone"
    Zone |o--o{ Pothole : "contains"
    User |o--o{ IgnoreZone : "createdBy"
    Device ||--o{ Report : "submits"
    Pothole |o--o{ Report : "groups"
    Pothole ||--o{ AuditEvent : "history"
    Pothole |o--o{ Pothole : "previousPothole (recurrence)"
    Pothole ||--o{ Note : "notes (in progress)"
    User ||--o{ Note : "author (in progress)"
    Report ||--o| AiAnalysis : "analysis (planned)"

    User {
        uuid id PK
        string name
        string email UK
        string passwordHash
        Role role
        uuid zoneId FK "required for CREW (app rule)"
        bool active
    }
    Zone {
        uuid id PK
        string name
        geometry boundary "Polygon 4326"
    }
    IgnoreZone {
        uuid id PK
        string label
        geometry area "Polygon 4326"
        uuid createdById FK "nullable"
    }
    Device {
        uuid id PK
        string name
        string apiKeyHash UK "sha256 hex"
        string firmwareVersion
        datetime lastSeenAt
        float batteryPct
        bool active
    }
    Pothole {
        uuid id PK
        float lat
        float lng
        uuid zoneId FK
        string address
        PotholeStatus status
        RejectionReason rejectionReason
        SeverityLevel severityLevel
        float headingDeg "from newest report"
        float lengthCm
        float widthCm
        float depthCm
        float areaCm2
        float measurementConfidence
        int reportCount
        float priorityScore
        AiVerdict aiVerdict
        uuid assignedToId FK
        uuid previousPotholeId FK
        bool isRecurring
        datetime firstReportedAt
        datetime lastReportedAt
        datetime verifiedAt
        datetime assignedAt
        datetime fixedAt
    }
    Report {
        uuid id PK
        string clientReportId "UK with deviceId"
        uuid deviceId FK
        uuid potholeId FK "null if suppressed"
        datetime capturedAt
        datetime receivedAt
        float lat
        float lng
        float gpsAccuracyM
        float headingDeg
        float speedKmh
        bool lowConfidenceLocation
        TriggerType trigger
        float peakG
        float severityScore
        SeverityLevel severityLevel
        float lengthCm
        float widthCm
        float depthCm
        float areaCm2
        MeasurementMethod measurementMethod
        float measurementConfidence
        string photoPath
        string thumbPath
        bool suppressed
    }
    AuditEvent {
        uuid id PK
        uuid potholeId FK "cascade delete"
        ActorType actorType
        string actorId
        AuditAction action
        json oldValue
        json newValue
        datetime createdAt
    }
    Note {
        uuid id PK
        uuid potholeId FK "cascade delete"
        uuid authorId FK
        string text
        string photoPath
        string thumbPath
    }
    AiAnalysis {
        uuid id PK
        uuid reportId FK "unique, cascade"
        string provider
        string model
        AiStatus status
        int attempts
        datetime nextAttemptAt
        bool isPothole
        float confidence
        DamageType damageType
        SeverityLevel visualSeverity
        PhotoQuality photoQuality
        string description
        json rawResponse
        string lastError
        datetime analyzedAt
    }
```

Every table has `createdAt`. All except `Report` and `AuditEvent` also have `updatedAt`.

## Enums

| Enum | Values | Status |
|---|---|---|
| `Role` | `ADMIN`, `CREW` | DONE |
| `PotholeStatus` | `NEW`, `VERIFIED`, `ASSIGNED`, `IN_REPAIR`, `FIXED`, `REJECTED` | DONE |
| `RejectionReason` | `SPEED_BUMP`, `MANHOLE`, `DUPLICATE`, `NOT_POTHOLE`, `OTHER` | DONE |
| `SeverityLevel` | `LOW`, `MEDIUM`, `HIGH`, `CRITICAL` | DONE |
| `AiVerdict` | `PENDING`, `CONFIRMED`, `SUSPECTED_FALSE`, `NEEDS_REVIEW`, `UNAVAILABLE` | DONE (column, default `PENDING`. Only Plan 2 changes it) |
| `TriggerType` | `ACCEL_SPIKE`, `MANUAL`, `VISION` | DONE |
| `MeasurementMethod` | `ULTRASONIC`, `TOF`, `VISION`, `ACCEL_ESTIMATE`, `MANUAL` | DONE |
| `ActorType` | `USER`, `DEVICE`, `SYSTEM`, `AI` | DONE |
| `AuditAction` | `CREATED`, `REPORT_ADDED`, `STATUS_CHANGED`, `ASSIGNED`, `UNASSIGNED`, `NOTE_ADDED`, `AI_ANALYZED`, `REOPENED` | DONE |
| `AiStatus` | `PENDING`, `DONE`, `FAILED` | PLANNED (DB). Already in the shared portal contract |
| `DamageType` | `POTHOLE`, `CRACK`, `DEPRESSION`, `PATCH_FAILURE`, `SPEED_BUMP`, `MANHOLE`, `OTHER`, `NONE` | PLANNED (DB) |
| `PhotoQuality` | `GOOD`, `POOR`, `UNUSABLE` | PLANNED (DB) |

## Status state machine

Spec §4.5, implemented in `server/src/domain/transitions.ts` (`feat/portal-api`) and mirrored in
`web/src/lib/transitions.ts`.

```mermaid
stateDiagram-v2
    [*] --> NEW: first report (DEVICE)
    NEW --> VERIFIED: ADMIN verify
    VERIFIED --> ASSIGNED: ADMIN assign (crew in pothole zone)
    ASSIGNED --> VERIFIED: ADMIN unassign
    ASSIGNED --> IN_REPAIR: assigned CREW or ADMIN
    IN_REPAIR --> FIXED: assigned CREW or ADMIN (proof photo note)
    NEW --> REJECTED: ADMIN (rejectionReason)
    VERIFIED --> REJECTED: ADMIN (rejectionReason)
    ASSIGNED --> REJECTED: ADMIN (rejectionReason)
    IN_REPAIR --> REJECTED: ADMIN (rejectionReason)
    FIXED --> NEW: ADMIN reopen
    REJECTED --> NEW: ADMIN reopen
```

| Rule | Error |
|---|---|
| A transition not in the table | `409 INVALID_TRANSITION` |
| The transition exists, but not for this actor (e.g. CREW verifying, or a CREW who is not the assignee) | `403 FORBIDDEN` |
| Assignee's zone ≠ pothole's zone | `409 CREW_NOT_IN_ZONE` |
| FIXED without a photo note since repair started | `409 PROOF_PHOTO_REQUIRED` |
| Side effects | Sets `verifiedAt` / `assignedAt` / `fixedAt`, writes an `AuditEvent`, publishes `pothole.updated` |
| Ingestion interplay | Reports attach only to open potholes (not FIXED/REJECTED). A new report near a ticket that was FIXED within 90 days creates a **recurring** pothole |

## Indexes and constraints

| Table | Index / constraint | Purpose |
|---|---|---|
| `User` | `UNIQUE(email)` | Login. Plan 3 stores emails lower-cased |
| `Device` | `UNIQUE(apiKeyHash)` | O(1) key lookup by SHA-256 hash |
| `Report` | `UNIQUE(deviceId, clientReportId)` | **Idempotency** of device retries |
| `Report` | `INDEX(potholeId)` | Reports per pothole |
| `Pothole` | `INDEX(status)`, `INDEX(priorityScore)` | Open filter, priority sort |
| `AuditEvent` | `INDEX(potholeId, createdAt)`, FK `ON DELETE CASCADE` | History tab |
| `Note` (in progress) | `INDEX(potholeId, createdAt)`, FK cascade on pothole | Notes tab |
| `AiAnalysis` (planned) | `UNIQUE(reportId)`, `INDEX(status, nextAttemptAt)` | One analysis per report, worker claim query |
| `Pothole.previousPotholeId` | Self-FK `Recurrence` | Recurring link |

Rules enforced in the application rather than the database: CREW must have a `zoneId`, FIXED needs a proof photo,
and `IgnoreZone.createdById` is set by the API (nullable in the DB).

## PostGIS usage

| Query | SQL (in `server/src/ingest/grouping.ts`) | Index used |
|---|---|---|
| Ignore-zone check | `ST_Contains(area, ST_SetSRID(ST_MakePoint(lng,lat),4326))` | none (sequential scan) |
| Zone assignment | `ST_Contains(boundary, ST_SetSRID(ST_MakePoint(lng,lat),4326))` | none |
| Nearby open potholes | `ST_DWithin(ST_MakePoint(p.lng,p.lat)::geography, ST_MakePoint($lng,$lat)::geography, 10)` ordered by `ST_Distance` | `status` B-tree only |
| Recently fixed (recurring) | Same `ST_DWithin` + `status='FIXED' AND fixedAt >= now() - 90 days` | `status` |
| Concurrency | `pg_advisory_xact_lock(cellA, cellB)` × 9 | — |
| Portal bbox filter (`feat/portal-api`, committed) | Not PostGIS: a Prisma range filter `lng BETWEEN minLng AND maxLng AND lat BETWEEN minLat AND maxLat` | none on lat/lng |
| Zones API (planned) | GeoJSON ↔ `geometry(Polygon,4326)` via `ST_GeomFromGeoJSON` / `ST_AsGeoJSON` | — |

**Spec deviation and scaling note:** the spec models `Pothole.location` as a PostGIS `Point`. The code stores
`lat`/`lng` as `Float` columns and builds geography values per query, so **there is no GiST index**. That is fine at
hackathon volumes (thousands of open potholes). At city scale, add an expression index
`CREATE INDEX ON "Pothole" USING gist ((ST_MakePoint(lng,lat)::geography)) WHERE status NOT IN ('FIXED','REJECTED')`,
or a generated `geography(Point)` column, plus GiST indexes on `Zone.boundary` and `IgnoreZone.area`.

## Storage outside the database

| Data | Location | Naming |
|---|---|---|
| Report photos | `PHOTO_DIR` (prod `/data/photos`, named volume `photos`) | `<first 2 hex of uuid>/<uuid>.jpg` + `<uuid>_thumb.jpg` (320 px). Random UUID, re-encoded JPEG, no EXIF |
| Note photos (in progress) | Same directory | `Note.photoPath` / `thumbPath` |

DB rows store relative paths only. Photos are served only through authenticated `/api/v1/photos/:id` (in progress).
