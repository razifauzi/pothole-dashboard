# Pothole Reporting System: Architecture

**As of:** 2026-11-28 · **Repo:** `razifauzi/pothole-dashboard` · **Production:** https://agora-hack.razifauzi.com

These documents describe the system **as built**. They also mark what is still planned or under way. When the code and a
plan disagree, the code is treated as correct. The target design lives in
[`../superpowers/specs/2026-11-28-pothole-portal-design.md`](../superpowers/specs/2026-11-28-pothole-portal-design.md)
("the spec").

## Status markers

| Marker | Meaning |
|---|---|
| **[DONE]** | Merged on `main` and covered by tests |
| **[IN REVIEW]** | Built on a feature branch and waiting for review or merge |
| **[IN PROGRESS]** | Being built on a feature branch, partly committed |
| **[PLANNED]** | A plan exists but no code yet |
| **[REFERENCE]** | Design based on the real ESP-Mosaico V1.2 board; items marked "design choice / to verify" still need hardware-team sign-off |

## Documents

| # | File | What it covers |
|---|---|---|
| 0 | `README.md` (this file) | Summary, system context, component status, glossary |
| 1 | [01-system-overview.md](01-system-overview.md) | Containers, monorepo layout, key decisions, end-to-end data flow |
| 2 | [02-esp-mosaico-device.md](02-esp-mosaico-device.md) | Device hardware (reference) and firmware architecture, offline queue, security |
| 3 | [03-backend.md](03-backend.md) | Server modules, ingestion lifecycle, grouping, scoring, errors, AI worker, portal API |
| 4 | [04-dashboard.md](04-dashboard.md) | React portal: routing, data layer, mocks, screens, map, realtime |
| 5 | [05-data-model.md](05-data-model.md) | Prisma schema ER diagram, enums, status state machine, indexes, PostGIS |
| 6 | [06-deployment-and-operations.md](06-deployment-and-operations.md) | Topology, environments, env vars, release, backups, security, risks |

Related documents: [firmware integration guide](../firmware-integration-guide.md), and the implementation plans in
[`../superpowers/plans/`](../superpowers/plans/).

## System summary

ESP-Mosaico V1.2 devices (Espressif ESP32-S31 board with a camera module and an external GNSS receiver) ride on vehicles. When the accelerometer registers a pothole impact, the device takes
a photo and records its GPS fix, speed, heading and any measurements. It then sends one multipart HTTPS report to a
Node 22+/Express 5 + Prisma 6 backend that stores data in PostgreSQL 18 + PostGIS 3.6. The backend:

- drops duplicate retries using `clientReportId`;
- strips EXIF data from the photo and re-encodes it;
- scores severity, with g-force normalised by speed;
- groups reports into one **pothole ticket** using a 10 m radius and a heading check, under advisory locks;
- computes a 0–100 **priority**;
- **[PLANNED]** sends sampled photos to a low-cost vision model (OpenAI `gpt-5.4-nano`, provider-agnostic) for checking.

A React + shadcn/ui portal sits on top. **ADMIN** dispatchers use it to triage, verify, assign or reject tickets.
**CREW** teams use it to start repairs and close them with a proof photo. Everything runs as **one container** on
Dokploy, with Traefik providing TLS behind Cloudflare.

## System context (C4 level 1)

```mermaid
flowchart LR
    subgraph Field["Field"]
        DEV["ESP-Mosaico V1.2 device<br/>(ESP32-S31 + camera module<br/>+ BMI270 IMU + external GNSS)<br/>on vehicles"]
        SIM["Device simulator<br/>@pothole/simulator (dev/demo)"]
    end

    subgraph Users["Portal users"]
        ADMIN["ADMIN dispatcher<br/>(desktop browser)"]
        CREW["CREW repair team<br/>(mobile browser)"]
    end

    CF["Cloudflare<br/>proxy, SSL Full (strict)"]

    subgraph VPS["VPS running Dokploy"]
        TR["Traefik<br/>TLS (Let's Encrypt)"]
        APP["app container<br/>Express API + SPA + AI worker"]
        VOL[("photos volume<br/>/data/photos")]
        DB[("PostgreSQL 18<br/>+ PostGIS 3.6")]
    end

    AI["OpenAI API<br/>gpt-5.4-nano (vision)<br/>[PLANNED]"]
    OSM["OpenStreetMap tiles"]

    DEV -- "HTTPS multipart<br/>X-Device-Key" --> CF
    SIM -- "same device API" --> CF
    ADMIN -- "HTTPS + SSE<br/>session cookie" --> CF
    CREW -- "HTTPS + SSE" --> CF
    CF --> TR --> APP
    APP --> VOL
    APP -- "Prisma / raw SQL" --> DB
    APP -. "sampled photos, low detail" .-> AI
    ADMIN -. "map tiles" .-> OSM
    CREW -. "map tiles" .-> OSM
```

## Component status

| Component | Location | Branch | Status | Notes |
|---|---|---|---|---|
| Shared device contract (Zod) | `shared/src/device-report.ts` | `main` | **[DONE]** | `DeviceReportData`, `HeartbeatData` |
| Device ingestion API | `server/src/http/routes/device.ts`, `server/src/ingest/*` | `main` | **[DONE]** | Plan 1. Reports, heartbeat, dedupe, grouping, zones, ignore zones, recurring potholes |
| Device registration CLI | `server/scripts/create-device.ts` | `main` | **[DONE]** | `npm run device:create -w @pothole/server -- --name "Car 1"` |
| Device simulator | `simulator/` | `main` | **[DONE]** | Plan 4 |
| Firmware integration guide | `docs/firmware-integration-guide.md` | `main` | **[DONE]** | Contract for the firmware team |
| ESP Mosaico firmware | not in repo | — | **[REFERENCE]** | Out of scope in the spec. Architecture for the ESP-Mosaico V1.2 board (ESP32-S31) in [02](02-esp-mosaico-device.md) |
| Shared portal contract (Zod) | `shared/src/portal-api.ts` | `feat/web-portal`, `feat/portal-api` | **[IN REVIEW]** | Same content on both branches (line endings differ) |
| Web portal (foundation + screens) | `web/` | `feat/web-portal` (worktree `agora-wt-web`) | **[IN REVIEW]** | Plans 5a/5b. Runs against MSW mocks. Some changes still uncommitted |
| Portal API | `server/src/{auth,portal,events}`, `server/src/http/routes/{auth,potholes}.ts` | `feat/portal-api` (worktree `agora-wt-api`) | **[IN PROGRESS]** | Plan 3. Committed: auth, users service, list, detail, audit, transitions. Notes/photos test exists but is uncommitted. Not started: stats, devices, zones, users admin, SSE route, SPA serving |
| AI photo verification | `server/src/ai/*` (planned) | — | **[PLANNED]** | Plan 2 |
| Production image + Dokploy stack | `Dockerfile`, `docker-compose.yml`, `docs/deploy/dokploy.md` | `feat/deploy` (worktree `agora-wt-deploy`) | **[IN PROGRESS]** | Plan 6. Tasks 1–5 committed. First production deploy (Task 6) not yet done |
| E2E tests (Playwright), seed script | — | — | **[PLANNED]** | Spec §11 lists them. No plan task yet |

## Glossary

| Term | Meaning |
|---|---|
| **Report** | A single device submission: one photo plus sensor JSON. Table `Report`. Its key is `(deviceId, clientReportId)`, so a retry never creates a second row. |
| **Pothole / ticket** | A physical defect that a team acts on. Table `Pothole`. It groups one or more reports, holds the workflow `status`, and carries the aggregated severity, measurements, `reportCount` and `priorityScore`. |
| **Grouping** | Attaching a new report to an open pothole within **10 m** whose heading differs by **≤ 45°**, or creating a new pothole if none matches. |
| **Zone** | An admin-drawn polygon (`Zone.boundary`, SRID 4326). New potholes get `zoneId` via `ST_Contains`. A CREW user belongs to one zone and can be assigned only potholes in it. |
| **Ignore zone** | A polygon covering a known false trigger, such as a speed bump or manhole (`IgnoreZone.area`). Reports inside one are stored with `suppressed = true` and never create or update a pothole. The device still receives `201` with `potholeId: null`. |
| **Low-confidence location** | A report with `gps.accuracyM > 25`. It is flagged `lowConfidenceLocation` and always opens its own pothole. |
| **Recurring** | A new pothole within 10 m of one that was `FIXED` in the last **90 days**. It is marked `isRecurring = true`, and `previousPotholeId` points to the earlier pothole. |
| **Severity** | `peakG × speedFactor`, mapped to `LOW` / `MEDIUM` / `HIGH` / `CRITICAL`. A pothole keeps the highest level across its reports. |
| **Priority** | A 0–100 score built from severity (40), report count (20), area (15), age (15) and AI verdict (10). The portal sorts by it. |
| **AI verdict** | Per-pothole result of photo checking: `PENDING`, `CONFIRMED`, `SUSPECTED_FALSE`, `NEEDS_REVIEW` or `UNAVAILABLE`. It only affects priority and never changes ticket status. |
| **Status** | Ticket workflow: `NEW → VERIFIED → ASSIGNED → IN_REPAIR → FIXED`. A ticket can also move to `REJECTED` (with a reason) or be reopened. See [05](05-data-model.md#status-state-machine). |
| **Device key** | Per-device secret (32 random bytes, base64url, 43 characters), sent as `X-Device-Key`. Only its SHA-256 hash is stored. |
| **Heartbeat** | Device liveness ping, sent every 5 min. A device counts as offline after 30 min with no report or heartbeat. |
