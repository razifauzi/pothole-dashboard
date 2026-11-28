# Plan 3 — Portal API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The authenticated portal API behind the React portal: cookie sessions with roles, pothole list/detail/transitions/notes/audit, authenticated photo streaming, dashboard stats, admin CRUD for devices, zones, ignore zones and users, a live SSE event stream, and serving the built SPA from the same Express process.

**Architecture:** Builds on Plan 1 (`createApp(deps)` in `server/src/http/app.ts`). The request/response contract is the shared Zod module `shared/src/portal-api.ts` from Plan 5a; the server validates every body/query with those schemas and types every response with their inferred types, and integration tests `parse()` responses with them. Routes stay thin (`server/src/http/routes/*`) and call portal services (`server/src/portal/*`) that run Prisma queries with role/ownership filters in the `where` clause. Spec §4.5 lives in one pure module (`server/src/domain/transitions.ts`). An in-process `EventBus` fans `report.created` / `pothole.updated` / `ai.analyzed` out to SSE clients.

**Tech Stack:** Node 22, TypeScript 5.9, Express 5, Prisma 6 (+ raw SQL for PostGIS), Zod 4, bcrypt 6, jsonwebtoken 9, cookie-parser 1, express-rate-limit 8, multer 2, sharp, helmet 8, Vitest 5, Supertest 7, PostGIS 18.

**Spec:** `docs/superpowers/specs/2026-11-28-pothole-portal-design.md` (sections 3 Note, 4.5, 6, 8, 10). **Contract:** Plan 5a Tasks 3–4 (`shared/src/portal-api.ts`), worktree `agora-wt-web`, branch `feat/web-portal`.

**Conventions**
- Work on branch `feat/backend-ingestion` (or a branch cut from it) in `C:/Users/FAKHRURRAZI.FAUZ/desktop/razi-project/agora-hackathon`. Run commands from the repo root in **Git Bash** unless a step says `cd server`.
- npm workspace flags use the package **name**: `-w @pothole/server`, `-w @pothole/shared`.
- TypeScript uses `moduleResolution: "Bundler"`; imports have **no** file extensions. Runtime is `tsx`; `tsc` only type-checks.
- Integration tests run against PostGIS on `localhost:5433`, database `pothole_test` (`npm run db:up` first). Every test starts from an empty database (`server/test/setup.ts`).
- `server/.env` is git-ignored and holds secrets. **Never print it** (`cat`, `type`, editor screenshots) and never copy its values into code, commits or logs. Steps that add a value append it with `>>` without echoing it.
- Do not push. Commit after every task.

## Contract vs spec — differences (contract wins)

1. **Errors:** besides spec's `409 INVALID_TRANSITION`, the contract uses `401 UNAUTHENTICATED`, `403 FORBIDDEN` (the transition exists in §4.5 but not for this actor — e.g. crew verifying), `409 CREW_NOT_IN_ZONE`, `409 PROOF_PHOTO_REQUIRED`, `409 CONFLICT` (duplicate email, deleting a zone that still has crew, deactivating/demoting yourself), `429 RATE_LIMITED`.
2. **Crew ownership:** a CREW asking for a pothole that is not assigned to them gets `404 NOT_FOUND` (not 403) on every pothole endpoint, photos included.
3. **AI analyses:** spec says detail includes "AI analyses"; the contract embeds one `ai` object (or `null`) per report. The server reads Plan 2's `AiAnalysis` table only if it exists (`to_regclass`), so this plan works whether Plan 2 lands first or later.
4. **Zones read access:** spec marks zones ADMIN-only; the contract lets any signed-in user `GET /zones` (filters need zone names). All zone writes and every `/ignore-zones` call stay ADMIN-only.
5. **Dashboard:** `GET /stats/dashboard` is ADMIN-only. "Today" and the 30 reports-per-day buckets use the `TIMEZONE` env (default `Asia/Kuala_Lumpur`); suppressed (ignore-zone) reports are not counted.
6. **Logout** answers `204`. **Login/me** answer `{ user }`. Lists answer `{ items }`; timestamps are ISO-8601 UTC strings.
7. **Photo URLs:** `/api/v1/photos/:id` and `/api/v1/photos/:id/thumb`, where `:id` is a **report id or a note id**. The spec's Note has only `photoPath`; this plan also stores `thumbPath` on Note so note photos get thumbnails like reports.
8. **IgnoreZone.createdById** is non-null in the contract but nullable in the database (Plan 1). Every ignore zone created through the API sets it.
9. **Users:** emails are stored lower-cased (login is case-insensitive). A CREW must keep a zone (`400 VALIDATION_ERROR` on `zoneId`).
10. **SSE audience:** spec is silent; ADMIN connections receive every event, CREW connections only events about potholes assigned to them (before or after the change).
11. **PATCH /zones/:id and /ignore-zones/:id** exist in the contract but not in the Plan 5a mock; they are implemented here.

---

## File Structure

```
shared/src/device-report.ts            + TriggerType / MeasurementMethod type aliases (from Plan 5a)
shared/src/portal-api.ts               portal contract (byte-identical to Plan 5a)
shared/src/portal-api.test.ts
shared/src/index.ts                    re-export portal-api
server/package.json                    + bcrypt, jsonwebtoken, cookie-parser; user:create script
server/.env.example                    + JWT_SECRET, COOKIE_SECURE, LOGIN_RATE_LIMIT_PER_MIN, SSE_KEEPALIVE_MS, TIMEZONE, WEB_DIST_DIR
server/prisma/schema.prisma            + Note model (+ relations on Pothole, User)
server/prisma/migrations/20261128010000_notes/migration.sql
server/scripts/create-user.ts          CLI: first ADMIN (password from env, stdin or hidden prompt)
server/src/index.ts                    wire new deps, close SSE sockets on shutdown
server/src/config/env.ts               + new env vars
server/src/config/env.test.ts
server/src/config/scoring.ts           + dashboard constants (SLA days, offline threshold)
server/src/domain/transitions.ts       spec §4.5 rules: canTransition, transitionExists
server/src/domain/transitions.test.ts  full role × from × to matrix
server/src/auth/password.ts            bcrypt cost 12
server/src/auth/password.test.ts
server/src/auth/session.ts             JWT (8 h) + cookie options
server/src/auth/session.test.ts
server/src/events/bus.ts               EventBus (publish/subscribe, crew audience)
server/src/events/bus.test.ts
server/src/lib/errors.ts               + notFound
server/src/portal/actor.ts             Actor type
server/src/portal/serializers.ts       DB rows → contract shapes, photo URLs
server/src/portal/pothole-queries.ts   list, detail, visibility, audit
server/src/portal/ai-lookup.ts         optional AiAnalysis read (Plan 2 table)
server/src/portal/transition-pothole.ts transition + bulk (row-locked transaction)
server/src/portal/notes.ts             addNote (+ photo)
server/src/portal/stats.ts             dashboardStats
server/src/portal/geo-zones.ts         zones + ignore zones via ST_GeomFromGeoJSON / ST_AsGeoJSON
server/src/portal/users.ts             createUser, updateUser
server/src/http/app.ts                 AppDeps + portal routers, cookie parser, CSP, SPA
server/src/http/validate.ts            parseOr400, parseId
server/src/http/user-auth.ts           requireAuth, requireRole, currentUser
server/src/http/spa.ts                 static web build + SPA fallback
server/src/http/routes/auth.ts
server/src/http/routes/potholes.ts
server/src/http/routes/photos.ts
server/src/http/routes/stats.ts
server/src/http/routes/devices.ts      (admin; Plan 1's device.ts stays the device-facing API)
server/src/http/routes/zones.ts        zones + ignore zones
server/src/http/routes/users.ts
server/src/http/routes/events.ts       SSE
server/src/http/routes/device.ts       + emit report.created
server/test/helpers/app.ts             makeApp gains new deps, returns events
server/test/helpers/db.ts              resetDb truncates Note
server/test/helpers/auth.ts            createUser, loginCookie, signedIn
server/test/helpers/portal.ts          square, createZone, createPothole, createReportFor, createNote
server/test/helpers/sse.ts             openSse (real socket reader)
server/test/integration/auth.test.ts
server/test/integration/create-user-cli.test.ts
server/test/integration/potholes-list.test.ts
server/test/integration/pothole-detail.test.ts
server/test/integration/transitions.test.ts
server/test/integration/notes-photos.test.ts
server/test/integration/stats.test.ts
server/test/integration/devices-admin.test.ts
server/test/integration/zones-admin.test.ts
server/test/integration/users-admin.test.ts
server/test/integration/events.test.ts
server/test/integration/spa.test.ts
README.md                              portal setup, first admin, env
```

---
### Task 1: Shared portal API contract on this branch

**Files:**
- Modify: `shared/src/device-report.ts`, `shared/src/index.ts`
- Create: `shared/src/portal-api.ts`, `shared/src/portal-api.test.ts`

The contract is owned by Plan 5a (web). This task brings the **identical** files onto the server branch so both branches merge without conflicts. The code below is copied verbatim from Plan 5a Tasks 3–4.

- [ ] **Step 1: Check whether the web branch already committed the contract**

Run: `git show feat/web-portal:shared/src/portal-api.ts > /dev/null 2>&1 && echo COMMITTED || echo MISSING`
Expected: `COMMITTED` or `MISSING`. If `COMMITTED`, run `git checkout feat/web-portal -- shared/src/portal-api.ts shared/src/portal-api.test.ts`, then do Steps 2, 5 and 6 only (skip Steps 3–4). If `MISSING`, follow every step.

- [ ] **Step 2: Export enum types from `shared/src/device-report.ts`**

Add these two lines directly under the existing `export const MeasurementMethod = …;` line:

```ts
export type TriggerType = z.infer<typeof TriggerType>;
export type MeasurementMethod = z.infer<typeof MeasurementMethod>;
```

- [ ] **Step 3: Write the test `shared/src/portal-api.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import {
  ApiErrorBody,
  BulkTransitionRequest,
  CreateUserRequest,
  GeoPolygon,
  LiveEvent,
  PotholeListQuery,
  TransitionRequest,
  UpdateUserRequest,
} from "./portal-api";

const ID = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";

describe("TransitionRequest", () => {
  it("accepts a plain verify", () => {
    expect(TransitionRequest.parse({ to: "VERIFIED" })).toEqual({ to: "VERIFIED" });
  });

  it("requires assignedToId when assigning", () => {
    const r = TransitionRequest.safeParse({ to: "ASSIGNED" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(["assignedToId"]);
    expect(TransitionRequest.safeParse({ to: "ASSIGNED", assignedToId: ID }).success).toBe(true);
  });

  it("requires rejectionReason when rejecting", () => {
    const r = TransitionRequest.safeParse({ to: "REJECTED" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(["rejectionReason"]);
    expect(TransitionRequest.safeParse({ to: "REJECTED", rejectionReason: "SPEED_BUMP" }).success).toBe(true);
  });
});

describe("BulkTransitionRequest", () => {
  it("needs at least one id and applies the same rules", () => {
    expect(BulkTransitionRequest.safeParse({ ids: [], to: "VERIFIED" }).success).toBe(false);
    expect(BulkTransitionRequest.safeParse({ ids: [ID], to: "REJECTED" }).success).toBe(false);
    expect(BulkTransitionRequest.safeParse({ ids: [ID], to: "VERIFIED" }).success).toBe(true);
  });
});

describe("PotholeListQuery", () => {
  it("applies defaults", () => {
    expect(PotholeListQuery.parse({})).toEqual({ sort: "priority", page: 1, pageSize: 25 });
  });

  it("coerces query-string values", () => {
    const q = PotholeListQuery.parse({ page: "2", pageSize: "50", recurring: "true", status: "NEW", from: "2026-11-01" });
    expect(q).toMatchObject({ page: 2, pageSize: 50, recurring: true, status: "NEW", from: "2026-11-01" });
  });

  it("rejects oversized pages and malformed bbox", () => {
    expect(PotholeListQuery.safeParse({ pageSize: "1000" }).success).toBe(false);
    expect(PotholeListQuery.safeParse({ bbox: "1,2,3" }).success).toBe(false);
    expect(PotholeListQuery.safeParse({ bbox: "101.6,3.1,101.7,3.2" }).success).toBe(true);
  });
});

describe("ApiErrorBody", () => {
  it("parses the error envelope", () => {
    const body = { error: { code: "VALIDATION_ERROR", message: "Invalid", fields: { email: "Required" } } };
    expect(ApiErrorBody.parse(body)).toEqual(body);
  });
});

describe("GeoPolygon", () => {
  it("accepts a closed ring in [lng, lat] order", () => {
    const ring = [[101.68, 3.13], [101.72, 3.13], [101.72, 3.17], [101.68, 3.13]];
    expect(GeoPolygon.safeParse({ type: "Polygon", coordinates: [ring] }).success).toBe(true);
  });
  it("rejects an open ring", () => {
    const open = [[101.68, 3.13], [101.72, 3.13], [101.72, 3.17], [101.68, 3.17]];
    expect(GeoPolygon.safeParse({ type: "Polygon", coordinates: [open] }).success).toBe(false);
  });
});

describe("CreateUserRequest", () => {
  const base = { name: "Ahmad", email: "ahmad@demo.my", password: "secret123" };
  it("requires a zone for CREW", () => {
    const r = CreateUserRequest.safeParse({ ...base, role: "CREW" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(["zoneId"]);
  });
  it("allows ADMIN without a zone", () => {
    expect(CreateUserRequest.safeParse({ ...base, role: "ADMIN" }).success).toBe(true);
  });
  it("rejects short passwords on update", () => {
    expect(UpdateUserRequest.safeParse({ password: "short" }).success).toBe(false);
  });
});

describe("LiveEvent", () => {
  it("parses a report.created event", () => {
    const e = LiveEvent.parse({
      type: "report.created",
      data: { reportId: ID, potholeId: ID, isNewPothole: true, severityLevel: "HIGH" },
    });
    expect(e.type).toBe("report.created");
  });
  it("rejects unknown event types", () => {
    expect(LiveEvent.safeParse({ type: "nope", data: {} }).success).toBe(false);
  });
});
```

- [ ] **Step 4: Create `shared/src/portal-api.ts`**

```ts
import { z } from "zod";
import { MeasurementMethod, TriggerType } from "./device-report";

// ---------- Enums (spec §3) ----------
export const Role = z.enum(["ADMIN", "CREW"]);
export type Role = z.infer<typeof Role>;
export const PotholeStatus = z.enum(["NEW", "VERIFIED", "ASSIGNED", "IN_REPAIR", "FIXED", "REJECTED"]);
export type PotholeStatus = z.infer<typeof PotholeStatus>;
export const RejectionReason = z.enum(["SPEED_BUMP", "MANHOLE", "DUPLICATE", "NOT_POTHOLE", "OTHER"]);
export type RejectionReason = z.infer<typeof RejectionReason>;
export const SeverityLevel = z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);
export type SeverityLevel = z.infer<typeof SeverityLevel>;
export const AiVerdict = z.enum(["PENDING", "CONFIRMED", "SUSPECTED_FALSE", "NEEDS_REVIEW", "UNAVAILABLE"]);
export type AiVerdict = z.infer<typeof AiVerdict>;
export const AiStatus = z.enum(["PENDING", "DONE", "FAILED"]);
export type AiStatus = z.infer<typeof AiStatus>;
export const DamageType = z.enum(["POTHOLE", "CRACK", "DEPRESSION", "PATCH_FAILURE", "SPEED_BUMP", "MANHOLE", "OTHER", "NONE"]);
export type DamageType = z.infer<typeof DamageType>;
export const PhotoQuality = z.enum(["GOOD", "POOR", "UNUSABLE"]);
export type PhotoQuality = z.infer<typeof PhotoQuality>;
export const ActorType = z.enum(["USER", "DEVICE", "SYSTEM", "AI"]);
export type ActorType = z.infer<typeof ActorType>;
export const AuditAction = z.enum([
  "CREATED", "REPORT_ADDED", "STATUS_CHANGED", "ASSIGNED", "UNASSIGNED", "NOTE_ADDED", "AI_ANALYZED", "REOPENED",
]);
export type AuditAction = z.infer<typeof AuditAction>;

// ---------- Errors: { error: { code, message, fields } } everywhere ----------
/** Codes the portal API returns. */
export const ErrorCode = z.enum([
  "VALIDATION_ERROR", // 400, `fields` maps input path -> message
  "UNAUTHENTICATED", // 401
  "FORBIDDEN", // 403, role/ownership (transition exists but not for this actor)
  "NOT_FOUND", // 404
  "INVALID_TRANSITION", // 409, transition not in spec §4.5
  "CREW_NOT_IN_ZONE", // 409, assignee does not cover the pothole's zone
  "PROOF_PHOTO_REQUIRED", // 409, IN_REPAIR -> FIXED without a photo note since repair started
  "CONFLICT", // 409, e.g. duplicate email
  "RATE_LIMITED", // 429
  "INTERNAL_ERROR", // 500
]);
export type ErrorCode = z.infer<typeof ErrorCode>;
export const ApiErrorBody = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    fields: z.record(z.string(), z.string()).optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof ApiErrorBody>;

const Id = z.uuid();
const Timestamp = z.iso.datetime();
/** Relative API path (`/api/v1/photos/:id`) or, in mock mode, a data:/blob: URL. */
const Url = z.string().min(1);
const Cm = z.number().nonnegative().nullable();
const Confidence = z.number().min(0).max(1);

// ---------- Auth: POST /auth/login, POST /auth/logout (204), GET /auth/me ----------
export const User = z.object({
  id: Id,
  name: z.string(),
  email: z.email(),
  role: Role,
  zoneId: Id.nullable(),
  active: z.boolean(),
  createdAt: Timestamp,
});
export type User = z.infer<typeof User>;
export const LoginRequest = z.object({ email: z.email(), password: z.string().min(1) });
export type LoginRequest = z.infer<typeof LoginRequest>;
/** Response of POST /auth/login and GET /auth/me. */
export const AuthResponse = z.object({ user: User });
export type AuthResponse = z.infer<typeof AuthResponse>;

// ---------- Potholes ----------
export const PotholeSummary = z.object({
  id: Id,
  lat: z.number(),
  lng: z.number(),
  zoneId: Id.nullable(),
  zoneName: z.string().nullable(),
  address: z.string().nullable(),
  status: PotholeStatus,
  rejectionReason: RejectionReason.nullable(),
  severityLevel: SeverityLevel,
  lengthCm: Cm,
  widthCm: Cm,
  depthCm: Cm,
  areaCm2: Cm,
  reportCount: z.number().int().nonnegative(),
  priorityScore: z.number().min(0).max(100),
  aiVerdict: AiVerdict,
  assignedToId: Id.nullable(),
  assignedToName: z.string().nullable(),
  previousPotholeId: Id.nullable(),
  isRecurring: z.boolean(),
  thumbnailUrl: Url.nullable(),
  firstReportedAt: Timestamp,
  lastReportedAt: Timestamp,
  verifiedAt: Timestamp.nullable(),
  assignedAt: Timestamp.nullable(),
  fixedAt: Timestamp.nullable(),
});
export type PotholeSummary = z.infer<typeof PotholeSummary>;

/** GET /potholes query string. CREW callers only ever see their own assignments. */
export const PotholeListQuery = z.object({
  status: PotholeStatus.optional(),
  severity: SeverityLevel.optional(),
  zoneId: Id.optional(),
  aiVerdict: AiVerdict.optional(),
  recurring: z.stringbool().optional(),
  /** Inclusive day range on firstReportedAt, YYYY-MM-DD. */
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  /** Matches id prefix, address or zone name (case-insensitive). */
  q: z.string().trim().max(100).optional(),
  /** "minLng,minLat,maxLng,maxLat" */
  bbox: z.string().regex(/^-?\d+(\.\d+)?(,-?\d+(\.\d+)?){3}$/).optional(),
  sort: z.enum(["priority", "newest", "oldest"]).default("priority"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(25),
});
export type PotholeListQuery = z.output<typeof PotholeListQuery>;
/** What the web client sends: any subset; booleans/numbers are serialised to strings. */
export type PotholeListParams = Partial<PotholeListQuery>;
export const PotholeListResponse = z.object({
  items: z.array(PotholeSummary),
  total: z.number().int().nonnegative(),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
});
export type PotholeListResponse = z.infer<typeof PotholeListResponse>;

export const AiAnalysis = z.object({
  status: AiStatus,
  provider: z.string(),
  model: z.string(),
  isPothole: z.boolean().nullable(),
  confidence: Confidence.nullable(),
  damageType: DamageType.nullable(),
  visualSeverity: SeverityLevel.nullable(),
  photoQuality: PhotoQuality.nullable(),
  description: z.string().nullable(),
  analyzedAt: Timestamp.nullable(),
});
export type AiAnalysis = z.infer<typeof AiAnalysis>;

export const Report = z.object({
  id: Id,
  clientReportId: z.string(),
  deviceId: Id,
  deviceName: z.string(),
  capturedAt: Timestamp,
  receivedAt: Timestamp,
  lat: z.number(),
  lng: z.number(),
  gpsAccuracyM: z.number().nullable(),
  headingDeg: z.number().nullable(),
  speedKmh: z.number().nullable(),
  lowConfidenceLocation: z.boolean(),
  trigger: TriggerType,
  peakG: z.number().nullable(),
  severityScore: z.number(),
  severityLevel: SeverityLevel,
  lengthCm: Cm,
  widthCm: Cm,
  depthCm: Cm,
  areaCm2: Cm,
  measurementMethod: MeasurementMethod.nullable(),
  measurementConfidence: Confidence.nullable(),
  photoUrl: Url,
  thumbUrl: Url,
  /** null when the report was not sampled for AI analysis (spec §4.4 cost control). */
  ai: AiAnalysis.nullable(),
});
export type Report = z.infer<typeof Report>;

export const Note = z.object({
  id: Id,
  authorId: Id,
  authorName: z.string(),
  text: z.string(),
  photoUrl: Url.nullable(),
  createdAt: Timestamp,
});
export type Note = z.infer<typeof Note>;
/** POST /potholes/:id/notes is multipart: field `text` (validated by this schema) + optional file `photo`. Returns Note (201). */
export const CreateNoteFields = z.object({ text: z.string().trim().min(1).max(2000) });
export type CreateNoteFields = z.infer<typeof CreateNoteFields>;

/** GET /potholes/:id — reports newest first, notes oldest first. Measurement method/confidence come from the report that supplied the measurements. */
export const PotholeDetail = PotholeSummary.extend({
  measurementMethod: MeasurementMethod.nullable(),
  measurementConfidence: Confidence.nullable(),
  reports: z.array(Report),
  notes: z.array(Note),
});
export type PotholeDetail = z.infer<typeof PotholeDetail>;

/** POST /potholes/:id/transition → PotholeSummary. */
export const TransitionRequest = z
  .object({ to: PotholeStatus, assignedToId: Id.optional(), rejectionReason: RejectionReason.optional() })
  .refine((v) => v.to !== "ASSIGNED" || v.assignedToId !== undefined, {
    message: "Choose a crew member to assign",
    path: ["assignedToId"],
  })
  .refine((v) => v.to !== "REJECTED" || v.rejectionReason !== undefined, {
    message: "Choose a rejection reason",
    path: ["rejectionReason"],
  });
export type TransitionRequest = z.infer<typeof TransitionRequest>;

/** POST /potholes/bulk-transition (ADMIN) → BulkTransitionResponse. Each id is processed independently. */
export const BulkTransitionRequest = z
  .object({
    ids: z.array(Id).min(1).max(100),
    to: PotholeStatus,
    assignedToId: Id.optional(),
    rejectionReason: RejectionReason.optional(),
  })
  .refine((v) => v.to !== "ASSIGNED" || v.assignedToId !== undefined, {
    message: "Choose a crew member to assign",
    path: ["assignedToId"],
  })
  .refine((v) => v.to !== "REJECTED" || v.rejectionReason !== undefined, {
    message: "Choose a rejection reason",
    path: ["rejectionReason"],
  });
export type BulkTransitionRequest = z.infer<typeof BulkTransitionRequest>;
export const BulkTransitionResponse = z.object({
  updated: z.array(Id),
  failed: z.array(z.object({ id: Id, code: z.string(), message: z.string() })),
});
export type BulkTransitionResponse = z.infer<typeof BulkTransitionResponse>;

// ---------- Audit: GET /potholes/:id/audit → { items } newest first ----------
export const AuditEvent = z.object({
  id: Id,
  actorType: ActorType,
  actorId: Id.nullable(),
  actorName: z.string().nullable(),
  action: AuditAction,
  oldValue: z.unknown().nullable(),
  newValue: z.unknown().nullable(),
  createdAt: Timestamp,
});
export type AuditEvent = z.infer<typeof AuditEvent>;
export const AuditListResponse = z.object({ items: z.array(AuditEvent) });
export type AuditListResponse = z.infer<typeof AuditListResponse>;

// ---------- Dashboard: GET /stats/dashboard (ADMIN) ----------
const Count = z.number().int().nonnegative();
export const DashboardStats = z.object({
  kpis: z.object({
    open: Count,
    newToday: Count,
    criticalOpen: Count,
    /** Mean days from firstReportedAt to fixedAt over FIXED potholes; null when none. */
    avgDaysToFix: z.number().nonnegative().nullable(),
    /** Open potholes older than slaDays. */
    overdue: Count,
    devicesOffline: Count,
  }),
  slaDays: z.number().int().positive(),
  /** Last 30 days including today, oldest first. */
  reportsPerDay: z.array(z.object({ date: z.iso.date(), count: Count })),
  openByZone: z.array(z.object({ zoneId: Id.nullable(), zoneName: z.string(), count: Count })),
  statusBreakdown: z.array(z.object({ status: PotholeStatus, count: Count })),
  /** Open potholes, highest priority first (max 10). */
  topPriority: z.array(PotholeSummary),
  /** Open potholes with aiVerdict NEEDS_REVIEW (max 10). */
  needsReview: z.array(PotholeSummary),
  /** Open recurring potholes (max 10). */
  recurring: z.array(PotholeSummary),
});
export type DashboardStats = z.infer<typeof DashboardStats>;

// ---------- Devices (ADMIN): GET|POST /devices, PATCH /devices/:id, POST /devices/:id/rotate-key ----------
export const Device = z.object({
  id: Id,
  name: z.string(),
  firmwareVersion: z.string().nullable(),
  lastSeenAt: Timestamp.nullable(),
  batteryPct: z.number().min(0).max(100).nullable(),
  active: z.boolean(),
  /** lastSeenAt within the last 30 minutes. */
  online: z.boolean(),
  reports24h: Count,
  createdAt: Timestamp,
});
export type Device = z.infer<typeof Device>;
export const DeviceListResponse = z.object({ items: z.array(Device) });
export type DeviceListResponse = z.infer<typeof DeviceListResponse>;
export const CreateDeviceRequest = z.object({ name: z.string().trim().min(1).max(80) });
export type CreateDeviceRequest = z.infer<typeof CreateDeviceRequest>;
export const UpdateDeviceRequest = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  active: z.boolean().optional(),
});
export type UpdateDeviceRequest = z.infer<typeof UpdateDeviceRequest>;
/** POST /devices (201) and POST /devices/:id/rotate-key (200). The plain key is returned only here, once. */
export const DeviceWithKey = z.object({ device: Device, apiKey: z.string().min(32) });
export type DeviceWithKey = z.infer<typeof DeviceWithKey>;

// ---------- Geometry (GeoJSON, [lng, lat], SRID 4326) ----------
const Position = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
const LinearRing = z
  .array(Position)
  .min(4)
  .refine((ring) => ring[0]![0] === ring[ring.length - 1]![0] && ring[0]![1] === ring[ring.length - 1]![1], {
    message: "Polygon ring must be closed",
  });
export const GeoPolygon = z.object({ type: z.literal("Polygon"), coordinates: z.array(LinearRing).min(1) });
export type GeoPolygon = z.infer<typeof GeoPolygon>;

// ---------- Zones (ADMIN writes): GET|POST /zones, PATCH|DELETE /zones/:id (DELETE → 204) ----------
export const Zone = z.object({ id: Id, name: z.string(), boundary: GeoPolygon, createdAt: Timestamp });
export type Zone = z.infer<typeof Zone>;
export const ZoneListResponse = z.object({ items: z.array(Zone) });
export type ZoneListResponse = z.infer<typeof ZoneListResponse>;
export const CreateZoneRequest = z.object({ name: z.string().trim().min(1).max(80), boundary: GeoPolygon });
export type CreateZoneRequest = z.infer<typeof CreateZoneRequest>;
export const UpdateZoneRequest = CreateZoneRequest.partial();
export type UpdateZoneRequest = z.infer<typeof UpdateZoneRequest>;

// ---------- Ignore zones (ADMIN): GET|POST /ignore-zones, PATCH|DELETE /ignore-zones/:id (DELETE → 204) ----------
export const IgnoreZone = z.object({ id: Id, label: z.string(), area: GeoPolygon, createdById: Id, createdAt: Timestamp });
export type IgnoreZone = z.infer<typeof IgnoreZone>;
export const IgnoreZoneListResponse = z.object({ items: z.array(IgnoreZone) });
export type IgnoreZoneListResponse = z.infer<typeof IgnoreZoneListResponse>;
export const CreateIgnoreZoneRequest = z.object({ label: z.string().trim().min(1).max(80), area: GeoPolygon });
export type CreateIgnoreZoneRequest = z.infer<typeof CreateIgnoreZoneRequest>;
export const UpdateIgnoreZoneRequest = CreateIgnoreZoneRequest.partial();
export type UpdateIgnoreZoneRequest = z.infer<typeof UpdateIgnoreZoneRequest>;

// ---------- Users (ADMIN): GET|POST /users, PATCH /users/:id ----------
export const UserListResponse = z.object({ items: z.array(User) });
export type UserListResponse = z.infer<typeof UserListResponse>;
const Password = z.string().min(8).max(128);
export const CreateUserRequest = z
  .object({
    name: z.string().trim().min(1).max(80),
    email: z.email(),
    password: Password,
    role: Role,
    zoneId: Id.nullable().optional(),
  })
  .refine((v) => v.role !== "CREW" || !!v.zoneId, { message: "Crew members need a zone", path: ["zoneId"] });
export type CreateUserRequest = z.infer<typeof CreateUserRequest>;
/** `password` resets the password. The server rejects a CREW left without a zone (VALIDATION_ERROR on zoneId) and duplicate emails (409 CONFLICT). */
export const UpdateUserRequest = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  role: Role.optional(),
  zoneId: Id.nullable().optional(),
  active: z.boolean().optional(),
  password: Password.optional(),
});
export type UpdateUserRequest = z.infer<typeof UpdateUserRequest>;

// ---------- Realtime: GET /events (SSE). Wire format: `event: <type>` + `data: <JSON of data>` ----------
export const LIVE_EVENT_TYPES = ["report.created", "pothole.updated", "ai.analyzed"] as const;
export const LiveEvent = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("report.created"),
    data: z.object({ reportId: Id, potholeId: Id, isNewPothole: z.boolean(), severityLevel: SeverityLevel }),
  }),
  z.object({ type: z.literal("pothole.updated"), data: z.object({ potholeId: Id, status: PotholeStatus }) }),
  z.object({ type: z.literal("ai.analyzed"), data: z.object({ potholeId: Id, reportId: Id, aiVerdict: AiVerdict }) }),
]);
export type LiveEvent = z.infer<typeof LiveEvent>;
```

- [ ] **Step 5: Re-export from `shared/src/index.ts`**

```ts
export * from "./device-report";
export * from "./portal-api";
```

- [ ] **Step 6: Run tests and type-check**

Run: `npm test -w @pothole/shared && npm run typecheck -w @pothole/shared`
Expected: all tests PASS (existing device-report tests + 15 portal-api tests); tsc exits 0.

If the web branch committed the contract after you created it from this plan, run `git diff feat/web-portal -- shared/src/portal-api.ts`. Expected: no output. If there is a diff, the web branch is the source of truth: `git checkout feat/web-portal -- shared/src/portal-api.ts shared/src/portal-api.test.ts`, re-run this step, and adjust later tasks to any renamed field.

- [ ] **Step 7: Commit**

```bash
git add shared
git commit -m "feat(shared): add portal API contract (from Plan 5a)"
```

---

### Task 2: Note model and migration

**Files:**
- Modify: `server/prisma/schema.prisma`, `server/test/helpers/db.ts`, `server/test/integration/schema.test.ts`
- Create: `server/prisma/migrations/20261128010000_notes/migration.sql` (generated)

- [ ] **Step 1: Write the failing test** — append inside the `describe("database schema", …)` block of `server/test/integration/schema.test.ts` (before its closing `});`):

```ts
  it("stores notes and deletes them with their pothole", async () => {
    const user = await prisma.user.create({
      data: { name: "A", email: "a@test.my", passwordHash: "x", role: "ADMIN" },
    });
    const now = new Date();
    const pothole = await prisma.pothole.create({
      data: { lat: 3.1, lng: 101.6, firstReportedAt: now, lastReportedAt: now, reportCount: 1 },
    });
    const note = await prisma.note.create({
      data: { potholeId: pothole.id, authorId: user.id, text: "Cones placed", photoPath: "ab/x.jpg", thumbPath: "ab/x_thumb.jpg" },
    });
    expect(note.photoPath).toBe("ab/x.jpg");
    await prisma.pothole.delete({ where: { id: pothole.id } });
    expect(await prisma.note.count()).toBe(0);
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @pothole/server -- schema`
Expected: FAIL — `Cannot read properties of undefined (reading 'create')` (`prisma.note` does not exist yet).

- [ ] **Step 3: Add the Note model to `server/prisma/schema.prisma`**

In `model User`, add this line directly under `createdIgnoreZones IgnoreZone[]`:

```prisma
  notes              Note[]
```

In `model Pothole`, add this line directly under `auditEvents           AuditEvent[]`:

```prisma
  notes                 Note[]
```

Append at the end of the file:

```prisma
model Note {
  id        String   @id @default(uuid())
  potholeId String
  pothole   Pothole  @relation(fields: [potholeId], references: [id], onDelete: Cascade)
  authorId  String
  author    User     @relation(fields: [authorId], references: [id])
  text      String
  photoPath String?
  thumbPath String?
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@index([potholeId, createdAt])
}
```

- [ ] **Step 4: Generate the migration from the previous datamodel (no database involved)**

Diffing datamodel → datamodel never inspects the live database, so PostGIS-owned objects (`spatial_ref_sys`, topology/tiger schemas, other extensions) cannot show up as drops.

Run (Git Bash):
```bash
cd server
npx prisma format
mkdir -p prisma/migrations/20261128010000_notes
OLD="$(mktemp -d)/schema.prisma"
git show HEAD:server/prisma/schema.prisma > "$OLD"
npx prisma migrate diff --from-schema-datamodel "$OLD" --to-schema-datamodel prisma/schema.prisma --script > prisma/migrations/20261128010000_notes/migration.sql
cat prisma/migrations/20261128010000_notes/migration.sql
grep -inE "drop|spatial_ref_sys|extension" prisma/migrations/20261128010000_notes/migration.sql || echo "CLEAN"
cd ..
```
Expected: the file contains exactly a `CREATE TABLE "Note"` (columns `id`, `potholeId`, `authorId`, `text`, `photoPath`, `thumbPath`, `createdAt`, `updatedAt`), `CREATE INDEX "Note_potholeId_createdAt_idx"`, and two `ALTER TABLE "Note" ADD CONSTRAINT … FOREIGN KEY` statements (`Note_potholeId_fkey … ON DELETE CASCADE`, `Note_authorId_fkey … ON DELETE RESTRICT`); the last line prints `CLEAN`. If anything else appears (any `DROP`, changes to other tables), stop: `HEAD` is not the Plan 1 schema — inspect `git log -- server/prisma/schema.prisma`.

- [ ] **Step 5: Truncate notes between tests** — in `server/test/helpers/db.ts` replace the TRUNCATE call with:

```ts
  await prisma.$executeRawUnsafe(
    `TRUNCATE "Note", "AuditEvent", "Report", "Pothole", "Device", "IgnoreZone", "Zone", "User" CASCADE`,
  );
```

- [ ] **Step 6: Regenerate the client, migrate the dev DB, run tests**

Run:
```bash
npm run postinstall -w @pothole/server
npm run db:migrate -w @pothole/server
npm test -w @pothole/server -- schema
```
Expected: `✔ Generated Prisma Client`; `Applying migration 20261128010000_notes` and `All migrations have been successfully applied.`; schema tests PASS (3). The test DB is migrated automatically by `test/global-setup.ts`.

- [ ] **Step 7: Commit**

```bash
git add server/prisma server/test/helpers/db.ts server/test/integration/schema.test.ts
git commit -m "feat(server): add Note model and migration"
```

---

### Task 3: Status transition rules (spec §4.5)

**Files:**
- Create: `server/src/domain/transitions.ts`
- Test: `server/src/domain/transitions.test.ts`

The test writes the spec table out independently of the implementation and checks every role × from × to combination.

- [ ] **Step 1: Write the failing test `server/src/domain/transitions.test.ts`**

```ts
import { PotholeStatus } from "@pothole/shared";
import { describe, expect, it } from "vitest";
import { canTransition, transitionExists, type TransitionActor } from "./transitions";

type Status = PotholeStatus;

// Spec §4.5, written out by hand.
const TABLE: Record<Status, Status[]> = {
  NEW: ["VERIFIED", "REJECTED"],
  VERIFIED: ["ASSIGNED", "REJECTED"],
  ASSIGNED: ["VERIFIED", "IN_REPAIR", "REJECTED"],
  IN_REPAIR: ["FIXED", "REJECTED"],
  FIXED: ["NEW"],
  REJECTED: ["NEW"],
};
const ASSIGNEE_TABLE: Partial<Record<Status, Status[]>> = { ASSIGNED: ["IN_REPAIR"], IN_REPAIR: ["FIXED"] };

const admin: TransitionActor = { role: "ADMIN", isAssignee: false };
const assignee: TransitionActor = { role: "CREW", isAssignee: true };
const otherCrew: TransitionActor = { role: "CREW", isAssignee: false };

const pairs = PotholeStatus.options.flatMap((from) => PotholeStatus.options.map((to) => [from, to] as const));

describe("transition matrix", () => {
  it.each(pairs)("ADMIN %s → %s", (from, to) => {
    expect(canTransition(from, to, admin)).toBe(TABLE[from].includes(to));
  });

  it.each(pairs)("assigned CREW %s → %s", (from, to) => {
    expect(canTransition(from, to, assignee)).toBe(ASSIGNEE_TABLE[from]?.includes(to) ?? false);
  });

  it.each(pairs)("unassigned CREW %s → %s", (from, to) => {
    expect(canTransition(from, to, otherCrew)).toBe(false);
  });

  it.each(pairs)("transitionExists %s → %s", (from, to) => {
    expect(transitionExists(from, to)).toBe(TABLE[from].includes(to));
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @pothole/server -- transitions`
Expected: FAIL — `Failed to resolve import "./transitions"`.

- [ ] **Step 3: Write `server/src/domain/transitions.ts`**

```ts
import type { PotholeStatus, Role } from "@pothole/shared";

export interface TransitionActor {
  role: Role;
  /** true when the actor is the pothole's assignedTo user. */
  isAssignee: boolean;
}

interface Rule {
  from: readonly PotholeStatus[];
  to: PotholeStatus;
  /** The assigned CREW may also perform it (ADMIN always may). */
  assigneeAllowed: boolean;
}

// Spec §4.5 — the same rules as web/src/lib/transitions.ts (Plan 5a).
const RULES: readonly Rule[] = [
  { from: ["NEW"], to: "VERIFIED", assigneeAllowed: false },
  { from: ["ASSIGNED"], to: "VERIFIED", assigneeAllowed: false }, // unassign
  { from: ["VERIFIED"], to: "ASSIGNED", assigneeAllowed: false },
  { from: ["ASSIGNED"], to: "IN_REPAIR", assigneeAllowed: true },
  { from: ["IN_REPAIR"], to: "FIXED", assigneeAllowed: true },
  { from: ["NEW", "VERIFIED", "ASSIGNED", "IN_REPAIR"], to: "REJECTED", assigneeAllowed: false },
  { from: ["FIXED", "REJECTED"], to: "NEW", assigneeAllowed: false }, // reopen
];

function permits(rule: Rule, actor: TransitionActor): boolean {
  return actor.role === "ADMIN" || (rule.assigneeAllowed && actor.role === "CREW" && actor.isAssignee);
}

export function canTransition(from: PotholeStatus, to: PotholeStatus, actor: TransitionActor): boolean {
  return RULES.some((r) => r.to === to && r.from.includes(from) && permits(r, actor));
}

/** The move is in the table for somebody — tells 403 FORBIDDEN apart from 409 INVALID_TRANSITION. */
export function transitionExists(from: PotholeStatus, to: PotholeStatus): boolean {
  return canTransition(from, to, { role: "ADMIN", isAssignee: false });
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -w @pothole/server -- transitions`
Expected: PASS (144 tests).

- [ ] **Step 5: Commit**

```bash
git add server/src/domain/transitions.ts server/src/domain/transitions.test.ts
git commit -m "feat(server): add pothole status transition rules"
```

---

### Task 4: Password hashing and session tokens

**Files:**
- Modify: `server/package.json` (dependencies)
- Create: `server/src/auth/password.ts`, `server/src/auth/session.ts`
- Test: `server/src/auth/password.test.ts`, `server/src/auth/session.test.ts`

- [ ] **Step 1: Install dependencies**

Run:
```bash
npm install -w @pothole/server bcrypt@6 jsonwebtoken@9 cookie-parser@1
npm install -w @pothole/server -D @types/bcrypt@6 @types/jsonwebtoken@9 @types/cookie-parser@1
```
Expected: installs without a native build step (bcrypt 6 ships prebuilt binaries for win32-x64 and linux-x64).

- [ ] **Step 2: Write the failing tests**

`server/src/auth/password.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { BCRYPT_COST, burnPasswordCheck, hashPassword, verifyPassword } from "./password";

describe("password hashing", () => {
  it("hashes with bcrypt cost 12 and verifies", async () => {
    expect(BCRYPT_COST).toBe(12);
    const hash = await hashPassword("correct horse");
    expect(hash).toMatch(/^\$2b\$12\$/);
    expect(await verifyPassword("correct horse", hash)).toBe(true);
    expect(await verifyPassword("wrong horse", hash)).toBe(false);
  });

  it("burns a comparison for unknown users without throwing", async () => {
    await expect(burnPasswordCheck("anything")).resolves.toBeUndefined();
  });
});
```

`server/src/auth/session.test.ts`:
```ts
import jwt from "jsonwebtoken";
import { describe, expect, it } from "vitest";
import { SESSION_COOKIE, sessionCookieOptions, signSession, verifySession } from "./session";

const SECRET = "s".repeat(40);
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");

describe("session tokens", () => {
  it("round-trips the user id", () => {
    expect(SESSION_COOKIE).toBe("pothole_session");
    expect(verifySession(signSession("user-1", SECRET), SECRET)).toBe("user-1");
  });

  it("expires 8 hours after issue", () => {
    const { exp, iat } = jwt.decode(signSession("user-1", SECRET)) as { exp: number; iat: number };
    expect(exp - iat).toBe(8 * 60 * 60);
  });

  it("rejects wrong-secret, expired, unsigned and garbage tokens", () => {
    expect(verifySession(signSession("u", SECRET), "x".repeat(40))).toBeNull();
    expect(verifySession(jwt.sign({}, SECRET, { subject: "u", expiresIn: -10 }), SECRET)).toBeNull();
    const unsigned = `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: "u", exp: Math.floor(Date.now() / 1000) + 60 })}.`;
    expect(verifySession(unsigned, SECRET)).toBeNull();
    expect(verifySession("garbage", SECRET)).toBeNull();
  });

  it("builds httpOnly SameSite=Lax cookie options", () => {
    expect(sessionCookieOptions(true)).toEqual({ httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 28_800_000 });
    expect(sessionCookieOptions(false).secure).toBe(false);
  });
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `npm test -w @pothole/server -- src/auth`
Expected: FAIL — `Failed to resolve import "./password"` and `"./session"`.

- [ ] **Step 4: Write `server/src/auth/password.ts`**

```ts
import bcrypt from "bcrypt";

export const BCRYPT_COST = 12;

export function hashPassword(password: string, cost = BCRYPT_COST): Promise<string> {
  return bcrypt.hash(password, cost);
}

export function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

let dummyHash: Promise<string> | undefined;

/** Spend the same bcrypt time for an unknown email as for a wrong password (no user enumeration by timing). */
export async function burnPasswordCheck(password: string): Promise<void> {
  dummyHash ??= hashPassword("timing-equaliser-not-a-password");
  await bcrypt.compare(password, await dummyHash);
}
```

- [ ] **Step 5: Write `server/src/auth/session.ts`**

```ts
import type { CookieOptions } from "express";
import jwt from "jsonwebtoken";

export const SESSION_COOKIE = "pothole_session";
export const SESSION_TTL_SECONDS = 8 * 60 * 60;

export function signSession(userId: string, secret: string): string {
  return jwt.sign({}, secret, { subject: userId, expiresIn: SESSION_TTL_SECONDS, algorithm: "HS256" });
}

/** The user id, or null for any invalid, expired or non-HS256 token. */
export function verifySession(token: string, secret: string): string | null {
  try {
    const payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
    return typeof payload === "object" && typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

export function sessionCookieOptions(secure: boolean): CookieOptions {
  return { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: SESSION_TTL_SECONDS * 1000 };
}
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `npm test -w @pothole/server -- src/auth`
Expected: PASS (6 tests).

- [ ] **Step 7: Commit**

```bash
git add package-lock.json server/package.json server/src/auth
git commit -m "feat(server): add bcrypt password hashing and JWT session tokens"
```

---

### Task 5: App wiring, event bus and authentication endpoints

**Files:**
- Modify: `server/src/config/env.ts`, `server/src/lib/errors.ts`, `server/src/http/app.ts`, `server/src/index.ts`, `server/.env.example`, `server/test/helpers/app.ts`
- Create: `server/src/events/bus.ts`, `server/src/http/validate.ts`, `server/src/http/user-auth.ts`, `server/src/http/routes/auth.ts`, `server/src/portal/actor.ts`, `server/src/portal/serializers.ts`, `server/test/helpers/auth.ts`
- Test: `server/src/config/env.test.ts`, `server/src/events/bus.test.ts`, `server/test/integration/auth.test.ts`

All new `AppDeps` fields are added here at once so later tasks never touch `index.ts` or `makeApp` again.

- [ ] **Step 1: Write the failing unit tests**

`server/src/config/env.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { loadEnv } from "./env";

const base = { DATABASE_URL: "postgresql://x", JWT_SECRET: "k".repeat(32) };

describe("loadEnv", () => {
  it("applies portal defaults", () => {
    const env = loadEnv(base);
    expect(env).toMatchObject({
      COOKIE_SECURE: true,
      LOGIN_RATE_LIMIT_PER_MIN: 5,
      SSE_KEEPALIVE_MS: 25_000,
      TIMEZONE: "Asia/Kuala_Lumpur",
    });
    expect(env.WEB_DIST_DIR).toBeUndefined();
  });

  it("turns the Secure cookie flag off for local http", () => {
    expect(loadEnv({ ...base, COOKIE_SECURE: "false" }).COOKIE_SECURE).toBe(false);
  });

  it("requires a JWT secret of at least 32 characters", () => {
    expect(() => loadEnv({ ...base, JWT_SECRET: "short" })).toThrow(/JWT_SECRET/);
  });
});
```

`server/src/events/bus.test.ts`:
```ts
import { describe, expect, it, vi } from "vitest";
import { EventBus } from "./bus";

const ID = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";
const event = { type: "pothole.updated" as const, data: { potholeId: ID, status: "VERIFIED" as const } };

describe("EventBus", () => {
  it("delivers events with their crew audience until unsubscribed", () => {
    const bus = new EventBus();
    const listener = vi.fn();
    const unsubscribe = bus.subscribe(listener);
    bus.publish(event, ["crew-1"]);
    expect(listener).toHaveBeenCalledWith({ event, crewIds: ["crew-1"] });
    unsubscribe();
    bus.publish(event);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(bus.size).toBe(0);
  });

  it("keeps delivering when one listener throws", () => {
    const bus = new EventBus();
    const good = vi.fn();
    bus.subscribe(() => {
      throw new Error("boom");
    });
    bus.subscribe(good);
    bus.publish(event);
    expect(good).toHaveBeenCalledWith({ event, crewIds: [] });
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npm test -w @pothole/server -- env bus`
Expected: FAIL — env defaults missing (`COOKIE_SECURE` undefined) and `Failed to resolve import "./bus"`.

- [ ] **Step 3: Replace `server/src/config/env.ts`**

```ts
import { z } from "zod";

const Env = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().default(3000),
  PHOTO_DIR: z.string().default("./data/photos"),
  LOG_LEVEL: z.string().default("info"),
  DEVICE_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(60),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  COOKIE_SECURE: z.stringbool().default(true),
  LOGIN_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(5),
  SSE_KEEPALIVE_MS: z.coerce.number().int().positive().default(25_000),
  TIMEZONE: z.string().default("Asia/Kuala_Lumpur"),
  WEB_DIST_DIR: z.string().min(1).optional(),
});

export type Env = z.infer<typeof Env>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return Env.parse(source);
}
```

- [ ] **Step 4: Write `server/src/events/bus.ts`**

```ts
import type { LiveEvent } from "@pothole/shared";
import { logger } from "../lib/logger";

export interface BusMessage {
  event: LiveEvent;
  /** CREW users allowed to receive it. ADMIN connections receive every event. */
  crewIds: readonly string[];
}

export type BusListener = (message: BusMessage) => void;

/** In-process fan-out for SSE. Plan 2's AI worker publishes `ai.analyzed` through the same instance (AppDeps.events). */
export class EventBus {
  private readonly listeners = new Set<BusListener>();

  publish(event: LiveEvent, crewIds: readonly string[] = []): void {
    const message: BusMessage = { event, crewIds };
    for (const listener of this.listeners) {
      try {
        listener(message);
      } catch (err) {
        logger.warn({ err }, "event listener failed");
      }
    }
  }

  subscribe(listener: BusListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  get size(): number {
    return this.listeners.size;
  }
}
```

- [ ] **Step 5: Run the unit tests to verify they pass**

Run: `npm test -w @pothole/server -- env bus`
Expected: PASS (5 tests).

- [ ] **Step 6: Add `notFound` to `server/src/lib/errors.ts`** — append:

```ts
export function notFound(what: string): AppError {
  return new AppError(404, "NOT_FOUND", `${what} not found`);
}
```

- [ ] **Step 7: Create `server/src/http/validate.ts`**

```ts
import { z } from "zod";
import { notFound, validationError, zodFields } from "../lib/errors";

/** Parse with a shared contract schema; failures become 400 VALIDATION_ERROR with per-field messages. */
export function parseOr400<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) throw validationError(zodFields(result.error), "Please check the highlighted fields");
  return result.data;
}

const Uuid = z.uuid();

/** Route ids that are not UUIDs cannot exist: answer 404 instead of querying. */
export function parseId(raw: unknown, what: string): string {
  const result = Uuid.safeParse(raw);
  if (!result.success) throw notFound(what);
  return result.data;
}
```

- [ ] **Step 8: Create `server/src/portal/actor.ts` and `server/src/portal/serializers.ts`**

`server/src/portal/actor.ts`:
```ts
import type { Role } from "@pothole/shared";

/** The signed-in user a portal service acts for. */
export interface Actor {
  id: string;
  name: string;
  role: Role;
}
```

`server/src/portal/serializers.ts` (later tasks append to it):
```ts
import type { User as DbUser } from "@prisma/client";
import type { User } from "@pothole/shared";

export const iso = (d: Date): string => d.toISOString();
export const isoOrNull = (d: Date | null): string | null => (d ? d.toISOString() : null);

export function toUser(u: Pick<DbUser, "id" | "name" | "email" | "role" | "zoneId" | "active" | "createdAt">): User {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    zoneId: u.zoneId,
    active: u.active,
    createdAt: iso(u.createdAt),
  };
}
```

- [ ] **Step 9: Create `server/src/http/user-auth.ts`**

```ts
import type { User } from "@prisma/client";
import type { Role } from "@pothole/shared";
import type { RequestHandler, Response } from "express";
import { SESSION_COOKIE, verifySession } from "../auth/session";
import { AppError } from "../lib/errors";
import type { AppDeps } from "./app";

export type AuthUser = Omit<User, "passwordHash" | "updatedAt">;

/** Loads the user on every request, so deactivation takes effect immediately. */
export function requireAuth(deps: Pick<AppDeps, "prisma" | "jwtSecret">): RequestHandler {
  return async (req, res, next) => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    const userId = typeof token === "string" ? verifySession(token, deps.jwtSecret) : null;
    const user = userId
      ? await deps.prisma.user.findUnique({ where: { id: userId }, omit: { passwordHash: true, updatedAt: true } })
      : null;
    if (!user || !user.active) throw new AppError(401, "UNAUTHENTICATED", "Please sign in");
    res.locals.user = user;
    next();
  };
}

export function requireRole(role: Role): RequestHandler {
  return (_req, res, next) => {
    if (currentUser(res).role !== role) throw new AppError(403, "FORBIDDEN", "You are not allowed to do this");
    next();
  };
}

export function currentUser(res: Response): AuthUser {
  return res.locals.user as AuthUser;
}
```

- [ ] **Step 10: Create `server/src/http/routes/auth.ts`**

```ts
import { LoginRequest, type AuthResponse } from "@pothole/shared";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { burnPasswordCheck, verifyPassword } from "../../auth/password";
import { SESSION_COOKIE, sessionCookieOptions, signSession } from "../../auth/session";
import { AppError } from "../../lib/errors";
import { toUser } from "../../portal/serializers";
import type { AppDeps } from "../app";
import { currentUser, requireAuth } from "../user-auth";
import { parseOr400 } from "../validate";

const wrongCredentials = () => new AppError(401, "UNAUTHENTICATED", "Wrong email or password");

export function authRouter(deps: AppDeps): Router {
  const router = Router();
  const loginLimiter = rateLimit({
    windowMs: 60_000,
    limit: deps.loginRateLimitPerMin,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({ error: { code: "RATE_LIMITED", message: "Too many sign-in attempts, try again in a minute" } });
    },
  });

  router.post("/login", loginLimiter, async (req, res) => {
    const body = parseOr400(LoginRequest, req.body);
    const user = await deps.prisma.user.findUnique({ where: { email: body.email.toLowerCase() } });
    if (!user) {
      await burnPasswordCheck(body.password);
      throw wrongCredentials();
    }
    if (!(await verifyPassword(body.password, user.passwordHash)) || !user.active) throw wrongCredentials();
    res.cookie(SESSION_COOKIE, signSession(user.id, deps.jwtSecret), sessionCookieOptions(deps.cookieSecure));
    res.json({ user: toUser(user) } satisfies AuthResponse);
  });

  router.post("/logout", (_req, res) => {
    res.clearCookie(SESSION_COOKIE, sessionCookieOptions(deps.cookieSecure));
    res.status(204).end();
  });

  router.get("/me", requireAuth(deps), (_req, res) => {
    res.json({ user: toUser(currentUser(res)) } satisfies AuthResponse);
  });

  return router;
}
```

- [ ] **Step 11: Replace `server/src/http/app.ts`**

```ts
import type { PrismaClient } from "@prisma/client";
import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import type { EventBus } from "../events/bus";
import { errorHandler } from "./error-handler";
import { authRouter } from "./routes/auth";
import { deviceRouter } from "./routes/device";
import { healthRouter } from "./routes/health";

export interface AppDeps {
  prisma: PrismaClient;
  photoDir: string;
  deviceRateLimitPerMin: number;
  /** HS256 secret for session JWTs (at least 32 characters). */
  jwtSecret: string;
  /** Secure flag on the session cookie; false only for local plain-http development. */
  cookieSecure: boolean;
  loginRateLimitPerMin: number;
  /** SSE keepalive interval; must stay well under Cloudflare's ~100 s idle cut-off. */
  sseKeepaliveMs: number;
  /** IANA time zone used for "today" on the dashboard. */
  timezone: string;
  events: EventBus;
  /** Built web SPA directory to serve (production). Undefined = API only. */
  webDistDir?: string;
}

export function createApp(deps: AppDeps) {
  const app = express();
  app.set("trust proxy", 1);
  app.use(helmet());
  app.use(cookieParser());

  app.use("/api", healthRouter(deps));
  app.use("/api/v1/device", deviceRouter(deps));
  app.use("/api/v1", express.json({ limit: "100kb" }));
  app.use("/api/v1/auth", authRouter(deps));

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Route not found" } });
  });
  app.use(errorHandler);
  return app;
}
```

Later tasks add their router mounts directly **above** the line `app.use("/api", (_req, res) => {`, keeping task order.

- [ ] **Step 12: Replace `server/src/index.ts`**

```ts
import { PrismaClient } from "@prisma/client";
import { loadEnv } from "./config/env";
import { EventBus } from "./events/bus";
import { createApp } from "./http/app";
import { logger } from "./lib/logger";

const env = loadEnv();
const prisma = new PrismaClient();
const events = new EventBus();
const app = createApp({
  prisma,
  photoDir: env.PHOTO_DIR,
  deviceRateLimitPerMin: env.DEVICE_RATE_LIMIT_PER_MIN,
  jwtSecret: env.JWT_SECRET,
  cookieSecure: env.COOKIE_SECURE,
  loginRateLimitPerMin: env.LOGIN_RATE_LIMIT_PER_MIN,
  sseKeepaliveMs: env.SSE_KEEPALIVE_MS,
  timezone: env.TIMEZONE,
  events,
  webDistDir: env.WEB_DIST_DIR,
});

const server = app.listen(env.PORT, () => logger.info(`API listening on http://localhost:${env.PORT}`));

function shutdown() {
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  // SSE responses never end on their own; without this, close() would wait forever.
  server.closeAllConnections();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
```

- [ ] **Step 13: Add the new variables to `server/.env.example`** — append:

```
# Portal (Plan 3)
JWT_SECRET=replace-with-at-least-32-random-characters
COOKIE_SECURE=false
LOGIN_RATE_LIMIT_PER_MIN=5
SSE_KEEPALIVE_MS=25000
TIMEZONE=Asia/Kuala_Lumpur
# WEB_DIST_DIR=../web/dist
```

Then add a real secret to your local `server/.env` **without printing it** (Git Bash, from the repo root):
```bash
printf '\n' >> server/.env
node -e "console.log('JWT_SECRET=' + require('crypto').randomBytes(48).toString('base64url'))" >> server/.env
printf 'COOKIE_SECURE=false\n' >> server/.env
grep -c '^JWT_SECRET=' server/.env
```
Expected: the last command prints `1` (count only; the value is never shown). Production sets `JWT_SECRET` in Dokploy and leaves `COOKIE_SECURE` unset (defaults to `true`).

- [ ] **Step 14: Replace `server/test/helpers/app.ts`**

```ts
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventBus } from "../../src/events/bus";
import { createApp } from "../../src/http/app";
import { generateDeviceKey, hashDeviceKey } from "../../src/lib/device-key";
import { prisma } from "./db";

export const TEST_JWT_SECRET = "test-secret-test-secret-test-secret-0123";

export interface MakeAppOptions {
  deviceRateLimitPerMin?: number;
  loginRateLimitPerMin?: number;
  sseKeepaliveMs?: number;
  cookieSecure?: boolean;
  webDistDir?: string;
}

export async function makeApp(opts: MakeAppOptions = {}) {
  const photoDir = await mkdtemp(join(tmpdir(), "pothole-photos-"));
  const events = new EventBus();
  const app = createApp({
    prisma,
    photoDir,
    deviceRateLimitPerMin: opts.deviceRateLimitPerMin ?? 10_000,
    jwtSecret: TEST_JWT_SECRET,
    cookieSecure: opts.cookieSecure ?? false,
    loginRateLimitPerMin: opts.loginRateLimitPerMin ?? 10_000,
    sseKeepaliveMs: opts.sseKeepaliveMs ?? 25_000,
    timezone: "Asia/Kuala_Lumpur",
    events,
    webDistDir: opts.webDistDir,
  });
  return { app, photoDir, events };
}

export async function createTestDevice(overrides: { active?: boolean; name?: string } = {}) {
  const key = generateDeviceKey();
  const device = await prisma.device.create({
    data: { name: overrides.name ?? "Test Car", apiKeyHash: hashDeviceKey(key), active: overrides.active ?? true },
  });
  return { device, key };
}
```

- [ ] **Step 15: Create `server/test/helpers/auth.ts`**

```ts
import type { Role } from "@prisma/client";
import bcrypt from "bcrypt";
import type { Express } from "express";
import request from "supertest";
import { prisma } from "./db";

export const TEST_PASSWORD = "password123";

// Cost 4 keeps tests fast; login compares against any cost.
let testHash: Promise<string> | undefined;
const hashTestPassword = () => (testHash ??= bcrypt.hash(TEST_PASSWORD, 4));

let seq = 0;

export interface TestUserOptions {
  role?: Role;
  zoneId?: string | null;
  active?: boolean;
  email?: string;
  name?: string;
}

export async function createUser(o: TestUserOptions = {}) {
  seq += 1;
  return prisma.user.create({
    data: {
      name: o.name ?? `User ${seq}`,
      email: o.email ?? `user${seq}@test.my`,
      passwordHash: await hashTestPassword(),
      role: o.role ?? "ADMIN",
      zoneId: o.zoneId ?? null,
      active: o.active ?? true,
    },
  });
}

/** Signs in through the API and returns a `Cookie` header value. */
export async function loginCookie(app: Express, email: string, password = TEST_PASSWORD): Promise<string> {
  const res = await request(app).post("/api/v1/auth/login").send({ email, password });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  const setCookie = res.headers["set-cookie"] as unknown as string[];
  return setCookie.map((c) => c.split(";")[0]).join("; ");
}

export async function signedIn(app: Express, o: TestUserOptions = {}) {
  const user = await createUser(o);
  return { user, cookie: await loginCookie(app, user.email) };
}
```

- [ ] **Step 16: Write the integration test `server/test/integration/auth.test.ts`**

```ts
import { AuthResponse } from "@pothole/shared";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { makeApp } from "../helpers/app";
import { createUser, signedIn, TEST_PASSWORD } from "../helpers/auth";
import { prisma } from "../helpers/db";

const setCookies = (res: request.Response) => (res.headers["set-cookie"] as unknown as string[] | undefined) ?? [];

describe("POST /api/v1/auth/login", () => {
  it("signs in case-insensitively and sets an httpOnly SameSite=Lax 8 h cookie", async () => {
    const { app } = await makeApp();
    const user = await createUser({ email: "aisyah@test.my", name: "Aisyah" });
    const res = await request(app).post("/api/v1/auth/login").send({ email: "AISYAH@test.my", password: TEST_PASSWORD });
    expect(res.status).toBe(200);
    expect(AuthResponse.parse(res.body).user).toMatchObject({ id: user.id, name: "Aisyah", role: "ADMIN" });
    expect(res.body.user.passwordHash).toBeUndefined();
    const cookie = setCookies(res)[0]!;
    expect(cookie).toMatch(/^pothole_session=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Max-Age=28800/);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).not.toMatch(/Secure/);
  });

  it("marks the cookie Secure when configured", async () => {
    const { app } = await makeApp({ cookieSecure: true });
    const user = await createUser();
    const res = await request(app).post("/api/v1/auth/login").send({ email: user.email, password: TEST_PASSWORD });
    expect(setCookies(res)[0]).toMatch(/Secure/);
  });

  it("answers 401 for a wrong password, an unknown email or a deactivated user", async () => {
    const { app } = await makeApp();
    const user = await createUser();
    const inactive = await createUser({ active: false });
    for (const body of [
      { email: user.email, password: "wrong-password" },
      { email: "nobody@test.my", password: TEST_PASSWORD },
      { email: inactive.email, password: TEST_PASSWORD },
    ]) {
      const res = await request(app).post("/api/v1/auth/login").send(body);
      expect(res.status).toBe(401);
      expect(res.body.error).toMatchObject({ code: "UNAUTHENTICATED", message: "Wrong email or password" });
      expect(setCookies(res)).toEqual([]);
    }
  });

  it("validates the body", async () => {
    const { app } = await makeApp();
    const res = await request(app).post("/api/v1/auth/login").send({ email: "nope" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(Object.keys(res.body.error.fields)).toEqual(expect.arrayContaining(["email", "password"]));
  });

  it("allows 5 attempts per minute per IP, then answers 429", async () => {
    const { app } = await makeApp({ loginRateLimitPerMin: 5 });
    const attempt = () => request(app).post("/api/v1/auth/login").send({ email: "x@test.my", password: "bad-password" });
    for (let i = 0; i < 5; i++) expect((await attempt()).status).toBe(401);
    const res = await attempt();
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe("RATE_LIMITED");
  });
});

describe("GET /api/v1/auth/me", () => {
  it("returns the signed-in user", async () => {
    const { app } = await makeApp();
    const { user, cookie } = await signedIn(app, { role: "CREW" });
    const res = await request(app).get("/api/v1/auth/me").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(AuthResponse.parse(res.body).user).toMatchObject({ id: user.id, role: "CREW" });
  });

  it("answers 401 without a cookie or with a tampered one", async () => {
    const { app } = await makeApp();
    const { cookie } = await signedIn(app);
    expect((await request(app).get("/api/v1/auth/me")).status).toBe(401);
    const res = await request(app).get("/api/v1/auth/me").set("Cookie", `${cookie}x`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("answers 401 as soon as the user is deactivated", async () => {
    const { app } = await makeApp();
    const { user, cookie } = await signedIn(app);
    await prisma.user.update({ where: { id: user.id }, data: { active: false } });
    expect((await request(app).get("/api/v1/auth/me").set("Cookie", cookie)).status).toBe(401);
  });
});

describe("POST /api/v1/auth/logout", () => {
  it("clears the session cookie with 204", async () => {
    const { app } = await makeApp();
    const { cookie } = await signedIn(app);
    const res = await request(app).post("/api/v1/auth/logout").set("Cookie", cookie);
    expect(res.status).toBe(204);
    expect(setCookies(res)[0]).toMatch(/^pothole_session=;.*Expires=Thu, 01 Jan 1970/);
  });
});
```

- [ ] **Step 17: Run the whole server suite and type-check**

Run: `npm test -w @pothole/server && npm run typecheck -w @pothole/server`
Expected: all tests PASS (Plan 1 tests unchanged + 9 auth tests + 5 unit tests); tsc exits 0.

- [ ] **Step 18: Commit**

```bash
git add server/src server/test server/.env.example
git commit -m "feat(server): add cookie sessions, login rate limit and auth endpoints"
```

---

### Task 6: User service and `user:create` CLI (first ADMIN)

**Files:**
- Create: `server/src/portal/users.ts`, `server/scripts/create-user.ts`
- Modify: `server/package.json` (script)
- Test: `server/test/integration/create-user-cli.test.ts`

`createUser` is shared by the CLI and `POST /users` (Task 14). The CLI never prints the password: it comes from `NEW_USER_PASSWORD`, from piped stdin (first line), or from a hidden prompt when run in a real terminal.

- [ ] **Step 1: Write the failing test `server/test/integration/create-user-cli.test.ts`**

```ts
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import bcrypt from "bcrypt";
import { describe, expect, it } from "vitest";
import { prisma } from "../helpers/db";
import { TEST_DATABASE_URL } from "../test-env";

const serverDir = fileURLToPath(new URL("../..", import.meta.url));
const { NEW_USER_PASSWORD: _ignored, ...baseEnv } = process.env;

function runCli(args: string, opts: { password?: string; stdin?: string } = {}): string {
  return execSync(`npx tsx scripts/create-user.ts ${args}`, {
    cwd: serverDir,
    env: { ...baseEnv, DATABASE_URL: TEST_DATABASE_URL, ...(opts.password ? { NEW_USER_PASSWORD: opts.password } : {}) },
    input: opts.stdin ?? "",
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
  });
}

function cliError(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string };
    return `${e.stdout ?? ""}${e.stderr ?? ""}`;
  }
  throw new Error("expected the CLI to fail");
}

describe("user:create CLI", () => {
  it("creates an ADMIN from NEW_USER_PASSWORD without echoing it", async () => {
    const out = runCli('--email Boss@Test.my --name "Boss" --role ADMIN', { password: "cli-secret-123" });
    expect(out).toMatch(/User created: [0-9a-f-]{36} \(boss@test\.my, ADMIN\)/);
    expect(out).not.toContain("cli-secret-123");
    const user = await prisma.user.findUniqueOrThrow({ where: { email: "boss@test.my" } });
    expect(user.role).toBe("ADMIN");
    expect(user.passwordHash).toMatch(/^\$2b\$12\$/);
    expect(await bcrypt.compare("cli-secret-123", user.passwordHash)).toBe(true);
  });

  it("reads the password from piped stdin", async () => {
    const out = runCli("--email piped@test.my --name Piped", { stdin: "piped-secret-1\n" });
    expect(out).not.toContain("piped-secret-1");
    const user = await prisma.user.findUniqueOrThrow({ where: { email: "piped@test.my" } });
    expect(await bcrypt.compare("piped-secret-1", user.passwordHash)).toBe(true);
  });

  it("rejects a short password and a duplicate email", async () => {
    expect(cliError(() => runCli("--email short@test.my --name S", { password: "short" }))).toMatch(/password:/);
    expect(await prisma.user.count()).toBe(0);
    runCli("--email dup@test.my --name D", { password: "long-enough-1" });
    expect(cliError(() => runCli("--email DUP@test.my --name D", { password: "long-enough-1" }))).toMatch(/Email already in use/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @pothole/server -- create-user-cli`
Expected: FAIL — the CLI exits with `Cannot find module …/scripts/create-user.ts`.

- [ ] **Step 3: Write `server/src/portal/users.ts`**

```ts
import { Prisma, type PrismaClient, type User as DbUser } from "@prisma/client";
import type { CreateUserRequest, UpdateUserRequest } from "@pothole/shared";
import { hashPassword } from "../auth/password";
import { AppError, notFound, validationError } from "../lib/errors";
import type { Actor } from "./actor";

const emailTaken = () => new AppError(409, "CONFLICT", "Email already in use", { email: "Email already in use" });
const unknownZone = () => validationError({ zoneId: "Unknown zone" }, "Unknown zone");

async function zoneExists(prisma: PrismaClient, id: string): Promise<boolean> {
  return (await prisma.zone.count({ where: { id } })) > 0;
}

/** Emails are stored lower-cased, so uniqueness and login are case-insensitive. */
export async function createUser(prisma: PrismaClient, input: CreateUserRequest): Promise<DbUser> {
  const email = input.email.toLowerCase();
  const zoneId = input.zoneId ?? null;
  if (zoneId && !(await zoneExists(prisma, zoneId))) throw unknownZone();
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) throw emailTaken();
  try {
    return await prisma.user.create({
      data: { name: input.name, email, passwordHash: await hashPassword(input.password), role: input.role, zoneId },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw emailTaken();
    throw err;
  }
}

export async function updateUser(prisma: PrismaClient, actor: Actor, id: string, input: UpdateUserRequest): Promise<DbUser> {
  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) throw notFound("User");
  const role = input.role ?? target.role;
  const zoneId = input.zoneId === undefined ? target.zoneId : input.zoneId;
  const active = input.active ?? target.active;
  if (role === "CREW" && !zoneId) throw validationError({ zoneId: "Crew members need a zone" }, "Crew members need a zone");
  if (zoneId && zoneId !== target.zoneId && !(await zoneExists(prisma, zoneId))) throw unknownZone();
  if (target.id === actor.id && (!active || role !== "ADMIN")) {
    throw new AppError(409, "CONFLICT", "You cannot deactivate or demote your own account");
  }
  return prisma.user.update({
    where: { id },
    data: {
      name: input.name,
      role,
      zoneId,
      active,
      ...(input.password ? { passwordHash: await hashPassword(input.password) } : {}),
    },
  });
}
```

- [ ] **Step 4: Write `server/scripts/create-user.ts`**

```ts
import { parseArgs } from "node:util";
import { PrismaClient } from "@prisma/client";
import { CreateUserRequest } from "@pothole/shared";
import { AppError, zodFields } from "../src/lib/errors";
import { createUser } from "../src/portal/users";

const USAGE =
  'Usage: npm run user:create -w @pothole/server -- --email admin@example.my --name "Admin" [--role ADMIN|CREW] [--zone <zoneId>]\n' +
  "Password: NEW_USER_PASSWORD env, first line of piped stdin, or a hidden prompt in a terminal.";

const { values } = parseArgs({
  options: {
    email: { type: "string" },
    name: { type: "string" },
    role: { type: "string", default: "ADMIN" },
    zone: { type: "string" },
  },
});

function promptHidden(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    let password = "";
    const cleanup = () => {
      stdin.off("data", onData);
      stdin.setRawMode?.(false);
      stdin.pause();
      process.stdout.write("\n");
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          cleanup();
          resolve(password);
          return;
        }
        if (ch === "\u0003") {
          cleanup();
          reject(new Error("Cancelled"));
          return;
        }
        password = ch === "\u007f" || ch === "\b" ? password.slice(0, -1) : password + ch;
      }
    };
    process.stdout.write(prompt);
    stdin.setEncoding("utf8");
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

async function readPassword(): Promise<string> {
  if (process.env.NEW_USER_PASSWORD) return process.env.NEW_USER_PASSWORD;
  if (process.stdin.isTTY) return promptHidden("Password (input hidden): ");
  let piped = "";
  for await (const chunk of process.stdin) piped += String(chunk);
  return piped.split(/\r?\n/)[0] ?? "";
}

if (!values.email || !values.name) {
  console.error(USAGE);
  process.exit(1);
}

const parsed = CreateUserRequest.safeParse({
  email: values.email,
  name: values.name,
  role: values.role?.toUpperCase(),
  zoneId: values.zone ?? null,
  password: await readPassword(),
});
if (!parsed.success) {
  // Messages only — never the submitted values.
  for (const [field, message] of Object.entries(zodFields(parsed.error))) console.error(`${field}: ${message}`);
  process.exit(1);
}

const prisma = new PrismaClient();
try {
  const user = await createUser(prisma, parsed.data);
  console.log(`User created: ${user.id} (${user.email}, ${user.role})`);
} catch (err) {
  if (!(err instanceof AppError)) throw err;
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
```

- [ ] **Step 5: Add the npm script** — in `server/package.json` → `"scripts"`, add after `"device:create"`:

```json
"user:create": "tsx --env-file=.env scripts/create-user.ts",
```

- [ ] **Step 6: Run test to verify it passes**

Run: `npm test -w @pothole/server -- create-user-cli`
Expected: PASS (3 tests; ~2 s each because every case starts `tsx`).

- [ ] **Step 7: Create your local first admin (manual)**

In **PowerShell or Windows Terminal** (real TTY → hidden prompt):
```
npm run user:create -w @pothole/server -- --email admin@example.my --name "Admin" --role ADMIN
```
In **Git Bash/mintty** (no TTY for node), pipe the password instead so it is never on screen or in history:
```bash
read -rs PW && printf '%s\n' "$PW" | npm run user:create -w @pothole/server -- --email admin@example.my --name "Admin" --role ADMIN; unset PW
```
Expected: `User created: <uuid> (admin@example.my, ADMIN)`; the password is not shown.

- [ ] **Step 8: Type-check and commit**

Run: `npm run typecheck -w @pothole/server`
Expected: exits 0.

```bash
git add server/src/portal/users.ts server/scripts/create-user.ts server/package.json server/test/integration/create-user-cli.test.ts
git commit -m "feat(server): add user service and user:create CLI"
```

---

### Task 7: Pothole list (filters, sort, pagination, bbox, crew scope)

**Files:**
- Modify: `server/src/portal/serializers.ts` (append), `server/src/http/app.ts`
- Create: `server/src/portal/pothole-queries.ts`, `server/src/http/routes/potholes.ts`, `server/test/helpers/portal.ts`
- Test: `server/test/integration/potholes-list.test.ts`

- [ ] **Step 1: Create the fixtures `server/test/helpers/portal.ts`**

```ts
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { GeoPolygon } from "@pothole/shared";
import { savePhoto } from "../../src/storage/photos";
import { prisma } from "./db";
import { BASE, testJpeg } from "./reports";

const DAY_MS = 86_400_000;
export const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);

/** Closed square ring around a point, GeoJSON [lng, lat] order. */
export function square(lat: number, lng: number, half: number): GeoPolygon {
  const [w, e, s, n] = [lng - half, lng + half, lat - half, lat + half];
  return { type: "Polygon", coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] };
}

export async function createZone(name = "Central", boundary: GeoPolygon = square(BASE.lat, BASE.lng, 0.01)): Promise<string> {
  const id = randomUUID();
  await prisma.$executeRaw`
    INSERT INTO "Zone" (id, name, boundary, "createdAt", "updatedAt")
    VALUES (${id}, ${name}, ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(boundary)}::text), 4326), now(), now())`;
  return id;
}

export async function createPothole(o: Partial<Prisma.PotholeUncheckedCreateInput> = {}) {
  const now = new Date();
  return prisma.pothole.create({
    data: { lat: BASE.lat, lng: BASE.lng, firstReportedAt: now, lastReportedAt: now, reportCount: 1, ...o },
  });
}

/** A report with a real stored photo + thumbnail in `photoDir`. */
export async function createReportFor(
  potholeId: string | null,
  deviceId: string,
  photoDir: string,
  o: Partial<Prisma.ReportUncheckedCreateInput> = {},
) {
  const stored = await savePhoto(photoDir, await testJpeg());
  return prisma.report.create({
    data: {
      clientReportId: randomUUID(),
      deviceId,
      potholeId,
      capturedAt: new Date(),
      lat: BASE.lat,
      lng: BASE.lng,
      trigger: "ACCEL_SPIKE",
      severityScore: 2,
      severityLevel: "MEDIUM",
      ...stored,
      ...o,
    },
  });
}

export async function createNote(potholeId: string, authorId: string, o: Partial<Prisma.NoteUncheckedCreateInput> = {}) {
  return prisma.note.create({ data: { potholeId, authorId, text: "Note", ...o } });
}
```

- [ ] **Step 2: Write the failing test `server/test/integration/potholes-list.test.ts`**

```ts
import { PotholeListResponse } from "@pothole/shared";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createTestDevice, makeApp } from "../helpers/app";
import { createUser, signedIn } from "../helpers/auth";
import { createPothole, createReportFor, createZone, daysAgo } from "../helpers/portal";
import { BASE } from "../helpers/reports";

async function setup() {
  const { app, photoDir } = await makeApp();
  const { cookie } = await signedIn(app);
  const list = (query: Record<string, string> = {}, c = cookie) =>
    request(app).get("/api/v1/potholes").query(query).set("Cookie", c);
  return { app, photoDir, list };
}

const ids = (res: request.Response) => PotholeListResponse.parse(res.body).items.map((p) => p.id);

describe("GET /api/v1/potholes", () => {
  it("requires sign-in", async () => {
    const { app } = await makeApp();
    const res = await request(app).get("/api/v1/potholes");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("lists by priority with contract-shaped summaries", async () => {
    const { photoDir, list } = await setup();
    const zoneId = await createZone("Central");
    const { device } = await createTestDevice();
    const low = await createPothole({ priorityScore: 20, zoneId, address: "Jalan Ampang" });
    const high = await createPothole({ priorityScore: 80 });
    await createReportFor(low.id, device.id, photoDir);

    const res = await list();
    expect(res.status).toBe(200);
    const body = PotholeListResponse.parse(res.body);
    expect(body.items.map((p) => p.id)).toEqual([high.id, low.id]);
    expect(body).toMatchObject({ total: 2, page: 1, pageSize: 25 });
    expect(body.items[1]).toMatchObject({
      zoneName: "Central",
      address: "Jalan Ampang",
      status: "NEW",
      thumbnailUrl: expect.stringMatching(/^\/api\/v1\/photos\/[0-9a-f-]{36}\/thumb$/),
    });
    expect(body.items[0]!.thumbnailUrl).toBeNull();
  });

  it("filters by status, severity, zone, recurring and AI verdict", async () => {
    const { list } = await setup();
    const zoneId = await createZone("Central");
    const a = await createPothole({ status: "VERIFIED", severityLevel: "CRITICAL", zoneId, isRecurring: true, aiVerdict: "NEEDS_REVIEW" });
    const b = await createPothole({ status: "NEW", severityLevel: "LOW" });
    expect(ids(await list({ status: "VERIFIED" }))).toEqual([a.id]);
    expect(ids(await list({ severity: "LOW" }))).toEqual([b.id]);
    expect(ids(await list({ zoneId }))).toEqual([a.id]);
    expect(ids(await list({ recurring: "true" }))).toEqual([a.id]);
    expect(ids(await list({ recurring: "false" }))).toEqual([b.id]);
    expect(ids(await list({ aiVerdict: "NEEDS_REVIEW" }))).toEqual([a.id]);
  });

  it("filters by day range, text search and bounding box", async () => {
    const { list } = await setup();
    const zoneId = await createZone("Bukit Bintang");
    const old = await createPothole({ firstReportedAt: new Date("2026-11-01T10:00:00Z"), address: "Jalan Tun Razak" });
    const mid = await createPothole({ firstReportedAt: new Date("2026-11-10T23:30:00Z"), zoneId });
    const far = await createPothole({ lat: 5.4, lng: 100.3 }); // Penang
    expect(ids(await list({ from: "2026-11-10", to: "2026-11-10" }))).toEqual([mid.id]);
    expect(ids(await list({ to: "2026-11-05" }))).toEqual([old.id]);
    expect(ids(await list({ q: "tun razak" }))).toEqual([old.id]);
    expect(ids(await list({ q: "bintang" }))).toEqual([mid.id]);
    expect(ids(await list({ q: far.id.slice(0, 8) }))).toEqual([far.id]);
    const bbox = `${BASE.lng - 0.01},${BASE.lat - 0.01},${BASE.lng + 0.01},${BASE.lat + 0.01}`;
    expect(new Set(ids(await list({ bbox })))).toEqual(new Set([old.id, mid.id]));
  });

  it("sorts newest/oldest and paginates", async () => {
    const { list } = await setup();
    const first = await createPothole({ firstReportedAt: daysAgo(3), lastReportedAt: daysAgo(2) });
    const second = await createPothole({ firstReportedAt: daysAgo(2), lastReportedAt: daysAgo(1) });
    const third = await createPothole({ firstReportedAt: daysAgo(1), lastReportedAt: daysAgo(0) });
    expect(ids(await list({ sort: "newest" }))).toEqual([third.id, second.id, first.id]);
    expect(ids(await list({ sort: "oldest" }))).toEqual([first.id, second.id, third.id]);
    const page2 = PotholeListResponse.parse((await list({ sort: "oldest", page: "2", pageSize: "2" })).body);
    expect(page2).toMatchObject({ total: 3, page: 2, pageSize: 2 });
    expect(page2.items.map((p) => p.id)).toEqual([third.id]);
  });

  it("rejects an invalid query with 400 and per-field messages", async () => {
    const { list } = await setup();
    const res = await list({ pageSize: "1000", status: "BOGUS" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(Object.keys(res.body.error.fields)).toEqual(expect.arrayContaining(["pageSize", "status"]));
  });

  it("shows a crew member only their own assignments, whatever the filters", async () => {
    const { app, list } = await setup();
    const zoneId = await createZone();
    const crewA = await signedIn(app, { role: "CREW", zoneId });
    const crewB = await createUser({ role: "CREW", zoneId });
    const mine = await createPothole({ status: "ASSIGNED", assignedToId: crewA.user.id });
    await createPothole({ status: "ASSIGNED", assignedToId: crewB.id });
    await createPothole({ status: "NEW" });
    const res = await list({}, crewA.cookie);
    expect(ids(res)).toEqual([mine.id]);
    expect(PotholeListResponse.parse(res.body).total).toBe(1);
    expect(ids(await list({ status: "ASSIGNED", pageSize: "500" }, crewA.cookie))).toEqual([mine.id]);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npm test -w @pothole/server -- potholes-list`
Expected: FAIL — the first test gets `404` (route not mounted) instead of `401`.

- [ ] **Step 4: Append pothole summary serialization to `server/src/portal/serializers.ts`**

Change the first import line to:
```ts
import type { Pothole, Prisma, User as DbUser } from "@prisma/client";
import type { PotholeSummary, User } from "@pothole/shared";
```
(replacing the two existing import lines), then append:

```ts
export const photoUrl = (id: string): string => `/api/v1/photos/${id}`;
export const thumbUrl = (id: string): string => `/api/v1/photos/${id}/thumb`;

/** Relations every PotholeSummary needs; the newest non-suppressed report supplies the thumbnail. */
export const summaryInclude = {
  zone: { select: { name: true } },
  assignedTo: { select: { name: true } },
  reports: { where: { suppressed: false }, orderBy: { capturedAt: "desc" }, take: 1, select: { id: true } },
} satisfies Prisma.PotholeInclude;

/** Any pothole row loaded with (at least) `summaryInclude`. `reports` is newest first; only `id` is used. */
export type PotholeForSummary = Pothole & {
  zone: { name: string } | null;
  assignedTo: { name: string } | null;
  reports: { id: string }[];
};

export function toPotholeSummary(p: PotholeForSummary): PotholeSummary {
  const latest = p.reports[0];
  return {
    id: p.id,
    lat: p.lat,
    lng: p.lng,
    zoneId: p.zoneId,
    zoneName: p.zone?.name ?? null,
    address: p.address,
    status: p.status,
    rejectionReason: p.rejectionReason,
    severityLevel: p.severityLevel,
    lengthCm: p.lengthCm,
    widthCm: p.widthCm,
    depthCm: p.depthCm,
    areaCm2: p.areaCm2,
    reportCount: p.reportCount,
    priorityScore: p.priorityScore,
    aiVerdict: p.aiVerdict,
    assignedToId: p.assignedToId,
    assignedToName: p.assignedTo?.name ?? null,
    previousPotholeId: p.previousPotholeId,
    isRecurring: p.isRecurring,
    thumbnailUrl: latest ? thumbUrl(latest.id) : null,
    firstReportedAt: iso(p.firstReportedAt),
    lastReportedAt: iso(p.lastReportedAt),
    verifiedAt: isoOrNull(p.verifiedAt),
    assignedAt: isoOrNull(p.assignedAt),
    fixedAt: isoOrNull(p.fixedAt),
  };
}
```

- [ ] **Step 5: Create `server/src/portal/pothole-queries.ts`**

```ts
import type { Prisma, PrismaClient } from "@prisma/client";
import type { PotholeListQuery, PotholeListResponse } from "@pothole/shared";
import { notFound } from "../lib/errors";
import type { Actor } from "./actor";
import { summaryInclude, toPotholeSummary } from "./serializers";

const DAY_MS = 86_400_000;

/** Spec §10: crew only ever reach potholes assigned to them — enforced in every query's WHERE. */
export function visibleTo(actor: Actor): Prisma.PotholeWhereInput {
  return actor.role === "ADMIN" ? {} : { assignedToId: actor.id };
}

/** 404 when missing or not visible to the actor (contract: crew get NOT_FOUND, not FORBIDDEN). */
export async function findVisiblePothole(db: Pick<PrismaClient, "pothole">, actor: Actor, id: string) {
  const pothole = await db.pothole.findFirst({ where: { id, ...visibleTo(actor) } });
  if (!pothole) throw notFound("Pothole");
  return pothole;
}

const ORDER = {
  priority: [{ priorityScore: "desc" }, { id: "asc" }],
  newest: [{ lastReportedAt: "desc" }, { id: "asc" }],
  oldest: [{ firstReportedAt: "asc" }, { id: "asc" }],
} satisfies Record<PotholeListQuery["sort"], Prisma.PotholeOrderByWithRelationInput[]>;

function filters(q: PotholeListQuery): Prisma.PotholeWhereInput[] {
  const and: Prisma.PotholeWhereInput[] = [];
  if (q.status) and.push({ status: q.status });
  if (q.severity) and.push({ severityLevel: q.severity });
  if (q.zoneId) and.push({ zoneId: q.zoneId });
  if (q.aiVerdict) and.push({ aiVerdict: q.aiVerdict });
  if (q.recurring !== undefined) and.push({ isRecurring: q.recurring });
  // Inclusive UTC day range on firstReportedAt (same rule as the Plan 5a mock).
  if (q.from) and.push({ firstReportedAt: { gte: new Date(`${q.from}T00:00:00.000Z`) } });
  if (q.to) and.push({ firstReportedAt: { lt: new Date(Date.parse(`${q.to}T00:00:00.000Z`) + DAY_MS) } });
  if (q.q) {
    and.push({
      OR: [
        { id: { startsWith: q.q.toLowerCase() } },
        { address: { contains: q.q, mode: "insensitive" } },
        { zone: { name: { contains: q.q, mode: "insensitive" } } },
      ],
    });
  }
  if (q.bbox) {
    const [minLng, minLat, maxLng, maxLat] = q.bbox.split(",").map(Number) as [number, number, number, number];
    and.push({ lng: { gte: minLng, lte: maxLng }, lat: { gte: minLat, lte: maxLat } });
  }
  return and;
}

export async function listPotholes(prisma: PrismaClient, actor: Actor, q: PotholeListQuery): Promise<PotholeListResponse> {
  const where: Prisma.PotholeWhereInput = { AND: [visibleTo(actor), ...filters(q)] };
  const [total, rows] = await Promise.all([
    prisma.pothole.count({ where }),
    prisma.pothole.findMany({
      where,
      include: summaryInclude,
      orderBy: ORDER[q.sort],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  return { items: rows.map(toPotholeSummary), total, page: q.page, pageSize: q.pageSize };
}
```

- [ ] **Step 6: Create `server/src/http/routes/potholes.ts`**

```ts
import { PotholeListQuery } from "@pothole/shared";
import { Router } from "express";
import { listPotholes } from "../../portal/pothole-queries";
import type { AppDeps } from "../app";
import { currentUser, requireAuth } from "../user-auth";
import { parseOr400 } from "../validate";

export function potholesRouter(deps: AppDeps): Router {
  const router = Router();
  router.use(requireAuth(deps));

  router.get("/", async (req, res) => {
    const query = parseOr400(PotholeListQuery, req.query);
    res.json(await listPotholes(deps.prisma, currentUser(res), query));
  });

  return router;
}
```

Later tasks add routes directly above `return router;` and extend the imports.

- [ ] **Step 7: Mount it in `server/src/http/app.ts`**

Add `import { potholesRouter } from "./routes/potholes";` to the imports and, directly above `app.use("/api", (_req, res) => {`:
```ts
  app.use("/api/v1/potholes", potholesRouter(deps));
```

- [ ] **Step 8: Run test to verify it passes**

Run: `npm test -w @pothole/server -- potholes-list`
Expected: PASS (7 tests).

- [ ] **Step 9: Type-check and commit**

Run: `npm run typecheck -w @pothole/server`
Expected: exits 0.

```bash
git add server/src server/test
git commit -m "feat(server): add pothole list with filters, sort, paging and crew scope"
```

---

### Task 8: Pothole detail, AI lookup and audit list

**Files:**
- Modify: `server/src/portal/serializers.ts`, `server/src/portal/pothole-queries.ts`, `server/src/http/routes/potholes.ts`
- Create: `server/src/portal/ai-lookup.ts`
- Test: `server/test/integration/pothole-detail.test.ts`

Coupling to Plan 2 is one read-only function: `loadAiAnalyses` checks `to_regclass('public."AiAnalysis"')` and, only if the table exists, reads the spec §3 columns by report id. Until then every report has `ai: null`. Plan 2 needs no change here as long as it keeps the spec's table/column names.

- [ ] **Step 1: Write the failing test `server/test/integration/pothole-detail.test.ts`**

```ts
import { randomUUID } from "node:crypto";
import { AuditListResponse, PotholeDetail } from "@pothole/shared";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createTestDevice, makeApp } from "../helpers/app";
import { createUser, signedIn } from "../helpers/auth";
import { prisma } from "../helpers/db";
import { createNote, createPothole, createReportFor, createZone, daysAgo } from "../helpers/portal";

describe("GET /api/v1/potholes/:id", () => {
  it("returns reports newest first, notes oldest first and the measurement source", async () => {
    const { app, photoDir } = await makeApp();
    const { user: admin, cookie } = await signedIn(app, { name: "Aisyah" });
    const { device } = await createTestDevice({ name: "Car 7" });
    const pothole = await createPothole({
      lengthCm: 40, widthCm: 25, depthCm: 5, areaCm2: 1000, measurementConfidence: 0.8, reportCount: 2,
    });
    const older = await createReportFor(pothole.id, device.id, photoDir, {
      capturedAt: daysAgo(1), lengthCm: 40, widthCm: 25, depthCm: 5, areaCm2: 1000,
      measurementMethod: "ULTRASONIC", measurementConfidence: 0.8,
    });
    const newer = await createReportFor(pothole.id, device.id, photoDir, { capturedAt: new Date() });
    const n1 = await createNote(pothole.id, admin.id, { text: "First", createdAt: daysAgo(1) });
    const n2 = await createNote(pothole.id, admin.id, { text: "Second", photoPath: "ab/x.jpg", thumbPath: "ab/x_thumb.jpg" });

    const res = await request(app).get(`/api/v1/potholes/${pothole.id}`).set("Cookie", cookie);
    expect(res.status).toBe(200);
    const detail = PotholeDetail.parse(res.body);
    expect(detail.reports.map((r) => r.id)).toEqual([newer.id, older.id]);
    expect(detail.reports[0]).toMatchObject({
      deviceName: "Car 7",
      photoUrl: `/api/v1/photos/${newer.id}`,
      thumbUrl: `/api/v1/photos/${newer.id}/thumb`,
      ai: null,
    });
    expect(detail).toMatchObject({
      measurementMethod: "ULTRASONIC",
      measurementConfidence: 0.8,
      thumbnailUrl: `/api/v1/photos/${newer.id}/thumb`,
    });
    expect(detail.notes).toEqual([
      { id: n1.id, authorId: admin.id, authorName: "Aisyah", text: "First", photoUrl: null, createdAt: n1.createdAt.toISOString() },
      { id: n2.id, authorId: admin.id, authorName: "Aisyah", text: "Second", photoUrl: `/api/v1/photos/${n2.id}`, createdAt: n2.createdAt.toISOString() },
    ]);
  });

  it("has no measurement source when the pothole has no measurements", async () => {
    const { app } = await makeApp();
    const { cookie } = await signedIn(app);
    const pothole = await createPothole();
    const detail = PotholeDetail.parse((await request(app).get(`/api/v1/potholes/${pothole.id}`).set("Cookie", cookie)).body);
    expect(detail).toMatchObject({ measurementMethod: null, measurementConfidence: null, reports: [], notes: [] });
  });

  it("answers 404 for unknown and malformed ids", async () => {
    const { app } = await makeApp();
    const { cookie } = await signedIn(app);
    for (const id of [randomUUID(), "not-a-uuid"]) {
      const res = await request(app).get(`/api/v1/potholes/${id}`).set("Cookie", cookie);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("NOT_FOUND");
    }
  });

  it("answers 404 to crew for someone else's pothole and 200 for their own", async () => {
    const { app } = await makeApp();
    const zoneId = await createZone();
    const crew = await signedIn(app, { role: "CREW", zoneId });
    const other = await createUser({ role: "CREW", zoneId });
    const mine = await createPothole({ status: "ASSIGNED", assignedToId: crew.user.id, zoneId });
    const theirs = await createPothole({ status: "ASSIGNED", assignedToId: other.id, zoneId });
    expect((await request(app).get(`/api/v1/potholes/${mine.id}`).set("Cookie", crew.cookie)).status).toBe(200);
    expect((await request(app).get(`/api/v1/potholes/${theirs.id}`).set("Cookie", crew.cookie)).status).toBe(404);
  });
});

describe("GET /api/v1/potholes/:id/audit", () => {
  it("lists events newest first with actor names", async () => {
    const { app } = await makeApp();
    const { user: admin, cookie } = await signedIn(app, { name: "Aisyah" });
    const { device } = await createTestDevice({ name: "Car 7" });
    const { id: potholeId } = await createPothole();
    await prisma.auditEvent.create({
      data: { potholeId, actorType: "DEVICE", actorId: device.id, action: "CREATED", newValue: { reportId: "r1" }, createdAt: daysAgo(1) },
    });
    await prisma.auditEvent.create({
      data: { potholeId, actorType: "USER", actorId: admin.id, action: "STATUS_CHANGED", oldValue: { status: "NEW" }, newValue: { status: "VERIFIED" } },
    });
    await prisma.auditEvent.create({ data: { potholeId, actorType: "SYSTEM", action: "AI_ANALYZED", createdAt: daysAgo(2) } });

    const res = await request(app).get(`/api/v1/potholes/${potholeId}/audit`).set("Cookie", cookie);
    expect(res.status).toBe(200);
    const { items } = AuditListResponse.parse(res.body);
    expect(items.map((e) => e.action)).toEqual(["STATUS_CHANGED", "CREATED", "AI_ANALYZED"]);
    expect(items[0]).toMatchObject({ actorType: "USER", actorName: "Aisyah", oldValue: { status: "NEW" }, newValue: { status: "VERIFIED" } });
    expect(items[1]).toMatchObject({ actorType: "DEVICE", actorName: "Car 7" });
    expect(items[2]).toMatchObject({ actorType: "SYSTEM", actorId: null, actorName: null, oldValue: null, newValue: null });
  });

  it("answers 404 to crew who are not assigned", async () => {
    const { app } = await makeApp();
    const zoneId = await createZone();
    const crew = await signedIn(app, { role: "CREW", zoneId });
    const pothole = await createPothole();
    expect((await request(app).get(`/api/v1/potholes/${pothole.id}/audit`).set("Cookie", crew.cookie)).status).toBe(404);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @pothole/server -- pothole-detail`
Expected: FAIL — `GET /api/v1/potholes/:id` answers `404 Route not found` for the existing pothole.

- [ ] **Step 3: Create `server/src/portal/ai-lookup.ts`**

```ts
import { Prisma, type PrismaClient } from "@prisma/client";
import type { AiAnalysis } from "@pothole/shared";

interface AiRow {
  reportId: string;
  status: AiAnalysis["status"];
  provider: string;
  model: string;
  isPothole: boolean | null;
  confidence: number | null;
  damageType: AiAnalysis["damageType"];
  visualSeverity: AiAnalysis["visualSeverity"];
  photoQuality: AiAnalysis["photoQuality"];
  description: string | null;
  analyzedAt: Date | null;
}

/**
 * AI results per report id. The "AiAnalysis" table belongs to Plan 2 (spec §3); until it exists
 * this returns an empty map and every report serializes with `ai: null`.
 */
export async function loadAiAnalyses(prisma: PrismaClient, reportIds: string[]): Promise<Map<string, AiAnalysis>> {
  const result = new Map<string, AiAnalysis>();
  if (reportIds.length === 0) return result;
  const [table] = await prisma.$queryRaw<{ present: boolean }[]>`
    SELECT to_regclass('public."AiAnalysis"') IS NOT NULL AS present`;
  if (!table?.present) return result;

  const rows = await prisma.$queryRaw<AiRow[]>`
    SELECT "reportId", status::text AS status, provider, model, "isPothole", confidence,
           "damageType"::text AS "damageType", "visualSeverity"::text AS "visualSeverity",
           "photoQuality"::text AS "photoQuality", description, "analyzedAt"
    FROM "AiAnalysis"
    WHERE "reportId" IN (${Prisma.join(reportIds)})`;
  for (const r of rows) {
    result.set(r.reportId, {
      status: r.status,
      provider: r.provider,
      model: r.model,
      isPothole: r.isPothole,
      confidence: r.confidence,
      damageType: r.damageType,
      visualSeverity: r.visualSeverity,
      photoQuality: r.photoQuality,
      description: r.description,
      analyzedAt: r.analyzedAt ? r.analyzedAt.toISOString() : null,
    });
  }
  return result;
}
```

- [ ] **Step 4: Append report/note serialization to `server/src/portal/serializers.ts`**

Replace the two import lines at the top with:
```ts
import type { Note as DbNote, Pothole, Prisma, Report as DbReport, User as DbUser } from "@prisma/client";
import type { AiAnalysis, Note, PotholeSummary, Report, User } from "@pothole/shared";
```
then append:

```ts
export type ReportWithDevice = DbReport & { device: { name: string } };
export type NoteWithAuthor = DbNote & { author: { name: string } };

export function toReport(r: ReportWithDevice, ai: AiAnalysis | null): Report {
  return {
    id: r.id,
    clientReportId: r.clientReportId,
    deviceId: r.deviceId,
    deviceName: r.device.name,
    capturedAt: iso(r.capturedAt),
    receivedAt: iso(r.receivedAt),
    lat: r.lat,
    lng: r.lng,
    gpsAccuracyM: r.gpsAccuracyM,
    headingDeg: r.headingDeg,
    speedKmh: r.speedKmh,
    lowConfidenceLocation: r.lowConfidenceLocation,
    trigger: r.trigger,
    peakG: r.peakG,
    severityScore: r.severityScore,
    severityLevel: r.severityLevel,
    lengthCm: r.lengthCm,
    widthCm: r.widthCm,
    depthCm: r.depthCm,
    areaCm2: r.areaCm2,
    measurementMethod: r.measurementMethod,
    measurementConfidence: r.measurementConfidence,
    photoUrl: photoUrl(r.id),
    thumbUrl: thumbUrl(r.id),
    ai,
  };
}

export function toNote(n: NoteWithAuthor): Note {
  return {
    id: n.id,
    authorId: n.authorId,
    authorName: n.author.name,
    text: n.text,
    photoUrl: n.photoPath ? photoUrl(n.id) : null,
    createdAt: iso(n.createdAt),
  };
}
```

- [ ] **Step 5: Append detail and audit queries to `server/src/portal/pothole-queries.ts`**

Replace the import block at the top with:
```ts
import type { Prisma, PrismaClient } from "@prisma/client";
import type { AuditEvent, PotholeDetail, PotholeListQuery, PotholeListResponse } from "@pothole/shared";
import { notFound } from "../lib/errors";
import type { Actor } from "./actor";
import { loadAiAnalyses } from "./ai-lookup";
import { iso, summaryInclude, toNote, toPotholeSummary, toReport, type ReportWithDevice } from "./serializers";
```
then append:

```ts
const hasMeasurement = (r: ReportWithDevice) => r.lengthCm != null || r.widthCm != null || r.depthCm != null;

/**
 * The report whose measurements the pothole adopted: grouping (Plan 1) stores the adopting report's
 * confidence (missing confidence counts as 0) and only replaces it with a strictly higher one,
 * so it is the oldest measured report with exactly that score.
 */
function measurementSource(reportsNewestFirst: ReportWithDevice[], confidence: number | null) {
  if (confidence === null) return undefined;
  return [...reportsNewestFirst].reverse().find((r) => hasMeasurement(r) && (r.measurementConfidence ?? 0) === confidence);
}

export async function getPotholeDetail(prisma: PrismaClient, actor: Actor, id: string): Promise<PotholeDetail> {
  const p = await prisma.pothole.findFirst({
    where: { id, ...visibleTo(actor) },
    include: {
      ...summaryInclude,
      reports: { where: { suppressed: false }, orderBy: { capturedAt: "desc" }, include: { device: { select: { name: true } } } },
      notes: { orderBy: { createdAt: "asc" }, include: { author: { select: { name: true } } } },
    },
  });
  if (!p) throw notFound("Pothole");
  const ai = await loadAiAnalyses(prisma, p.reports.map((r) => r.id));
  const source = measurementSource(p.reports, p.measurementConfidence);
  return {
    ...toPotholeSummary(p),
    measurementMethod: source?.measurementMethod ?? null,
    measurementConfidence: source?.measurementConfidence ?? null,
    reports: p.reports.map((r) => toReport(r, ai.get(r.id) ?? null)),
    notes: p.notes.map(toNote),
  };
}

export async function listAudit(prisma: PrismaClient, actor: Actor, potholeId: string): Promise<AuditEvent[]> {
  await findVisiblePothole(prisma, actor, potholeId);
  const events = await prisma.auditEvent.findMany({
    where: { potholeId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  const actorIds = (type: "USER" | "DEVICE") => [
    ...new Set(events.flatMap((e) => (e.actorType === type && e.actorId ? [e.actorId] : []))),
  ];
  const [users, devices] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: actorIds("USER") } }, select: { id: true, name: true } }),
    prisma.device.findMany({ where: { id: { in: actorIds("DEVICE") } }, select: { id: true, name: true } }),
  ]);
  const names = new Map([...users, ...devices].map((x) => [x.id, x.name]));
  return events.map((e) => ({
    id: e.id,
    actorType: e.actorType,
    actorId: e.actorId,
    actorName: e.actorId ? (names.get(e.actorId) ?? null) : null,
    action: e.action,
    oldValue: e.oldValue ?? null,
    newValue: e.newValue ?? null,
    createdAt: iso(e.createdAt),
  }));
}
```

- [ ] **Step 6: Add the routes to `server/src/http/routes/potholes.ts`**

Change the imports to:
```ts
import { PotholeListQuery, type AuditListResponse } from "@pothole/shared";
import { Router } from "express";
import { getPotholeDetail, listAudit, listPotholes } from "../../portal/pothole-queries";
import type { AppDeps } from "../app";
import { currentUser, requireAuth } from "../user-auth";
import { parseId, parseOr400 } from "../validate";
```
and add directly above `return router;`:
```ts
  router.get("/:id", async (req, res) => {
    const id = parseId(req.params.id, "Pothole");
    res.json(await getPotholeDetail(deps.prisma, currentUser(res), id));
  });

  router.get("/:id/audit", async (req, res) => {
    const id = parseId(req.params.id, "Pothole");
    res.json({ items: await listAudit(deps.prisma, currentUser(res), id) } satisfies AuditListResponse);
  });
```

- [ ] **Step 7: Run test to verify it passes**

Run: `npm test -w @pothole/server -- pothole-detail`
Expected: PASS (6 tests).

- [ ] **Step 8: Type-check and commit**

Run: `npm run typecheck -w @pothole/server`
Expected: exits 0.

```bash
git add server/src server/test
git commit -m "feat(server): add pothole detail with reports, notes, AI lookup and audit list"
```

---

### Task 9: Transition and bulk-transition endpoints

**Files:**
- Create: `server/src/portal/transition-pothole.ts`
- Modify: `server/src/http/routes/potholes.ts`
- Test: `server/test/integration/transitions.test.ts`

Order of checks (matches the Plan 5a mock): visibility (404) → rule table (403 if the move exists for ADMIN only, else 409 `INVALID_TRANSITION`) → assignee checks (400 / 409 `CREW_NOT_IN_ZONE`) → proof photo (409 `PROOF_PHOTO_REQUIRED`). The pothole row is locked `FOR UPDATE` — the same lock Plan 1's `mergeIntoPothole` takes — so a status change and a report merge never interleave.

- [ ] **Step 1: Write the failing test `server/test/integration/transitions.test.ts`**

```ts
import { randomUUID } from "node:crypto";
import { BulkTransitionResponse, PotholeStatus, PotholeSummary, type TransitionRequest } from "@pothole/shared";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { transitionExists } from "../../src/domain/transitions";
import type { BusMessage } from "../../src/events/bus";
import { makeApp } from "../helpers/app";
import { createUser, signedIn } from "../helpers/auth";
import { prisma } from "../helpers/db";
import { createNote, createPothole, createZone, daysAgo, square } from "../helpers/portal";

async function setup() {
  const { app, events } = await makeApp();
  const zoneId = await createZone();
  const admin = await signedIn(app, { name: "Aisyah" });
  const crew = await signedIn(app, { role: "CREW", zoneId, name: "Ahmad" });
  const post = (id: string, body: object, cookie = admin.cookie) =>
    request(app).post(`/api/v1/potholes/${id}/transition`).set("Cookie", cookie).send(body);
  const bulk = (body: object, cookie = admin.cookie) =>
    request(app).post("/api/v1/potholes/bulk-transition").set("Cookie", cookie).send(body);
  return { events, zoneId, admin, crew, post, bulk };
}

const bodyFor = (to: PotholeStatus, crewId: string): TransitionRequest => ({
  to,
  ...(to === "ASSIGNED" ? { assignedToId: crewId } : {}),
  ...(to === "REJECTED" ? { rejectionReason: "OTHER" as const } : {}),
});

const pairs = PotholeStatus.options.flatMap((from) => PotholeStatus.options.map((to) => [from, to] as const));

describe("transition matrix (ADMIN, spec §4.5)", () => {
  it.each(pairs)("%s → %s", async (from, to) => {
    const { admin, crew, zoneId, post } = await setup();
    const assigned = ["ASSIGNED", "IN_REPAIR", "FIXED"].includes(from);
    const p = await createPothole({ status: from, zoneId, firstReportedAt: daysAgo(1), assignedToId: assigned ? crew.user.id : null });
    if (to === "FIXED") await createNote(p.id, admin.user.id, { photoPath: "ab/proof.jpg" });
    const res = await post(p.id, bodyFor(to, crew.user.id));
    if (transitionExists(from, to)) {
      expect(res.status).toBe(200);
      expect(PotholeSummary.parse(res.body).status).toBe(to);
    } else {
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe("INVALID_TRANSITION");
    }
  });
});

describe("POST /api/v1/potholes/:id/transition", () => {
  it("verifies, sets verifiedAt and writes an audit event", async () => {
    const { admin, zoneId, post } = await setup();
    const p = await createPothole({ zoneId });
    const res = await post(p.id, { to: "VERIFIED" });
    expect(PotholeSummary.parse(res.body)).toMatchObject({ status: "VERIFIED", verifiedAt: expect.any(String) });
    const audit = await prisma.auditEvent.findFirstOrThrow({ where: { potholeId: p.id } });
    expect(audit).toMatchObject({
      actorType: "USER", actorId: admin.user.id, action: "STATUS_CHANGED",
      oldValue: { status: "NEW" }, newValue: { status: "VERIFIED" },
    });
  });

  it("assigns only an active crew member who covers the pothole's zone", async () => {
    const { admin, crew, zoneId, post } = await setup();
    const p = await createPothole({ status: "VERIFIED", zoneId });
    const north = await createZone("North", square(4, 101, 0.01));
    const outsider = await createUser({ role: "CREW", zoneId: north });
    const inactive = await createUser({ role: "CREW", zoneId, active: false });

    const wrongZone = await post(p.id, { to: "ASSIGNED", assignedToId: outsider.id });
    expect(wrongZone.status).toBe(409);
    expect(wrongZone.body.error.code).toBe("CREW_NOT_IN_ZONE");
    for (const assignedToId of [inactive.id, admin.user.id, randomUUID()]) {
      const res = await post(p.id, { to: "ASSIGNED", assignedToId });
      expect(res.status).toBe(400);
      expect(res.body.error.fields).toHaveProperty("assignedToId");
    }
    expect((await post(p.id, { to: "ASSIGNED" })).body.error.fields).toHaveProperty("assignedToId");

    const ok = await post(p.id, { to: "ASSIGNED", assignedToId: crew.user.id });
    expect(PotholeSummary.parse(ok.body)).toMatchObject({
      status: "ASSIGNED", assignedToId: crew.user.id, assignedToName: "Ahmad", assignedAt: expect.any(String),
    });
    expect(await prisma.auditEvent.count({ where: { potholeId: p.id, action: "ASSIGNED" } })).toBe(1);
  });

  it("refuses to assign a pothole that lies outside every zone", async () => {
    const { crew, post } = await setup();
    const p = await createPothole({ status: "VERIFIED", zoneId: null });
    const res = await post(p.id, { to: "ASSIGNED", assignedToId: crew.user.id });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("CREW_NOT_IN_ZONE");
  });

  it("unassigns back to VERIFIED", async () => {
    const { crew, zoneId, post } = await setup();
    const p = await createPothole({ status: "ASSIGNED", zoneId, assignedToId: crew.user.id, assignedAt: new Date() });
    const res = await post(p.id, { to: "VERIFIED" });
    expect(PotholeSummary.parse(res.body)).toMatchObject({ status: "VERIFIED", assignedToId: null, assignedAt: null });
    expect(await prisma.auditEvent.count({ where: { potholeId: p.id, action: "UNASSIGNED" } })).toBe(1);
  });

  it("requires a rejection reason and stores it", async () => {
    const { zoneId, post } = await setup();
    const p = await createPothole({ zoneId });
    const missing = await post(p.id, { to: "REJECTED" });
    expect(missing.status).toBe(400);
    expect(missing.body.error.fields).toHaveProperty("rejectionReason");
    const res = await post(p.id, { to: "REJECTED", rejectionReason: "SPEED_BUMP" });
    expect(PotholeSummary.parse(res.body)).toMatchObject({ status: "REJECTED", rejectionReason: "SPEED_BUMP" });
  });

  it("reopens and clears workflow fields", async () => {
    const { crew, zoneId, post } = await setup();
    const at = daysAgo(1);
    const p = await createPothole({
      status: "FIXED", zoneId, assignedToId: crew.user.id, verifiedAt: at, assignedAt: at, fixedAt: at,
    });
    const res = await post(p.id, { to: "NEW" });
    expect(PotholeSummary.parse(res.body)).toMatchObject({
      status: "NEW", assignedToId: null, verifiedAt: null, assignedAt: null, fixedAt: null, rejectionReason: null,
    });
    expect(await prisma.auditEvent.count({ where: { potholeId: p.id, action: "REOPENED" } })).toBe(1);
  });

  it("publishes pothole.updated for admins and the affected crew member", async () => {
    const { events, crew, zoneId, post } = await setup();
    const messages: BusMessage[] = [];
    events.subscribe((m) => messages.push(m));
    const p = await createPothole({ status: "ASSIGNED", zoneId, assignedToId: crew.user.id });
    await post(p.id, { to: "VERIFIED" });
    expect(messages).toEqual([
      { event: { type: "pothole.updated", data: { potholeId: p.id, status: "VERIFIED" } }, crewIds: [crew.user.id] },
    ]);
  });
});

describe("crew rules", () => {
  it("lets the assignee start the repair, then requires a photo note added after it started", async () => {
    const { crew, zoneId, post } = await setup();
    const p = await createPothole({ status: "ASSIGNED", zoneId, assignedToId: crew.user.id, firstReportedAt: daysAgo(2) });
    await createNote(p.id, crew.user.id, { photoPath: "ab/before.jpg", createdAt: daysAgo(1) });
    expect((await post(p.id, { to: "IN_REPAIR" }, crew.cookie)).status).toBe(200);

    const blocked = await post(p.id, { to: "FIXED" }, crew.cookie);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe("PROOF_PHOTO_REQUIRED");
    await createNote(p.id, crew.user.id, { text: "Text only" });
    expect((await post(p.id, { to: "FIXED" }, crew.cookie)).body.error.code).toBe("PROOF_PHOTO_REQUIRED");

    await createNote(p.id, crew.user.id, { photoPath: "ab/proof.jpg" });
    const fixed = await post(p.id, { to: "FIXED" }, crew.cookie);
    expect(fixed.status).toBe(200);
    expect(PotholeSummary.parse(fixed.body)).toMatchObject({ status: "FIXED", fixedAt: expect.any(String) });
  });

  it("forbids crew from verifying, rejecting or reopening their own job", async () => {
    const { crew, zoneId, post } = await setup();
    const assigned = await createPothole({ status: "ASSIGNED", zoneId, assignedToId: crew.user.id });
    const inRepair = await createPothole({ status: "IN_REPAIR", zoneId, assignedToId: crew.user.id });
    const fixed = await createPothole({ status: "FIXED", zoneId, assignedToId: crew.user.id });
    const attempts: [string, object][] = [
      [assigned.id, { to: "VERIFIED" }],
      [inRepair.id, { to: "REJECTED", rejectionReason: "OTHER" }],
      [fixed.id, { to: "NEW" }],
    ];
    for (const [id, body] of attempts) {
      const res = await post(id, body, crew.cookie);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("FORBIDDEN");
    }
    expect((await post(assigned.id, { to: "FIXED" }, crew.cookie)).body.error.code).toBe("INVALID_TRANSITION");
  });

  it("answers 404 to crew acting on someone else's job and changes nothing", async () => {
    const { crew, zoneId, post } = await setup();
    const other = await createUser({ role: "CREW", zoneId });
    const p = await createPothole({ status: "ASSIGNED", zoneId, assignedToId: other.id });
    expect((await post(p.id, { to: "IN_REPAIR" }, crew.cookie)).status).toBe(404);
    expect((await prisma.pothole.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("ASSIGNED");
  });
});

describe("POST /api/v1/potholes/bulk-transition", () => {
  it("applies each id independently", async () => {
    const { zoneId, bulk } = await setup();
    const fresh = await createPothole({ zoneId });
    const done = await createPothole({ status: "FIXED", zoneId });
    const missing = randomUUID();
    const res = await bulk({ ids: [fresh.id, done.id, missing], to: "VERIFIED" });
    expect(res.status).toBe(200);
    expect(BulkTransitionResponse.parse(res.body)).toEqual({
      updated: [fresh.id],
      failed: [
        { id: done.id, code: "INVALID_TRANSITION", message: expect.any(String) },
        { id: missing, code: "NOT_FOUND", message: "Pothole not found" },
      ],
    });
  });

  it("is ADMIN-only and validates the body", async () => {
    const { crew, zoneId, bulk } = await setup();
    const p = await createPothole({ zoneId });
    expect((await bulk({ ids: [p.id], to: "VERIFIED" }, crew.cookie)).status).toBe(403);
    expect((await bulk({ ids: [], to: "VERIFIED" })).status).toBe(400);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @pothole/server -- integration/transitions`
Expected: FAIL — transition requests answer `404 Route not found`.

- [ ] **Step 3: Create `server/src/portal/transition-pothole.ts`**

```ts
import type { Prisma, PrismaClient } from "@prisma/client";
import type { BulkTransitionRequest, BulkTransitionResponse, PotholeSummary, TransitionRequest } from "@pothole/shared";
import { canTransition, transitionExists } from "../domain/transitions";
import { AppError, validationError } from "../lib/errors";
import type { Actor } from "./actor";
import { findVisiblePothole } from "./pothole-queries";
import { summaryInclude, toPotholeSummary } from "./serializers";

type Tx = Prisma.TransactionClient;

export interface TransitionOutcome {
  pothole: PotholeSummary;
  /** Crew members who should hear about it (previous and new assignee). */
  crewIds: string[];
}

/** A note with a photo created since the latest move to IN_REPAIR (or since the first report). */
async function hasProofPhoto(tx: Tx, potholeId: string, fallback: Date): Promise<boolean> {
  const [row] = await tx.$queryRaw<{ startedAt: Date | null }[]>`
    SELECT max("createdAt") AS "startedAt" FROM "AuditEvent"
    WHERE "potholeId" = ${potholeId} AND action = 'STATUS_CHANGED' AND "newValue"->>'status' = 'IN_REPAIR'`;
  const since = row?.startedAt ?? fallback;
  const photos = await tx.note.count({ where: { potholeId, photoPath: { not: null }, createdAt: { gte: since } } });
  return photos > 0;
}

export async function transitionPothole(
  prisma: PrismaClient,
  actor: Actor,
  id: string,
  req: TransitionRequest,
): Promise<TransitionOutcome> {
  return prisma.$transaction(async (tx) => {
    // Same row lock as ingestion's merge (Plan 1): status changes and report merges serialise.
    await tx.$queryRaw`SELECT id FROM "Pothole" WHERE id = ${id} FOR UPDATE`;
    const p = await findVisiblePothole(tx, actor, id);
    const from = p.status;
    if (!canTransition(from, req.to, { role: actor.role, isAssignee: p.assignedToId === actor.id })) {
      throw transitionExists(from, req.to)
        ? new AppError(403, "FORBIDDEN", "You are not allowed to make this change")
        : new AppError(409, "INVALID_TRANSITION", `Cannot move a pothole from ${from} to ${req.to}`);
    }

    const audit = (action: "STATUS_CHANGED" | "ASSIGNED" | "UNASSIGNED" | "REOPENED", oldValue?: Prisma.InputJsonValue, newValue?: Prisma.InputJsonValue) =>
      tx.auditEvent.create({ data: { potholeId: id, actorType: "USER", actorId: actor.id, action, oldValue, newValue } });
    const now = new Date();
    let data: Prisma.PotholeUncheckedUpdateInput = { status: req.to };

    switch (req.to) {
      case "VERIFIED":
        if (from === "NEW") {
          data.verifiedAt = now;
        } else {
          await audit("UNASSIGNED", { assignedToId: p.assignedToId });
          data = { ...data, assignedToId: null, assignedAt: null };
        }
        break;
      case "ASSIGNED": {
        const unknownCrew = () =>
          validationError({ assignedToId: "Unknown or inactive crew member" }, "Choose an active crew member");
        if (!req.assignedToId) throw unknownCrew();
        const crew = await tx.user.findFirst({ where: { id: req.assignedToId, role: "CREW", active: true } });
        if (!crew) throw unknownCrew();
        if (crew.zoneId === null || crew.zoneId !== p.zoneId) {
          throw new AppError(409, "CREW_NOT_IN_ZONE", `${crew.name} does not cover this pothole's zone`);
        }
        data = { ...data, assignedToId: crew.id, assignedAt: now };
        await audit("ASSIGNED", undefined, { assignedToId: crew.id, assignedToName: crew.name });
        break;
      }
      case "IN_REPAIR":
        break;
      case "FIXED":
        if (!(await hasProofPhoto(tx, id, p.firstReportedAt))) {
          throw new AppError(409, "PROOF_PHOTO_REQUIRED", "Add a note with a photo of the repair before marking it fixed");
        }
        data.fixedAt = now;
        break;
      case "REJECTED":
        if (!req.rejectionReason) throw validationError({ rejectionReason: "Required" }, "Choose a rejection reason");
        data.rejectionReason = req.rejectionReason;
        break;
      case "NEW":
        data = { ...data, rejectionReason: null, assignedToId: null, assignedAt: null, verifiedAt: null, fixedAt: null };
        break;
    }

    const updated = await tx.pothole.update({ where: { id }, data, include: summaryInclude });
    await audit(
      req.to === "NEW" ? "REOPENED" : "STATUS_CHANGED",
      { status: from },
      req.to === "REJECTED" ? { status: req.to, rejectionReason: req.rejectionReason ?? null } : { status: req.to },
    );
    const crewIds = [...new Set([p.assignedToId, updated.assignedToId].filter((x): x is string => x !== null))];
    return { pothole: toPotholeSummary(updated), crewIds };
  });
}

/** Each id runs in its own transaction; business failures are collected, unexpected errors propagate. */
export async function bulkTransition(
  prisma: PrismaClient,
  actor: Actor,
  req: BulkTransitionRequest,
): Promise<{ response: BulkTransitionResponse; outcomes: TransitionOutcome[] }> {
  const response: BulkTransitionResponse = { updated: [], failed: [] };
  const outcomes: TransitionOutcome[] = [];
  for (const id of req.ids) {
    try {
      outcomes.push(
        await transitionPothole(prisma, actor, id, { to: req.to, assignedToId: req.assignedToId, rejectionReason: req.rejectionReason }),
      );
      response.updated.push(id);
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      response.failed.push({ id, code: err.code, message: err.message });
    }
  }
  return { response, outcomes };
}
```

- [ ] **Step 4: Add the routes to `server/src/http/routes/potholes.ts`**

Change the imports to:
```ts
import { BulkTransitionRequest, PotholeListQuery, TransitionRequest, type AuditListResponse } from "@pothole/shared";
import { Router } from "express";
import type { EventBus } from "../../events/bus";
import { getPotholeDetail, listAudit, listPotholes } from "../../portal/pothole-queries";
import { bulkTransition, transitionPothole, type TransitionOutcome } from "../../portal/transition-pothole";
import type { AppDeps } from "../app";
import { currentUser, requireAuth, requireRole } from "../user-auth";
import { parseId, parseOr400 } from "../validate";

function publishUpdated(events: EventBus, o: TransitionOutcome): void {
  events.publish({ type: "pothole.updated", data: { potholeId: o.pothole.id, status: o.pothole.status } }, o.crewIds);
}
```
and add directly above `return router;`:
```ts
  router.post("/bulk-transition", requireRole("ADMIN"), async (req, res) => {
    const body = parseOr400(BulkTransitionRequest, req.body);
    const { response, outcomes } = await bulkTransition(deps.prisma, currentUser(res), body);
    for (const o of outcomes) publishUpdated(deps.events, o);
    res.json(response);
  });

  router.post("/:id/transition", async (req, res) => {
    const id = parseId(req.params.id, "Pothole");
    const body = parseOr400(TransitionRequest, req.body);
    const outcome = await transitionPothole(deps.prisma, currentUser(res), id, body);
    publishUpdated(deps.events, outcome);
    res.json(outcome.pothole);
  });
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npm test -w @pothole/server -- integration/transitions`
Expected: PASS (48 tests: 36 matrix + 12).

- [ ] **Step 6: Type-check and commit**

Run: `npm run typecheck -w @pothole/server`
Expected: exits 0.

```bash
git add server/src server/test
git commit -m "feat(server): enforce status transitions with audit, bulk updates and events"
```

---

### Task 10: Notes (multipart, optional photo) and authenticated photo streaming

**Files:**
- Create: `server/src/portal/notes.ts`, `server/src/http/routes/photos.ts`
- Modify: `server/src/http/routes/potholes.ts`, `server/src/http/app.ts`
- Test: `server/test/integration/notes-photos.test.ts`

Photos are never served as public static files. `GET /api/v1/photos/:id` resolves `:id` as a report id first, then a note id, applies the same visibility rule as potholes (CREW: only potholes assigned to them; suppressed reports: ADMIN only), and streams the file from `PHOTO_DIR` with `Cache-Control: private`.

- [ ] **Step 1: Write the failing test `server/test/integration/notes-photos.test.ts`**

```ts
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { Note } from "@pothole/shared";
import type { Express } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import type { BusMessage } from "../../src/events/bus";
import { createTestDevice, makeApp } from "../helpers/app";
import { createUser, signedIn } from "../helpers/auth";
import { prisma } from "../helpers/db";
import { createNote, createPothole, createReportFor, createZone } from "../helpers/portal";
import { testJpeg } from "../helpers/reports";

async function setup() {
  const { app, photoDir, events } = await makeApp();
  const zoneId = await createZone();
  const admin = await signedIn(app, { name: "Aisyah" });
  const crew = await signedIn(app, { role: "CREW", zoneId, name: "Ahmad" });
  const { device } = await createTestDevice();
  return { app, photoDir, events, zoneId, admin, crew, device };
}

function addNote(app: Express, potholeId: string, cookie: string, text?: string, photo?: Buffer) {
  const req = request(app).post(`/api/v1/potholes/${potholeId}/notes`).set("Cookie", cookie);
  if (text !== undefined) req.field("text", text);
  if (photo) req.attach("photo", photo, { filename: "proof.jpg", contentType: "image/jpeg" });
  return req;
}

describe("POST /api/v1/potholes/:id/notes", () => {
  it("adds a text note with an audit event and a pothole.updated event", async () => {
    const { app, events, admin } = await setup();
    const messages: BusMessage[] = [];
    events.subscribe((m) => messages.push(m));
    const p = await createPothole();
    const res = await addNote(app, p.id, admin.cookie, "Cones placed");
    expect(res.status).toBe(201);
    expect(Note.parse(res.body)).toMatchObject({ authorId: admin.user.id, authorName: "Aisyah", text: "Cones placed", photoUrl: null });
    expect(await prisma.auditEvent.findFirstOrThrow({ where: { potholeId: p.id } })).toMatchObject({
      action: "NOTE_ADDED", actorType: "USER", actorId: admin.user.id,
    });
    expect(messages.map((m) => m.event)).toEqual([{ type: "pothole.updated", data: { potholeId: p.id, status: "NEW" } }]);
  });

  it("stores an optional photo with a thumbnail and serves it back", async () => {
    const { app, photoDir, admin } = await setup();
    const p = await createPothole();
    const res = await addNote(app, p.id, admin.cookie, "Patched", await testJpeg());
    expect(res.status).toBe(201);
    const note = Note.parse(res.body);
    expect(note.photoUrl).toBe(`/api/v1/photos/${note.id}`);
    const row = await prisma.note.findUniqueOrThrow({ where: { id: note.id } });
    expect(existsSync(join(photoDir, row.photoPath!))).toBe(true);
    expect(existsSync(join(photoDir, row.thumbPath!))).toBe(true);
    const photo = await request(app).get(note.photoUrl!).set("Cookie", admin.cookie);
    expect(photo.status).toBe(200);
    expect(photo.headers["content-type"]).toBe("image/jpeg");
    expect((await request(app).get(`${note.photoUrl}/thumb`).set("Cookie", admin.cookie)).status).toBe(200);
  });

  it("validates the text and the photo and stores nothing on failure", async () => {
    const { app, admin } = await setup();
    const p = await createPothole();
    const blank = await addNote(app, p.id, admin.cookie, "   ");
    expect(blank.status).toBe(400);
    expect(blank.body.error.fields).toHaveProperty("text");
    expect((await addNote(app, p.id, admin.cookie)).status).toBe(400);
    const bad = await addNote(app, p.id, admin.cookie, "x", Buffer.from("not an image"));
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields).toHaveProperty("photo");
    expect(await prisma.note.count()).toBe(0);
  });

  it("answers 413 for photos over 2 MB", async () => {
    const { app, admin } = await setup();
    const p = await createPothole();
    const res = await addNote(app, p.id, admin.cookie, "big", Buffer.alloc(2 * 1024 * 1024 + 1));
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("lets crew note only their own jobs, and a photo note unlocks Mark Fixed", async () => {
    const { app, crew, zoneId } = await setup();
    const other = await createUser({ role: "CREW", zoneId });
    const theirs = await createPothole({ status: "ASSIGNED", zoneId, assignedToId: other.id });
    expect((await addNote(app, theirs.id, crew.cookie, "hi")).status).toBe(404);

    const mine = await createPothole({ status: "ASSIGNED", zoneId, assignedToId: crew.user.id });
    const transition = (body: object) =>
      request(app).post(`/api/v1/potholes/${mine.id}/transition`).set("Cookie", crew.cookie).send(body);
    expect((await transition({ to: "IN_REPAIR" })).status).toBe(200);
    expect((await transition({ to: "FIXED" })).body.error.code).toBe("PROOF_PHOTO_REQUIRED");
    expect((await addNote(app, mine.id, crew.cookie, "Patched", await testJpeg())).status).toBe(201);
    expect((await transition({ to: "FIXED" })).body.status).toBe("FIXED");
  });
});

describe("GET /api/v1/photos/:id and /thumb", () => {
  it("requires sign-in", async () => {
    const { app, photoDir, device } = await setup();
    const p = await createPothole();
    const r = await createReportFor(p.id, device.id, photoDir);
    expect((await request(app).get(`/api/v1/photos/${r.id}`)).status).toBe(401);
  });

  it("streams report photos and thumbnails with private caching", async () => {
    const { app, photoDir, device, admin } = await setup();
    const p = await createPothole();
    const r = await createReportFor(p.id, device.id, photoDir);
    const full = await request(app).get(`/api/v1/photos/${r.id}`).set("Cookie", admin.cookie);
    expect(full.status).toBe(200);
    expect(full.headers["content-type"]).toBe("image/jpeg");
    expect(full.headers["cache-control"]).toBe("private, max-age=86400");
    expect(Buffer.compare(full.body as Buffer, await readFile(join(photoDir, r.photoPath)))).toBe(0);
    const thumb = await request(app).get(`/api/v1/photos/${r.id}/thumb`).set("Cookie", admin.cookie);
    expect(thumb.status).toBe(200);
    expect(Buffer.compare(thumb.body as Buffer, await readFile(join(photoDir, r.thumbPath)))).toBe(0);
  });

  it("lets crew see photos of their own jobs only", async () => {
    const { app, photoDir, device, admin, crew, zoneId } = await setup();
    const other = await createUser({ role: "CREW", zoneId });
    const mine = await createReportFor((await createPothole({ status: "ASSIGNED", zoneId, assignedToId: crew.user.id })).id, device.id, photoDir);
    const theirs = await createReportFor((await createPothole({ status: "ASSIGNED", zoneId, assignedToId: other.id })).id, device.id, photoDir);
    const suppressed = await createReportFor(null, device.id, photoDir, { suppressed: true });
    const get = (id: string, cookie: string) => request(app).get(`/api/v1/photos/${id}`).set("Cookie", cookie);
    expect((await get(mine.id, crew.cookie)).status).toBe(200);
    expect((await get(theirs.id, crew.cookie)).status).toBe(404);
    expect((await get(suppressed.id, crew.cookie)).status).toBe(404);
    expect((await get(suppressed.id, admin.cookie)).status).toBe(200);
  });

  it("answers 404 for unknown or malformed ids, photo-less notes and missing files", async () => {
    const { app, photoDir, device, admin } = await setup();
    const p = await createPothole();
    const textNote = await createNote(p.id, admin.user.id);
    const r = await createReportFor(p.id, device.id, photoDir);
    await rm(join(photoDir, r.photoPath));
    for (const id of [randomUUID(), "abc", textNote.id, r.id]) {
      const res = await request(app).get(`/api/v1/photos/${id}`).set("Cookie", admin.cookie);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("NOT_FOUND");
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @pothole/server -- notes-photos`
Expected: FAIL — note and photo requests answer `404 Route not found` / the first assertion gets 404 instead of 201.

- [ ] **Step 3: Create `server/src/portal/notes.ts`**

```ts
import type { PrismaClient } from "@prisma/client";
import type { Note, PotholeStatus } from "@pothole/shared";
import { logger } from "../lib/logger";
import { deletePhoto, savePhoto } from "../storage/photos";
import type { Actor } from "./actor";
import { findVisiblePothole } from "./pothole-queries";
import { toNote } from "./serializers";

export interface NoteOutcome {
  note: Note;
  status: PotholeStatus;
  crewIds: string[];
}

/** Saves the photo first (sharp re-encode strips EXIF), then the row; removes the files if the insert fails. */
export async function addNote(
  prisma: PrismaClient,
  photoDir: string,
  actor: Actor,
  potholeId: string,
  text: string,
  photo: Buffer | undefined,
): Promise<NoteOutcome> {
  const pothole = await findVisiblePothole(prisma, actor, potholeId);
  const stored = photo ? await savePhoto(photoDir, photo) : null;
  try {
    const note = await prisma.$transaction(async (tx) => {
      const created = await tx.note.create({
        data: { potholeId, authorId: actor.id, text, photoPath: stored?.photoPath, thumbPath: stored?.thumbPath },
        include: { author: { select: { name: true } } },
      });
      await tx.auditEvent.create({
        data: {
          potholeId,
          actorType: "USER",
          actorId: actor.id,
          action: "NOTE_ADDED",
          newValue: { noteId: created.id, text, hasPhoto: stored !== null },
        },
      });
      return created;
    });
    return { note: toNote(note), status: pothole.status, crewIds: pothole.assignedToId ? [pothole.assignedToId] : [] };
  } catch (err) {
    if (stored) {
      await deletePhoto(photoDir, stored).catch((cleanupErr: unknown) =>
        logger.warn({ err: cleanupErr, photoPath: stored.photoPath }, "failed to delete note photo after error"),
      );
    }
    throw err;
  }
}
```

- [ ] **Step 4: Add the notes route to `server/src/http/routes/potholes.ts`**

Add these imports:
```ts
import multer from "multer";
import { CreateNoteFields } from "@pothole/shared";
import { addNote } from "../../portal/notes";
```
(merge `CreateNoteFields` into the existing `@pothole/shared` import), and directly above `return router;`:
```ts
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 1, parts: 2, fieldSize: 16 * 1024 },
  });

  router.post("/:id/notes", upload.single("photo"), async (req, res) => {
    const id = parseId(req.params.id, "Pothole");
    const { text } = parseOr400(CreateNoteFields, { text: req.body?.text });
    const photo = req.file && req.file.size > 0 ? req.file.buffer : undefined;
    const outcome = await addNote(deps.prisma, deps.photoDir, currentUser(res), id, text, photo);
    deps.events.publish({ type: "pothole.updated", data: { potholeId: id, status: outcome.status } }, outcome.crewIds);
    res.status(201).json(outcome.note);
  });
```

- [ ] **Step 5: Create `server/src/http/routes/photos.ts`**

```ts
import { resolve } from "node:path";
import type { PrismaClient } from "@prisma/client";
import { Router, type RequestHandler } from "express";
import { notFound } from "../../lib/errors";
import type { Actor } from "../../portal/actor";
import type { AppDeps } from "../app";
import { currentUser, requireAuth } from "../user-auth";
import { parseId } from "../validate";

type Variant = "photo" | "thumb";

const canSee = (actor: Actor, pothole: { assignedToId: string | null } | null) =>
  actor.role === "ADMIN" || (pothole !== null && pothole.assignedToId === actor.id);

/** Relative path inside PHOTO_DIR, or null when missing or not visible to the actor. */
async function resolvePhotoPath(prisma: PrismaClient, actor: Actor, id: string, variant: Variant): Promise<string | null> {
  const report = await prisma.report.findUnique({
    where: { id },
    select: { photoPath: true, thumbPath: true, pothole: { select: { assignedToId: true } } },
  });
  if (report) {
    if (!canSee(actor, report.pothole)) return null;
    return variant === "thumb" ? report.thumbPath : report.photoPath;
  }
  const note = await prisma.note.findUnique({
    where: { id },
    select: { photoPath: true, thumbPath: true, pothole: { select: { assignedToId: true } } },
  });
  if (!note?.photoPath || !canSee(actor, note.pothole)) return null;
  return variant === "thumb" ? (note.thumbPath ?? note.photoPath) : note.photoPath;
}

export function photosRouter(deps: AppDeps): Router {
  const router = Router();
  const root = resolve(deps.photoDir);
  router.use(requireAuth(deps));

  const send =
    (variant: Variant): RequestHandler =>
    async (req, res, next) => {
      const id = parseId(req.params.id, "Photo");
      const path = await resolvePhotoPath(deps.prisma, currentUser(res), id, variant);
      if (!path) throw notFound("Photo");
      res.set("Cache-Control", "private, max-age=86400");
      res.sendFile(path, { root }, (err) => {
        if (err && !res.headersSent) next(notFound("Photo"));
      });
    };

  router.get("/:id", send("photo"));
  router.get("/:id/thumb", send("thumb"));
  return router;
}
```

- [ ] **Step 6: Mount it in `server/src/http/app.ts`**

Add `import { photosRouter } from "./routes/photos";` and, directly above `app.use("/api", (_req, res) => {`:
```ts
  app.use("/api/v1/photos", photosRouter(deps));
```

- [ ] **Step 7: Run test to verify it passes**

Run: `npm test -w @pothole/server -- notes-photos`
Expected: PASS (9 tests).

- [ ] **Step 8: Type-check and commit**

Run: `npm run typecheck -w @pothole/server`
Expected: exits 0.

```bash
git add server/src server/test
git commit -m "feat(server): add pothole notes with photos and authenticated photo streaming"
```

---

### Task 11: Dashboard stats (spec §8)

**Files:**
- Modify: `server/src/config/scoring.ts`, `server/src/http/app.ts`
- Create: `server/src/portal/stats.ts`, `server/src/http/routes/stats.ts`
- Test: `server/test/integration/stats.test.ts`

KPI definitions (same as the Plan 5a mock): **open** = status not FIXED/REJECTED; **newToday** = first reported since local midnight (`TIMEZONE`); **criticalOpen**; **avgDaysToFix** = mean days from first report to fix over FIXED potholes (1 decimal, null if none); **overdue** = open and older than 14 days; **devicesOffline** = active devices not seen for 30 min (or never). Charts: reports per local day for the last 30 days (suppressed reports excluded), open potholes per zone ("Unzoned" for none), counts for every status. Lists: top 10 open by priority, open NEEDS_REVIEW, open recurring.

- [ ] **Step 1: Write the failing test `server/test/integration/stats.test.ts`**

```ts
import { DashboardStats } from "@pothole/shared";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createTestDevice, makeApp } from "../helpers/app";
import { signedIn } from "../helpers/auth";
import { prisma } from "../helpers/db";
import { createPothole, createReportFor, createZone, daysAgo } from "../helpers/portal";

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date());

describe("GET /api/v1/stats/dashboard", () => {
  it("computes KPIs, charts and attention lists from the database", async () => {
    const { app, photoDir } = await makeApp();
    const { cookie } = await signedIn(app);
    const central = await createZone("Central");
    const { device: online } = await createTestDevice({ name: "Online" });
    await prisma.device.update({ where: { id: online.id }, data: { lastSeenAt: new Date() } });
    const { device: stale } = await createTestDevice({ name: "Stale" });
    await prisma.device.update({ where: { id: stale.id }, data: { lastSeenAt: new Date(Date.now() - 2 * 3_600_000) } });
    await createTestDevice({ name: "Never seen" });
    await createTestDevice({ name: "Retired", active: false }); // inactive devices are not "offline"

    const critical = await createPothole({ severityLevel: "CRITICAL", priorityScore: 90, zoneId: central, aiVerdict: "NEEDS_REVIEW" });
    const overdue = await createPothole({
      status: "VERIFIED", firstReportedAt: daysAgo(20), lastReportedAt: daysAgo(20), priorityScore: 50, isRecurring: true,
    });
    await createPothole({ status: "FIXED", firstReportedAt: daysAgo(4), lastReportedAt: daysAgo(4), fixedAt: daysAgo(1) });
    await createPothole({ status: "REJECTED", firstReportedAt: daysAgo(30), lastReportedAt: daysAgo(30) });
    await createReportFor(critical.id, online.id, photoDir);
    await createReportFor(critical.id, online.id, photoDir);
    await createReportFor(null, online.id, photoDir, { suppressed: true });

    const res = await request(app).get("/api/v1/stats/dashboard").set("Cookie", cookie);
    expect(res.status).toBe(200);
    const stats = DashboardStats.parse(res.body);
    expect(stats.kpis).toEqual({ open: 2, newToday: 1, criticalOpen: 1, avgDaysToFix: 3, overdue: 1, devicesOffline: 2 });
    expect(stats.slaDays).toBe(14);
    expect(stats.reportsPerDay).toHaveLength(30);
    expect(stats.reportsPerDay.at(-1)).toEqual({ date: today, count: 2 });
    expect(stats.reportsPerDay.reduce((sum, d) => sum + d.count, 0)).toBe(2);
    expect(stats.openByZone).toEqual([
      { zoneId: central, zoneName: "Central", count: 1 },
      { zoneId: null, zoneName: "Unzoned", count: 1 },
    ]);
    expect(stats.statusBreakdown).toEqual([
      { status: "NEW", count: 1 },
      { status: "VERIFIED", count: 1 },
      { status: "ASSIGNED", count: 0 },
      { status: "IN_REPAIR", count: 0 },
      { status: "FIXED", count: 1 },
      { status: "REJECTED", count: 1 },
    ]);
    expect(stats.topPriority.map((p) => p.id)).toEqual([critical.id, overdue.id]);
    expect(stats.needsReview.map((p) => p.id)).toEqual([critical.id]);
    expect(stats.recurring.map((p) => p.id)).toEqual([overdue.id]);
  });

  it("works on an empty database", async () => {
    const { app } = await makeApp();
    const { cookie } = await signedIn(app);
    const stats = DashboardStats.parse((await request(app).get("/api/v1/stats/dashboard").set("Cookie", cookie)).body);
    expect(stats.kpis).toEqual({ open: 0, newToday: 0, criticalOpen: 0, avgDaysToFix: null, overdue: 0, devicesOffline: 0 });
    expect(stats.reportsPerDay.every((d) => d.count === 0)).toBe(true);
  });

  it("is ADMIN-only", async () => {
    const { app } = await makeApp();
    const zoneId = await createZone();
    const crew = await signedIn(app, { role: "CREW", zoneId });
    const res = await request(app).get("/api/v1/stats/dashboard").set("Cookie", crew.cookie);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @pothole/server -- stats`
Expected: FAIL — `404 Route not found`.

- [ ] **Step 3: Add dashboard constants to `server/src/config/scoring.ts`** — append:

```ts
export const dashboard = {
  /** Open potholes older than this are "overdue" (spec §8). */
  slaDays: 14,
  /** Devices are offline after this long without a report or heartbeat (spec §5). */
  deviceOfflineAfterMin: 30,
} as const;
```

- [ ] **Step 4: Create `server/src/portal/stats.ts`**

```ts
import type { Prisma, PrismaClient } from "@prisma/client";
import { PotholeStatus, type DashboardStats } from "@pothole/shared";
import { dashboard } from "../config/scoring";
import { summaryInclude, toPotholeSummary } from "./serializers";

const OPEN: Prisma.PotholeWhereInput = { status: { notIn: ["FIXED", "REJECTED"] } };
const DAY_MS = 86_400_000;

export async function dashboardStats(prisma: PrismaClient, timezone: string, now = new Date()): Promise<DashboardStats> {
  const [{ startOfToday }] = await prisma.$queryRaw<{ startOfToday: Date }[]>`
    SELECT (date_trunc('day', ${now}::timestamptz AT TIME ZONE ${timezone}::text) AT TIME ZONE ${timezone}::text) AS "startOfToday"`;
  const offlineBefore = new Date(now.getTime() - dashboard.deviceOfflineAfterMin * 60_000);
  const overdueBefore = new Date(now.getTime() - dashboard.slaDays * DAY_MS);
  const topOpen = (where: Prisma.PotholeWhereInput) =>
    prisma.pothole.findMany({
      where: { AND: [OPEN, where] },
      include: summaryInclude,
      orderBy: [{ priorityScore: "desc" }, { id: "asc" }],
      take: 10,
    });

  const [open, newToday, criticalOpen, overdue, devicesOffline, avgRows, perDay, byZone, byStatus, topPriority, needsReview, recurring] =
    await Promise.all([
      prisma.pothole.count({ where: OPEN }),
      prisma.pothole.count({ where: { firstReportedAt: { gte: startOfToday } } }),
      prisma.pothole.count({ where: { AND: [OPEN, { severityLevel: "CRITICAL" }] } }),
      prisma.pothole.count({ where: { AND: [OPEN, { firstReportedAt: { lt: overdueBefore } }] } }),
      prisma.device.count({ where: { active: true, OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: offlineBefore } }] } }),
      prisma.$queryRaw<{ avg: number | null }[]>`
        SELECT avg(EXTRACT(EPOCH FROM ("fixedAt" - "firstReportedAt")) / 86400)::float8 AS avg
        FROM "Pothole" WHERE status = 'FIXED' AND "fixedAt" IS NOT NULL`,
      prisma.$queryRaw<{ date: string; count: number }[]>`
        SELECT to_char(d.day, 'YYYY-MM-DD') AS date, count(r.id)::int AS count
        FROM generate_series(
          ((${now}::timestamptz AT TIME ZONE ${timezone}::text)::date - 29)::timestamp,
          ((${now}::timestamptz AT TIME ZONE ${timezone}::text)::date)::timestamp,
          interval '1 day') AS d(day)
        LEFT JOIN "Report" r
          ON r.suppressed = false
         AND r."receivedAt" >= ${new Date(now.getTime() - 31 * DAY_MS)}::timestamptz
         AND ((r."receivedAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone}::text)::date = d.day::date
        GROUP BY d.day
        ORDER BY d.day`,
      prisma.pothole.groupBy({ by: ["zoneId"], where: OPEN, _count: { _all: true } }),
      prisma.pothole.groupBy({ by: ["status"], _count: { _all: true } }),
      topOpen({}),
      topOpen({ aiVerdict: "NEEDS_REVIEW" }),
      topOpen({ isRecurring: true }),
    ]);

  const zoneIds = byZone.flatMap((z) => (z.zoneId ? [z.zoneId] : []));
  const zones = await prisma.zone.findMany({ where: { id: { in: zoneIds } }, select: { id: true, name: true } });
  const zoneName = new Map(zones.map((z) => [z.id, z.name]));
  const avg = avgRows[0]?.avg ?? null;

  return {
    kpis: {
      open,
      newToday,
      criticalOpen,
      avgDaysToFix: avg === null ? null : Math.max(0, Math.round(avg * 10) / 10),
      overdue,
      devicesOffline,
    },
    slaDays: dashboard.slaDays,
    reportsPerDay: perDay.map((d) => ({ date: d.date, count: d.count })),
    openByZone: byZone
      .map((z) => ({ zoneId: z.zoneId, zoneName: (z.zoneId && zoneName.get(z.zoneId)) || "Unzoned", count: z._count._all }))
      .sort((a, b) => b.count - a.count || a.zoneName.localeCompare(b.zoneName)),
    statusBreakdown: PotholeStatus.options.map((status) => ({
      status,
      count: byStatus.find((s) => s.status === status)?._count._all ?? 0,
    })),
    topPriority: topPriority.map(toPotholeSummary),
    needsReview: needsReview.map(toPotholeSummary),
    recurring: recurring.map(toPotholeSummary),
  };
}
```

- [ ] **Step 5: Create `server/src/http/routes/stats.ts`**

```ts
import { Router } from "express";
import { dashboardStats } from "../../portal/stats";
import type { AppDeps } from "../app";
import { requireAuth, requireRole } from "../user-auth";

export function statsRouter(deps: AppDeps): Router {
  const router = Router();
  router.get("/dashboard", requireAuth(deps), requireRole("ADMIN"), async (_req, res) => {
    res.json(await dashboardStats(deps.prisma, deps.timezone));
  });
  return router;
}
```

- [ ] **Step 6: Mount it in `server/src/http/app.ts`**

Add `import { statsRouter } from "./routes/stats";` and, directly above `app.use("/api", (_req, res) => {`:
```ts
  app.use("/api/v1/stats", statsRouter(deps));
```

- [ ] **Step 7: Run test to verify it passes**

Run: `npm test -w @pothole/server -- stats`
Expected: PASS (3 tests).

- [ ] **Step 8: Type-check and commit**

Run: `npm run typecheck -w @pothole/server`
Expected: exits 0.

```bash
git add server/src server/test
git commit -m "feat(server): add dashboard stats endpoint"
```

---

### Task 12: Device administration

**Files:**
- Modify: `server/src/portal/serializers.ts`, `server/src/http/app.ts`
- Create: `server/src/http/routes/devices.ts` (portal admin; Plan 1's `routes/device.ts` stays the device-facing API)
- Test: `server/test/integration/devices-admin.test.ts`

- [ ] **Step 1: Write the failing test `server/test/integration/devices-admin.test.ts`**

```ts
import { randomUUID } from "node:crypto";
import { Device, DeviceListResponse, DeviceWithKey } from "@pothole/shared";
import type { Express } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createTestDevice, makeApp } from "../helpers/app";
import { signedIn } from "../helpers/auth";
import { createPothole, createReportFor, createZone, daysAgo } from "../helpers/portal";

async function setup() {
  const { app, photoDir } = await makeApp();
  const admin = await signedIn(app);
  const as = (cookie = admin.cookie) => ({
    get: (url: string) => request(app).get(url).set("Cookie", cookie),
    post: (url: string, body: object = {}) => request(app).post(url).set("Cookie", cookie).send(body),
    patch: (url: string, body: object) => request(app).patch(url).set("Cookie", cookie).send(body),
  });
  return { app, photoDir, api: as(), as };
}

const heartbeat = (app: Express, key: string) =>
  request(app).post("/api/v1/device/heartbeat").set("X-Device-Key", key).send({ batteryPct: 80 });

describe("devices admin", () => {
  it("registers a device and shows its key exactly once; the key works on the device API", async () => {
    const { app, api } = await setup();
    const res = await api.post("/api/v1/devices", { name: "Car 9" });
    expect(res.status).toBe(201);
    const created = DeviceWithKey.parse(res.body);
    expect(created.device).toMatchObject({ name: "Car 9", active: true, online: false, reports24h: 0, lastSeenAt: null });

    expect((await heartbeat(app, created.apiKey)).status).toBe(204);
    const list = DeviceListResponse.parse((await api.get("/api/v1/devices")).body);
    expect(list.items).toEqual([expect.objectContaining({ id: created.device.id, online: true, batteryPct: 80 })]);
    const raw = JSON.stringify(list);
    expect(raw).not.toContain(created.apiKey);
    expect(raw).not.toContain("apiKeyHash");
  });

  it("counts reports received in the last 24 hours", async () => {
    const { photoDir, api } = await setup();
    const { device } = await createTestDevice();
    const p = await createPothole();
    await createReportFor(p.id, device.id, photoDir);
    await createReportFor(p.id, device.id, photoDir);
    await createReportFor(p.id, device.id, photoDir, { receivedAt: daysAgo(2) });
    const list = DeviceListResponse.parse((await api.get("/api/v1/devices")).body);
    expect(list.items[0]).toMatchObject({ id: device.id, reports24h: 2 });
  });

  it("renames and disables; a disabled device is refused by the device API", async () => {
    const { app, api } = await setup();
    const { device, key } = await createTestDevice();
    const res = await api.patch(`/api/v1/devices/${device.id}`, { name: "Old car", active: false });
    expect(res.status).toBe(200);
    expect(Device.parse(res.body)).toMatchObject({ name: "Old car", active: false });
    expect((await heartbeat(app, key)).status).toBe(401);
  });

  it("rotates the key: the old key stops working, the new one works", async () => {
    const { app, api } = await setup();
    const { device, key } = await createTestDevice();
    const res = await api.post(`/api/v1/devices/${device.id}/rotate-key`);
    expect(res.status).toBe(200);
    const rotated = DeviceWithKey.parse(res.body);
    expect(rotated.apiKey).not.toBe(key);
    expect((await heartbeat(app, key)).status).toBe(401);
    expect((await heartbeat(app, rotated.apiKey)).status).toBe(204);
  });

  it("validates input and answers 404 for unknown devices", async () => {
    const { api } = await setup();
    const blank = await api.post("/api/v1/devices", { name: "  " });
    expect(blank.status).toBe(400);
    expect(blank.body.error.fields).toHaveProperty("name");
    expect((await api.patch(`/api/v1/devices/${randomUUID()}`, { name: "x" })).status).toBe(404);
    expect((await api.post(`/api/v1/devices/${randomUUID()}/rotate-key`)).status).toBe(404);
  });

  it("is ADMIN-only", async () => {
    const { app, as } = await setup();
    const zoneId = await createZone();
    const crew = await signedIn(app, { role: "CREW", zoneId });
    expect((await as(crew.cookie).get("/api/v1/devices")).status).toBe(403);
    expect((await as(crew.cookie).post("/api/v1/devices", { name: "Sneaky" })).status).toBe(403);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @pothole/server -- devices-admin`
Expected: FAIL — `POST /api/v1/devices` answers `404 Route not found`.

- [ ] **Step 3: Append `toDevice` to `server/src/portal/serializers.ts`**

Add `Device as DbDevice` to the `@prisma/client` type import and `Device` to the `@pothole/shared` type import, add `import { dashboard } from "../config/scoring";` below them, then append:

```ts
export function toDevice(d: DbDevice, reports24h: number, now = new Date()): Device {
  return {
    id: d.id,
    name: d.name,
    firmwareVersion: d.firmwareVersion,
    lastSeenAt: isoOrNull(d.lastSeenAt),
    batteryPct: d.batteryPct,
    active: d.active,
    online: d.lastSeenAt !== null && now.getTime() - d.lastSeenAt.getTime() < dashboard.deviceOfflineAfterMin * 60_000,
    reports24h,
    createdAt: iso(d.createdAt),
  };
}
```

- [ ] **Step 4: Create `server/src/http/routes/devices.ts`**

```ts
import type { PrismaClient } from "@prisma/client";
import { CreateDeviceRequest, UpdateDeviceRequest, type DeviceListResponse, type DeviceWithKey } from "@pothole/shared";
import { Router } from "express";
import { generateDeviceKey, hashDeviceKey } from "../../lib/device-key";
import { notFound } from "../../lib/errors";
import { toDevice } from "../../portal/serializers";
import type { AppDeps } from "../app";
import { requireAuth, requireRole } from "../user-auth";
import { parseId, parseOr400 } from "../validate";

const DAY_MS = 86_400_000;

function reports24h(prisma: PrismaClient, deviceId: string): Promise<number> {
  return prisma.report.count({ where: { deviceId, receivedAt: { gte: new Date(Date.now() - DAY_MS) } } });
}

async function assertExists(prisma: PrismaClient, id: string): Promise<void> {
  if (!(await prisma.device.findUnique({ where: { id }, select: { id: true } }))) throw notFound("Device");
}

export function devicesRouter(deps: AppDeps): Router {
  const router = Router();
  router.use(requireAuth(deps), requireRole("ADMIN"));

  router.get("/", async (_req, res) => {
    const now = new Date();
    const [devices, counts] = await Promise.all([
      deps.prisma.device.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
      deps.prisma.report.groupBy({
        by: ["deviceId"],
        where: { receivedAt: { gte: new Date(now.getTime() - DAY_MS) } },
        _count: { _all: true },
      }),
    ]);
    const byDevice = new Map(counts.map((c) => [c.deviceId, c._count._all]));
    res.json({ items: devices.map((d) => toDevice(d, byDevice.get(d.id) ?? 0, now)) } satisfies DeviceListResponse);
  });

  router.post("/", async (req, res) => {
    const { name } = parseOr400(CreateDeviceRequest, req.body);
    const apiKey = generateDeviceKey();
    const device = await deps.prisma.device.create({ data: { name, apiKeyHash: hashDeviceKey(apiKey) } });
    res.status(201).json({ device: toDevice(device, 0), apiKey } satisfies DeviceWithKey);
  });

  router.patch("/:id", async (req, res) => {
    const id = parseId(req.params.id, "Device");
    const body = parseOr400(UpdateDeviceRequest, req.body);
    await assertExists(deps.prisma, id);
    const device = await deps.prisma.device.update({ where: { id }, data: body });
    res.json(toDevice(device, await reports24h(deps.prisma, id)));
  });

  router.post("/:id/rotate-key", async (req, res) => {
    const id = parseId(req.params.id, "Device");
    await assertExists(deps.prisma, id);
    const apiKey = generateDeviceKey();
    const device = await deps.prisma.device.update({ where: { id }, data: { apiKeyHash: hashDeviceKey(apiKey) } });
    res.json({ device: toDevice(device, await reports24h(deps.prisma, id)), apiKey } satisfies DeviceWithKey);
  });

  return router;
}
```

- [ ] **Step 5: Mount it in `server/src/http/app.ts`**

Add `import { devicesRouter } from "./routes/devices";` and, directly above `app.use("/api", (_req, res) => {`:
```ts
  app.use("/api/v1/devices", devicesRouter(deps));
```

- [ ] **Step 6: Run test to verify it passes**

Run: `npm test -w @pothole/server -- devices-admin`
Expected: PASS (6 tests).

- [ ] **Step 7: Type-check and commit**

Run: `npm run typecheck -w @pothole/server`
Expected: exits 0.

```bash
git add server/src server/test
git commit -m "feat(server): add device administration (register, disable, rotate key)"
```

---

### Task 13: Zones and ignore zones (GeoJSON via PostGIS)

**Files:**
- Create: `server/src/portal/geo-zones.ts`, `server/src/http/routes/zones.ts`
- Modify: `server/src/http/app.ts`
- Test: `server/test/integration/zones-admin.test.ts` (Plan 1's `zones.test.ts` covers ingestion and stays as is)

Geometry goes in with `ST_SetSRID(ST_GeomFromGeoJSON(…), 4326)` and out with `ST_AsGeoJSON(…)::json`. Prisma cannot write `Unsupported("geometry")` columns, so every write is raw SQL. The Zod schema checks ring closure; `ST_IsValid` additionally rejects self-intersecting polygons.

- [ ] **Step 1: Write the failing test `server/test/integration/zones-admin.test.ts`**

```ts
import { randomUUID } from "node:crypto";
import { IgnoreZone, IgnoreZoneListResponse, Zone, ZoneListResponse, type GeoPolygon } from "@pothole/shared";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createTestDevice, makeApp } from "../helpers/app";
import { createUser, signedIn } from "../helpers/auth";
import { prisma } from "../helpers/db";
import { createPothole, createZone, square } from "../helpers/portal";
import { BASE, postReport, reportData } from "../helpers/reports";

async function setup() {
  const { app } = await makeApp();
  const admin = await signedIn(app);
  const as = (cookie: string) => ({
    get: (url: string) => request(app).get(url).set("Cookie", cookie),
    post: (url: string, body: object) => request(app).post(url).set("Cookie", cookie).send(body),
    patch: (url: string, body: object) => request(app).patch(url).set("Cookie", cookie).send(body),
    del: (url: string) => request(app).delete(url).set("Cookie", cookie),
  });
  return { app, admin, api: as(admin.cookie), as };
}

const ring = square(BASE.lat, BASE.lng, 0.01);
const bowTie: GeoPolygon = { type: "Polygon", coordinates: [[[101, 3], [101.01, 3.01], [101.01, 3], [101, 3.01], [101, 3]]] };

describe("zones", () => {
  it("creates, lists, updates and deletes zones with GeoJSON in and out", async () => {
    const { api } = await setup();
    const res = await api.post("/api/v1/zones", { name: "Central", boundary: ring });
    expect(res.status).toBe(201);
    const created = Zone.parse(res.body);
    expect(created).toMatchObject({ name: "Central", boundary: ring });
    expect(ZoneListResponse.parse((await api.get("/api/v1/zones")).body).items).toEqual([created]);

    const renamed = Zone.parse((await api.patch(`/api/v1/zones/${created.id}`, { name: "City" })).body);
    expect(renamed).toMatchObject({ name: "City", boundary: ring });
    const moved = square(BASE.lat + 0.1, BASE.lng, 0.01);
    expect(Zone.parse((await api.patch(`/api/v1/zones/${created.id}`, { boundary: moved })).body)).toMatchObject({ name: "City", boundary: moved });

    expect((await api.del(`/api/v1/zones/${created.id}`)).status).toBe(204);
    expect(ZoneListResponse.parse((await api.get("/api/v1/zones")).body).items).toEqual([]);
  });

  it("is used by ingestion to assign new potholes", async () => {
    const { app, api } = await setup();
    const zone = Zone.parse((await api.post("/api/v1/zones", { name: "Central", boundary: ring })).body);
    const { key } = await createTestDevice();
    const report = await postReport(app, key, reportData());
    const pothole = await prisma.pothole.findUniqueOrThrow({ where: { id: report.body.potholeId } });
    expect(pothole.zoneId).toBe(zone.id);
  });

  it("rejects open and self-intersecting polygons", async () => {
    const { api } = await setup();
    const open = { type: "Polygon", coordinates: [ring.coordinates[0]!.slice(0, 4)] };
    const openRes = await api.post("/api/v1/zones", { name: "Open", boundary: open });
    expect(openRes.status).toBe(400);
    expect(Object.keys(openRes.body.error.fields)[0]).toMatch(/^boundary/);
    const crossed = await api.post("/api/v1/zones", { name: "Bow tie", boundary: bowTie });
    expect(crossed.status).toBe(400);
    expect(crossed.body.error.fields).toEqual({ boundary: "Polygon edges must not cross" });
    expect(await prisma.zone.count()).toBe(0);
  });

  it("refuses to delete a zone that still has crew, and unzones its potholes on delete", async () => {
    const { api } = await setup();
    const zone = Zone.parse((await api.post("/api/v1/zones", { name: "Central", boundary: ring })).body);
    const crew = await createUser({ role: "CREW", zoneId: zone.id });
    const conflict = await api.del(`/api/v1/zones/${zone.id}`);
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe("CONFLICT");

    await prisma.user.update({ where: { id: crew.id }, data: { zoneId: null, role: "ADMIN" } });
    const pothole = await createPothole({ zoneId: zone.id });
    expect((await api.del(`/api/v1/zones/${zone.id}`)).status).toBe(204);
    expect((await prisma.pothole.findUniqueOrThrow({ where: { id: pothole.id } })).zoneId).toBeNull();
  });

  it("lets crew read zones but not change them", async () => {
    const { app, api, as } = await setup();
    const zone = Zone.parse((await api.post("/api/v1/zones", { name: "Central", boundary: ring })).body);
    const crew = as((await signedIn(app, { role: "CREW", zoneId: zone.id })).cookie);
    expect((await crew.get("/api/v1/zones")).status).toBe(200);
    expect((await crew.post("/api/v1/zones", { name: "Mine", boundary: ring })).status).toBe(403);
    expect((await crew.patch(`/api/v1/zones/${zone.id}`, { name: "Mine" })).status).toBe(403);
    expect((await crew.del(`/api/v1/zones/${zone.id}`)).status).toBe(403);
  });

  it("answers 404 for unknown zones", async () => {
    const { api } = await setup();
    expect((await api.patch(`/api/v1/zones/${randomUUID()}`, { name: "x" })).status).toBe(404);
    expect((await api.del(`/api/v1/zones/${randomUUID()}`)).status).toBe(404);
  });
});

describe("ignore zones", () => {
  it("creates with createdById, suppresses reports inside, updates and deletes", async () => {
    const { app, admin, api } = await setup();
    const area = square(BASE.lat, BASE.lng, 0.0001);
    const res = await api.post("/api/v1/ignore-zones", { label: "Speed bump", area });
    expect(res.status).toBe(201);
    const created = IgnoreZone.parse(res.body);
    expect(created).toMatchObject({ label: "Speed bump", area, createdById: admin.user.id });

    const { key } = await createTestDevice();
    const report = await postReport(app, key, reportData());
    expect(report.body).toMatchObject({ potholeId: null });

    expect(IgnoreZone.parse((await api.patch(`/api/v1/ignore-zones/${created.id}`, { label: "Bump" })).body).label).toBe("Bump");
    expect(IgnoreZoneListResponse.parse((await api.get("/api/v1/ignore-zones")).body).items).toHaveLength(1);
    expect((await api.del(`/api/v1/ignore-zones/${created.id}`)).status).toBe(204);
    expect((await api.del(`/api/v1/ignore-zones/${created.id}`)).status).toBe(404);
  });

  it("rejects self-intersecting areas and is ADMIN-only", async () => {
    const { app, api, as } = await setup();
    const res = await api.post("/api/v1/ignore-zones", { label: "x", area: bowTie });
    expect(res.status).toBe(400);
    expect(res.body.error.fields).toEqual({ area: "Polygon edges must not cross" });
    const crew = as((await signedIn(app, { role: "CREW", zoneId: await createZone() })).cookie);
    expect((await crew.get("/api/v1/ignore-zones")).status).toBe(403);
    expect((await crew.post("/api/v1/ignore-zones", { label: "x", area: square(BASE.lat, BASE.lng, 0.001) })).status).toBe(403);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @pothole/server -- zones-admin`
Expected: FAIL — `POST /api/v1/zones` answers `404 Route not found`.

- [ ] **Step 3: Create `server/src/portal/geo-zones.ts`**

```ts
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import type {
  CreateIgnoreZoneRequest, CreateZoneRequest, GeoPolygon, IgnoreZone, UpdateIgnoreZoneRequest, UpdateZoneRequest, Zone,
} from "@pothole/shared";
import { AppError, notFound, validationError } from "../lib/errors";
import { iso } from "./serializers";

const toJson = (g: GeoPolygon | undefined): string | null => (g ? JSON.stringify(g) : null);

/** Zod checks closure; PostGIS catches self-intersections. */
async function assertValidPolygon(prisma: PrismaClient, geometry: GeoPolygon | undefined, field: string): Promise<void> {
  if (!geometry) return;
  const [row] = await prisma.$queryRaw<{ valid: boolean }[]>`
    SELECT ST_IsValid(ST_GeomFromGeoJSON(${JSON.stringify(geometry)}::text)) AS valid`;
  if (!row?.valid) throw validationError({ [field]: "Polygon edges must not cross" }, "Invalid polygon");
}

// ---------- Zones ----------
interface ZoneRow {
  id: string;
  name: string;
  boundary: GeoPolygon;
  createdAt: Date;
}
const toZone = (r: ZoneRow): Zone => ({ id: r.id, name: r.name, boundary: r.boundary, createdAt: iso(r.createdAt) });

export async function listZones(prisma: PrismaClient): Promise<Zone[]> {
  const rows = await prisma.$queryRaw<ZoneRow[]>`
    SELECT id, name, ST_AsGeoJSON(boundary)::json AS boundary, "createdAt" FROM "Zone" ORDER BY name, id`;
  return rows.map(toZone);
}

async function getZone(prisma: PrismaClient, id: string): Promise<Zone> {
  const [row] = await prisma.$queryRaw<ZoneRow[]>`
    SELECT id, name, ST_AsGeoJSON(boundary)::json AS boundary, "createdAt" FROM "Zone" WHERE id = ${id}`;
  if (!row) throw notFound("Zone");
  return toZone(row);
}

export async function createZone(prisma: PrismaClient, input: CreateZoneRequest): Promise<Zone> {
  await assertValidPolygon(prisma, input.boundary, "boundary");
  const id = randomUUID();
  await prisma.$executeRaw`
    INSERT INTO "Zone" (id, name, boundary, "createdAt", "updatedAt")
    VALUES (${id}, ${input.name}, ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(input.boundary)}::text), 4326), now(), now())`;
  return getZone(prisma, id);
}

export async function updateZone(prisma: PrismaClient, id: string, input: UpdateZoneRequest): Promise<Zone> {
  await assertValidPolygon(prisma, input.boundary, "boundary");
  const updated = await prisma.$executeRaw`
    UPDATE "Zone" SET
      name = COALESCE(${input.name ?? null}::text, name),
      boundary = COALESCE(ST_SetSRID(ST_GeomFromGeoJSON(${toJson(input.boundary)}::text), 4326), boundary),
      "updatedAt" = now()
    WHERE id = ${id}`;
  if (updated === 0) throw notFound("Zone");
  return getZone(prisma, id);
}

/** Potholes in the zone become unzoned (FK ON DELETE SET NULL); crew must be moved first. */
export async function deleteZone(prisma: PrismaClient, id: string): Promise<void> {
  if ((await prisma.zone.count({ where: { id } })) === 0) throw notFound("Zone");
  if ((await prisma.user.count({ where: { zoneId: id } })) > 0) {
    throw new AppError(409, "CONFLICT", "Move the crew members in this zone to another zone first");
  }
  await prisma.$executeRaw`DELETE FROM "Zone" WHERE id = ${id}`;
}

// ---------- Ignore zones ----------
interface IgnoreZoneRow {
  id: string;
  label: string;
  area: GeoPolygon;
  createdById: string;
  createdAt: Date;
}
const toIgnoreZone = (r: IgnoreZoneRow): IgnoreZone => ({
  id: r.id, label: r.label, area: r.area, createdById: r.createdById, createdAt: iso(r.createdAt),
});

export async function listIgnoreZones(prisma: PrismaClient): Promise<IgnoreZone[]> {
  const rows = await prisma.$queryRaw<IgnoreZoneRow[]>`
    SELECT id, label, ST_AsGeoJSON(area)::json AS area, "createdById", "createdAt" FROM "IgnoreZone" ORDER BY label, id`;
  return rows.map(toIgnoreZone);
}

async function getIgnoreZone(prisma: PrismaClient, id: string): Promise<IgnoreZone> {
  const [row] = await prisma.$queryRaw<IgnoreZoneRow[]>`
    SELECT id, label, ST_AsGeoJSON(area)::json AS area, "createdById", "createdAt" FROM "IgnoreZone" WHERE id = ${id}`;
  if (!row) throw notFound("Ignore zone");
  return toIgnoreZone(row);
}

export async function createIgnoreZone(prisma: PrismaClient, createdById: string, input: CreateIgnoreZoneRequest): Promise<IgnoreZone> {
  await assertValidPolygon(prisma, input.area, "area");
  const id = randomUUID();
  await prisma.$executeRaw`
    INSERT INTO "IgnoreZone" (id, label, area, "createdById", "createdAt", "updatedAt")
    VALUES (${id}, ${input.label}, ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(input.area)}::text), 4326), ${createdById}, now(), now())`;
  return getIgnoreZone(prisma, id);
}

export async function updateIgnoreZone(prisma: PrismaClient, id: string, input: UpdateIgnoreZoneRequest): Promise<IgnoreZone> {
  await assertValidPolygon(prisma, input.area, "area");
  const updated = await prisma.$executeRaw`
    UPDATE "IgnoreZone" SET
      label = COALESCE(${input.label ?? null}::text, label),
      area = COALESCE(ST_SetSRID(ST_GeomFromGeoJSON(${toJson(input.area)}::text), 4326), area),
      "updatedAt" = now()
    WHERE id = ${id}`;
  if (updated === 0) throw notFound("Ignore zone");
  return getIgnoreZone(prisma, id);
}

export async function deleteIgnoreZone(prisma: PrismaClient, id: string): Promise<void> {
  const deleted = await prisma.$executeRaw`DELETE FROM "IgnoreZone" WHERE id = ${id}`;
  if (deleted === 0) throw notFound("Ignore zone");
}
```

- [ ] **Step 4: Create `server/src/http/routes/zones.ts`**

```ts
import {
  CreateIgnoreZoneRequest, CreateZoneRequest, UpdateIgnoreZoneRequest, UpdateZoneRequest,
  type IgnoreZoneListResponse, type ZoneListResponse,
} from "@pothole/shared";
import { Router } from "express";
import {
  createIgnoreZone, createZone, deleteIgnoreZone, deleteZone, listIgnoreZones, listZones, updateIgnoreZone, updateZone,
} from "../../portal/geo-zones";
import type { AppDeps } from "../app";
import { currentUser, requireAuth, requireRole } from "../user-auth";
import { parseId, parseOr400 } from "../validate";

/** Any signed-in user may read zones (filters need them); writes are ADMIN-only. */
export function zonesRouter(deps: AppDeps): Router {
  const router = Router();
  const admin = requireRole("ADMIN");
  router.use(requireAuth(deps));

  router.get("/", async (_req, res) => {
    res.json({ items: await listZones(deps.prisma) } satisfies ZoneListResponse);
  });
  router.post("/", admin, async (req, res) => {
    res.status(201).json(await createZone(deps.prisma, parseOr400(CreateZoneRequest, req.body)));
  });
  router.patch("/:id", admin, async (req, res) => {
    const id = parseId(req.params.id, "Zone");
    res.json(await updateZone(deps.prisma, id, parseOr400(UpdateZoneRequest, req.body)));
  });
  router.delete("/:id", admin, async (req, res) => {
    await deleteZone(deps.prisma, parseId(req.params.id, "Zone"));
    res.status(204).end();
  });
  return router;
}

export function ignoreZonesRouter(deps: AppDeps): Router {
  const router = Router();
  router.use(requireAuth(deps), requireRole("ADMIN"));

  router.get("/", async (_req, res) => {
    res.json({ items: await listIgnoreZones(deps.prisma) } satisfies IgnoreZoneListResponse);
  });
  router.post("/", async (req, res) => {
    const body = parseOr400(CreateIgnoreZoneRequest, req.body);
    res.status(201).json(await createIgnoreZone(deps.prisma, currentUser(res).id, body));
  });
  router.patch("/:id", async (req, res) => {
    const id = parseId(req.params.id, "Ignore zone");
    res.json(await updateIgnoreZone(deps.prisma, id, parseOr400(UpdateIgnoreZoneRequest, req.body)));
  });
  router.delete("/:id", async (req, res) => {
    await deleteIgnoreZone(deps.prisma, parseId(req.params.id, "Ignore zone"));
    res.status(204).end();
  });
  return router;
}
```

- [ ] **Step 5: Mount them in `server/src/http/app.ts`**

Add `import { ignoreZonesRouter, zonesRouter } from "./routes/zones";` and, directly above `app.use("/api", (_req, res) => {`:
```ts
  app.use("/api/v1/zones", zonesRouter(deps));
  app.use("/api/v1/ignore-zones", ignoreZonesRouter(deps));
```

- [ ] **Step 6: Run test to verify it passes**

Run: `npm test -w @pothole/server -- zones`
Expected: PASS (8 new zones-admin tests + Plan 1's zones tests).

- [ ] **Step 7: Type-check and commit**

Run: `npm run typecheck -w @pothole/server`
Expected: exits 0.

```bash
git add server/src server/test
git commit -m "feat(server): add zone and ignore-zone CRUD with GeoJSON"
```

---

### Task 14: User administration

**Files:**
- Create: `server/src/http/routes/users.ts`
- Modify: `server/src/http/app.ts`
- Test: `server/test/integration/users-admin.test.ts`

- [ ] **Step 1: Write the failing test `server/test/integration/users-admin.test.ts`**

```ts
import { randomUUID } from "node:crypto";
import { User, UserListResponse } from "@pothole/shared";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { makeApp } from "../helpers/app";
import { createUser, loginCookie, signedIn, TEST_PASSWORD } from "../helpers/auth";
import { createZone, square } from "../helpers/portal";

async function setup() {
  const { app } = await makeApp();
  const admin = await signedIn(app, { name: "Aisyah" });
  const zoneId = await createZone();
  const as = (cookie: string) => ({
    get: (url: string) => request(app).get(url).set("Cookie", cookie),
    post: (url: string, body: object) => request(app).post(url).set("Cookie", cookie).send(body),
    patch: (url: string, body: object) => request(app).patch(url).set("Cookie", cookie).send(body),
  });
  return { app, admin, zoneId, api: as(admin.cookie), as };
}

describe("users admin", () => {
  it("creates users with lower-cased emails, never returns hashes, and lists them", async () => {
    const { app, api, zoneId } = await setup();
    const res = await api.post("/api/v1/users", { name: "Ahmad", email: "Ahmad@Test.my", password: "secret123", role: "CREW", zoneId });
    expect(res.status).toBe(201);
    const created = User.parse(res.body);
    expect(created).toMatchObject({ name: "Ahmad", email: "ahmad@test.my", role: "CREW", zoneId, active: true });
    expect(res.body.passwordHash).toBeUndefined();
    await expect(loginCookie(app, "ahmad@test.my", "secret123")).resolves.toMatch(/pothole_session=/);

    const list = await api.get("/api/v1/users");
    expect(UserListResponse.parse(list.body).items).toHaveLength(2);
    expect(JSON.stringify(list.body)).not.toContain("passwordHash");
  });

  it("rejects duplicate emails in any case, crew without a zone and unknown zones", async () => {
    const { admin, api } = await setup();
    const dup = await api.post("/api/v1/users", { name: "X", email: admin.user.email.toUpperCase(), password: "secret123", role: "ADMIN" });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toMatchObject({ code: "CONFLICT", fields: { email: "Email already in use" } });
    const noZone = await api.post("/api/v1/users", { name: "Y", email: "y@test.my", password: "secret123", role: "CREW" });
    expect(noZone.status).toBe(400);
    expect(noZone.body.error.fields).toHaveProperty("zoneId");
    const badZone = await api.post("/api/v1/users", { name: "Z", email: "z@test.my", password: "secret123", role: "CREW", zoneId: randomUUID() });
    expect(badZone.status).toBe(400);
    expect(badZone.body.error.fields).toEqual({ zoneId: "Unknown zone" });
  });

  it("changes zone, resets the password, deactivates and keeps crew zoned", async () => {
    const { app, api, zoneId } = await setup();
    const crew = await createUser({ role: "CREW", zoneId });
    const north = await createZone("North", square(4, 101, 0.01));

    const moved = await api.patch(`/api/v1/users/${crew.id}`, { zoneId: north, password: "new-secret-1" });
    expect(moved.status).toBe(200);
    expect(User.parse(moved.body).zoneId).toBe(north);
    await expect(loginCookie(app, crew.email, "new-secret-1")).resolves.toMatch(/pothole_session=/);
    await expect(loginCookie(app, crew.email, TEST_PASSWORD)).rejects.toThrow(/401/);

    const unzoned = await api.patch(`/api/v1/users/${crew.id}`, { zoneId: null });
    expect(unzoned.status).toBe(400);
    expect(unzoned.body.error.fields).toHaveProperty("zoneId");

    expect(User.parse((await api.patch(`/api/v1/users/${crew.id}`, { active: false })).body).active).toBe(false);
    await expect(loginCookie(app, crew.email, "new-secret-1")).rejects.toThrow(/401/);

    const promoted = await api.patch(`/api/v1/users/${crew.id}`, { role: "ADMIN", zoneId: null, active: true });
    expect(User.parse(promoted.body)).toMatchObject({ role: "ADMIN", zoneId: null, active: true });
  });

  it("stops admins from deactivating or demoting themselves", async () => {
    const { admin, api, zoneId } = await setup();
    for (const body of [{ active: false }, { role: "CREW", zoneId }]) {
      const res = await api.patch(`/api/v1/users/${admin.user.id}`, body);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe("CONFLICT");
    }
  });

  it("answers 404 for unknown users and is ADMIN-only", async () => {
    const { app, api, as, zoneId } = await setup();
    expect((await api.patch(`/api/v1/users/${randomUUID()}`, { name: "x" })).status).toBe(404);
    const crew = as((await signedIn(app, { role: "CREW", zoneId })).cookie);
    expect((await crew.get("/api/v1/users")).status).toBe(403);
    expect((await crew.post("/api/v1/users", { name: "x", email: "x@test.my", password: "secret123", role: "ADMIN" })).status).toBe(403);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @pothole/server -- users-admin`
Expected: FAIL — `POST /api/v1/users` answers `404 Route not found`.

- [ ] **Step 3: Create `server/src/http/routes/users.ts`**

```ts
import { CreateUserRequest, UpdateUserRequest, type UserListResponse } from "@pothole/shared";
import { Router } from "express";
import { toUser } from "../../portal/serializers";
import { createUser, updateUser } from "../../portal/users";
import type { AppDeps } from "../app";
import { currentUser, requireAuth, requireRole } from "../user-auth";
import { parseId, parseOr400 } from "../validate";

export function usersRouter(deps: AppDeps): Router {
  const router = Router();
  router.use(requireAuth(deps), requireRole("ADMIN"));

  router.get("/", async (_req, res) => {
    const users = await deps.prisma.user.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    res.json({ items: users.map(toUser) } satisfies UserListResponse);
  });

  router.post("/", async (req, res) => {
    const body = parseOr400(CreateUserRequest, req.body);
    res.status(201).json(toUser(await createUser(deps.prisma, body)));
  });

  router.patch("/:id", async (req, res) => {
    const id = parseId(req.params.id, "User");
    const body = parseOr400(UpdateUserRequest, req.body);
    res.json(toUser(await updateUser(deps.prisma, currentUser(res), id, body)));
  });

  return router;
}
```

- [ ] **Step 4: Mount it in `server/src/http/app.ts`**

Add `import { usersRouter } from "./routes/users";` and, directly above `app.use("/api", (_req, res) => {`:
```ts
  app.use("/api/v1/users", usersRouter(deps));
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npm test -w @pothole/server -- users-admin`
Expected: PASS (5 tests).

- [ ] **Step 6: Type-check and commit**

Run: `npm run typecheck -w @pothole/server`
Expected: exits 0.

```bash
git add server/src server/test
git commit -m "feat(server): add user administration endpoints"
```

---

### Task 15: Live events over SSE (+ `report.created` from ingestion)

**Files:**
- Create: `server/src/http/routes/events.ts`, `server/test/helpers/sse.ts`
- Modify: `server/src/http/routes/device.ts`, `server/src/http/app.ts`
- Test: `server/test/integration/events.test.ts`

Wire format (contract): `event: <type>\ndata: <JSON of data>\n\n`. The stream opens with `retry: 5000` and a `: connected` comment, then sends `: keepalive` every `SSE_KEEPALIVE_MS` (25 s default — Cloudflare drops idle connections at ~100 s). Headers disable proxy buffering and transformation (`Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no`). Supertest buffers whole responses, so SSE tests read a real socket with `openSse`.

- [ ] **Step 1: Create `server/test/helpers/sse.ts`**

```ts
import { once } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";

export interface SseClient {
  status: number;
  headers: http.IncomingHttpHeaders;
  /** Resolves with everything received so far once `predicate` holds. */
  waitFor(predicate: (text: string) => boolean, timeoutMs?: number): Promise<string>;
  close(): Promise<void>;
}

export async function openSse(app: Express, cookie?: string): Promise<SseClient> {
  const server = app.listen(0);
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  const req = http.get({ host: "127.0.0.1", port, path: "/api/v1/events", headers: cookie ? { Cookie: cookie } : {} });
  const [res] = (await once(req, "response")) as [http.IncomingMessage];

  let text = "";
  const listeners = new Set<() => void>();
  res.setEncoding("utf8");
  res.on("data", (chunk: string) => {
    text += chunk;
    for (const listener of [...listeners]) listener();
  });
  res.on("error", () => undefined); // socket reset on close()

  return {
    status: res.statusCode ?? 0,
    headers: res.headers,
    waitFor(predicate, timeoutMs = 2_000) {
      return new Promise((resolve, reject) => {
        const finish = () => {
          clearTimeout(timer);
          listeners.delete(check);
        };
        const check = () => {
          if (predicate(text)) {
            finish();
            resolve(text);
          }
        };
        const timer = setTimeout(() => {
          finish();
          reject(new Error(`SSE wait timed out; received: ${JSON.stringify(text)}`));
        }, timeoutMs);
        listeners.add(check);
        check();
      });
    },
    async close() {
      req.destroy();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
```

- [ ] **Step 2: Write the failing test `server/test/integration/events.test.ts`**

```ts
import { randomUUID } from "node:crypto";
import { LiveEvent } from "@pothole/shared";
import { describe, expect, it, vi } from "vitest";
import { createTestDevice, makeApp } from "../helpers/app";
import { signedIn } from "../helpers/auth";
import { createZone } from "../helpers/portal";
import { postReport, reportData } from "../helpers/reports";
import { openSse } from "../helpers/sse";

const connected = (t: string) => t.includes(": connected");

describe("GET /api/v1/events", () => {
  it("requires sign-in", async () => {
    const { app } = await makeApp();
    const sse = await openSse(app);
    expect(sse.status).toBe(401);
    await sse.close();
  });

  it("streams with proxy-safe headers and sends keepalive comments", async () => {
    const { app } = await makeApp({ sseKeepaliveMs: 50 });
    const { cookie } = await signedIn(app);
    const sse = await openSse(app, cookie);
    try {
      expect(sse.status).toBe(200);
      expect(sse.headers["content-type"]).toMatch(/^text\/event-stream/);
      expect(sse.headers["cache-control"]).toBe("no-cache, no-transform");
      expect(sse.headers["x-accel-buffering"]).toBe("no");
      await sse.waitFor(connected);
      await sse.waitFor((t) => (t.match(/: keepalive\n\n/g) ?? []).length >= 2);
    } finally {
      await sse.close();
    }
  });

  it("delivers published events in SSE wire format and unsubscribes on disconnect", async () => {
    const { app, events } = await makeApp();
    const { cookie } = await signedIn(app);
    const sse = await openSse(app, cookie);
    const potholeId = randomUUID();
    await sse.waitFor(connected);
    events.publish({ type: "pothole.updated", data: { potholeId, status: "VERIFIED" } });
    const text = await sse.waitFor((t) => t.includes("event: pothole.updated"));
    expect(text).toContain(`event: pothole.updated\ndata: {"potholeId":"${potholeId}","status":"VERIFIED"}\n\n`);
    await sse.close();
    await vi.waitFor(() => expect(events.size).toBe(0));
  });

  it("sends crew only events about their own jobs", async () => {
    const { app, events } = await makeApp();
    const crew = await signedIn(app, { role: "CREW", zoneId: await createZone() });
    const sse = await openSse(app, crew.cookie);
    const [hidden, visible] = [randomUUID(), randomUUID()];
    try {
      await sse.waitFor(connected);
      events.publish({ type: "pothole.updated", data: { potholeId: hidden, status: "VERIFIED" } });
      events.publish({ type: "pothole.updated", data: { potholeId: visible, status: "IN_REPAIR" } }, [crew.user.id]);
      const text = await sse.waitFor((t) => t.includes(visible));
      expect(text).not.toContain(hidden);
    } finally {
      await sse.close();
    }
  });

  it("emits report.created once per new device report", async () => {
    const { app, events } = await makeApp();
    const { cookie } = await signedIn(app);
    const { key } = await createTestDevice();
    const sse = await openSse(app, cookie);
    try {
      await sse.waitFor(connected);
      const data = reportData({ accel: { peakG: 4 } });
      const res = await postReport(app, key, data);
      const text = await sse.waitFor((t) => t.includes("event: report.created"));
      const json = /event: report\.created\ndata: (.*)\n/.exec(text)![1]!;
      expect(LiveEvent.parse({ type: "report.created", data: JSON.parse(json) })).toEqual({
        type: "report.created",
        data: { reportId: res.body.reportId, potholeId: res.body.potholeId, isNewPothole: true, severityLevel: "CRITICAL" },
      });

      expect((await postReport(app, key, data)).status).toBe(200); // duplicate: no event
      const sentinel = randomUUID();
      events.publish({ type: "pothole.updated", data: { potholeId: sentinel, status: "NEW" } });
      const all = await sse.waitFor((t) => t.includes(sentinel));
      expect(all.match(/event: report\.created/g)).toHaveLength(1);
    } finally {
      await sse.close();
    }
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npm test -w @pothole/server -- integration/events`
Expected: FAIL — `/api/v1/events` answers `404` (`expected 404 to be 401`).

- [ ] **Step 4: Create `server/src/http/routes/events.ts`**

```ts
import { Router } from "express";
import type { AppDeps } from "../app";
import { currentUser, requireAuth } from "../user-auth";

export function eventsRouter(deps: AppDeps): Router {
  const router = Router();

  router.get("/", requireAuth(deps), (_req, res) => {
    const user = currentUser(res);
    res.status(200).set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders();
    res.write("retry: 5000\n: connected\n\n");

    const unsubscribe = deps.events.subscribe(({ event, crewIds }) => {
      if (user.role !== "ADMIN" && !crewIds.includes(user.id)) return;
      res.write(`event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`);
    });
    // Comments keep Cloudflare/Traefik from closing an idle stream (~100 s at Cloudflare).
    const keepalive = setInterval(() => res.write(": keepalive\n\n"), deps.sseKeepaliveMs);

    res.on("close", () => {
      clearInterval(keepalive);
      unsubscribe();
    });
  });

  return router;
}
```

- [ ] **Step 5: Emit `report.created` from `server/src/http/routes/device.ts`**

In the `router.post("/reports", …)` handler, directly above `res.status(result.duplicate ? 200 : 201).json({`, add:
```ts
    if (!result.duplicate && result.potholeId) {
      const pothole = await deps.prisma.pothole.findUniqueOrThrow({
        where: { id: result.potholeId },
        select: { severityLevel: true, assignedToId: true },
      });
      deps.events.publish(
        {
          type: "report.created",
          data: {
            reportId: result.reportId,
            potholeId: result.potholeId,
            isNewPothole: result.isNewPothole,
            severityLevel: pothole.severityLevel,
          },
        },
        pothole.assignedToId ? [pothole.assignedToId] : [],
      );
    }
```
(Suppressed reports have no pothole and emit nothing; duplicates emit nothing.)

- [ ] **Step 6: Mount it in `server/src/http/app.ts`**

Add `import { eventsRouter } from "./routes/events";` and, directly above `app.use("/api", (_req, res) => {`:
```ts
  app.use("/api/v1/events", eventsRouter(deps));
```

- [ ] **Step 7: Run test to verify it passes**

Run: `npm test -w @pothole/server -- integration/events`
Expected: PASS (5 tests).

- [ ] **Step 8: Run the device ingestion suites (regression) and type-check**

Run: `npm test -w @pothole/server -- report grouping zones && npm run typecheck -w @pothole/server`
Expected: all PASS; tsc exits 0.

- [ ] **Step 9: Commit**

```bash
git add server/src server/test
git commit -m "feat(server): add authenticated SSE event stream with keepalive"
```

---

### Task 16: Serve the built SPA (single-container deploy) and allow map tiles in the CSP

**Files:**
- Create: `server/src/http/spa.ts`
- Modify: `server/src/http/app.ts`
- Test: `server/test/integration/spa.test.ts`

When `WEB_DIST_DIR` is set (Plan 6's Dockerfile points it at the Vite build), Express serves the static files and answers every other non-`/api` GET with `index.html` so client-side routes deep-link. `/api/*` keeps its JSON 404. Helmet's default CSP blocks remote images, so `img-src` adds OSM tiles (Plan 5b uses `https://tile.openstreetmap.org`) and `blob:` (photo previews before upload).

- [ ] **Step 1: Write the failing test `server/test/integration/spa.test.ts`**

```ts
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { makeApp } from "../helpers/app";

async function webDist(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "pothole-web-"));
  await writeFile(join(dir, "index.html"), "<!doctype html><title>Pothole Portal</title>");
  await mkdir(join(dir, "assets"));
  await writeFile(join(dir, "assets", "app.js"), "console.log('app');");
  return dir;
}

describe("SPA serving", () => {
  it("serves index.html for / and for client-side routes", async () => {
    const { app } = await makeApp({ webDistDir: await webDist() });
    for (const path of ["/", "/potholes/6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b", "/jobs"]) {
      const res = await request(app).get(path);
      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toMatch(/text\/html/);
      expect(res.headers["cache-control"]).toBe("no-cache");
      expect(res.text).toContain("Pothole Portal");
    }
  });

  it("serves static assets", async () => {
    const { app } = await makeApp({ webDistDir: await webDist() });
    const res = await request(app).get("/assets/app.js");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/javascript/);
  });

  it("keeps JSON 404s for /api and does not answer non-GET requests", async () => {
    const { app } = await makeApp({ webDistDir: await webDist() });
    const api = await request(app).get("/api/v1/nope");
    expect(api.status).toBe(404);
    expect(api.body.error.code).toBe("NOT_FOUND");
    expect((await request(app).post("/potholes")).status).toBe(404);
  });

  it("allows OSM tiles and blob previews in the content security policy", async () => {
    const { app } = await makeApp({ webDistDir: await webDist() });
    const res = await request(app).get("/");
    expect(res.headers["content-security-policy"]).toContain("img-src 'self' data: blob: https://tile.openstreetmap.org");
  });

  it("serves no SPA when WEB_DIST_DIR is unset", async () => {
    const { app } = await makeApp();
    expect((await request(app).get("/")).status).toBe(404);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @pothole/server -- spa`
Expected: FAIL — `GET /` answers 404 and the CSP lacks the tile host.

- [ ] **Step 3: Create `server/src/http/spa.ts`**

```ts
import { resolve } from "node:path";
import express, { Router } from "express";

/** Static web build + index.html fallback for client-side routes. Never answers /api or non-GET requests. */
export function spaRouter(dir: string): Router {
  const root = resolve(dir);
  const router = Router();
  router.use(express.static(root, { index: false }));
  router.use((req, res, next) => {
    const isApi = req.path === "/api" || req.path.startsWith("/api/");
    if ((req.method !== "GET" && req.method !== "HEAD") || isApi) {
      next();
      return;
    }
    res.set("Cache-Control", "no-cache");
    res.sendFile("index.html", { root });
  });
  return router;
}
```

- [ ] **Step 4: Update `server/src/http/app.ts`**

Add `import { spaRouter } from "./spa";` to the imports. Replace `app.use(helmet());` with:
```ts
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          // OSM map tiles (Plan 5b) and blob: previews of photos picked for upload.
          "img-src": ["'self'", "data:", "blob:", "https://tile.openstreetmap.org"],
        },
      },
    }),
  );
```
and replace `app.use(errorHandler);` with:
```ts
  if (deps.webDistDir) app.use(spaRouter(deps.webDistDir));
  app.use(errorHandler);
```

After this task `createApp` reads, in order: helmet, cookie parser, health, device, `express.json`, auth, potholes, photos, stats, devices, zones, ignore-zones, users, events, the `/api` JSON 404, the SPA (optional), the error handler.

- [ ] **Step 5: Run test to verify it passes**

Run: `npm test -w @pothole/server -- spa`
Expected: PASS (5 tests).

- [ ] **Step 6: Type-check and commit**

Run: `npm run typecheck -w @pothole/server`
Expected: exits 0.

```bash
git add server/src server/test
git commit -m "feat(server): serve the built web SPA and allow OSM tiles in the CSP"
```

---

### Task 17: Documentation, full verification and smoke test

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Append a portal section to `README.md`**

````markdown
## Portal API
Contract: `shared/src/portal-api.ts` (Zod schemas shared with the web app). Overview: spec section 6.

Extra settings in `server/.env` (see `server/.env.example`; never commit or print the real file):
- `JWT_SECRET` — required, at least 32 random characters.
- `COOKIE_SECURE` — default `true`; set `false` only for local plain-http development.
- `LOGIN_RATE_LIMIT_PER_MIN` (5), `SSE_KEEPALIVE_MS` (25000; keep well under Cloudflare's ~100 s idle timeout), `TIMEZONE` (`Asia/Kuala_Lumpur`).
- `WEB_DIST_DIR` — directory of the built web app; when set, the server also serves the SPA.

Create the first admin (password is prompted, piped or read from `NEW_USER_PASSWORD`; it is never echoed):
```bash
# PowerShell / Windows Terminal (hidden prompt)
npm run user:create -w @pothole/server -- --email admin@example.my --name "Admin" --role ADMIN
# Git Bash
read -rs PW && printf '%s\n' "$PW" | npm run user:create -w @pothole/server -- --email admin@example.my --name "Admin" --role ADMIN; unset PW
```
In a container, run `npx tsx scripts/create-user.ts --email … --name … --role ADMIN` from the server directory with the production environment loaded.
````

- [ ] **Step 2: Full verification**

Run: `npm test && npm run typecheck`
Expected: every shared and server test PASSES (Plan 1 suites plus this plan's: shared portal-api 15, transitions 144, auth unit 6, env 3, bus 2, and the integration suites auth 9, create-user-cli 3, potholes-list 7, pothole-detail 6, transitions 48, notes-photos 9, stats 3, devices-admin 6, zones-admin 8, users-admin 5, events 5, spa 5); tsc exits 0 for both workspaces.

- [ ] **Step 3: Smoke-test against the dev server**

Terminal 1:
```bash
npm run db:migrate -w @pothole/server
npm run dev -w @pothole/server
```
Terminal 2 (Git Bash; uses the admin from Task 6 and a device key from `npm run device:create -w @pothole/server -- --name "Smoke Car"`):
```bash
JAR="$(mktemp)"
read -rs PW && printf '{"email":"admin@example.my","password":"%s"}' "$PW" | curl -s -c "$JAR" -H 'Content-Type: application/json' --data-binary @- localhost:3000/api/v1/auth/login; unset PW; echo
curl -s -b "$JAR" localhost:3000/api/v1/auth/me; echo
curl -s -N -b "$JAR" --max-time 40 localhost:3000/api/v1/events &
curl -s -X POST localhost:3000/api/v1/device/reports -H "X-Device-Key: <KEY>" \
  -F 'data={"clientReportId":"9b2e7c1a-4d3f-4a6b-8c9d-0e1f2a3b4c5d","gps":{"lat":3.139,"lng":101.6869,"speedKmh":30},"accel":{"peakG":2.7}}' \
  -F "photo=@photo.jpg;type=image/jpeg"; echo
curl -s -b "$JAR" "localhost:3000/api/v1/potholes?pageSize=5"; echo
wait
```
Expected: login and `/auth/me` print `{"user":{…,"role":"ADMIN",…}}`; the event stream prints `retry: 5000`, `: connected`, then `event: report.created` with the new ids right after the device POST, then `: keepalive` every 25 s until curl stops at 40 s; the pothole list shows the new pothole with a `thumbnailUrl`. Stop the server with Ctrl+C (it exits promptly even with the SSE client attached).

- [ ] **Step 4: Commit**

```bash
git add README.md
git commit -m "docs: document portal API settings and first admin creation"
```

---

## Spec Coverage (Plan 3)

| Requirement | Task(s) |
|---|---|
| §3 Note model (+ thumbPath) and migration without PostGIS drops | 2 |
| §4.5 transition table, 409 INVALID_TRANSITION, audit + timestamps, crew-in-zone, proof photo | 3, 9, 10 |
| §6 auth: login (bcrypt 12, 8 h JWT httpOnly/Secure/SameSite=Lax cookie), logout, me, 5/min/IP | 4, 5 |
| First ADMIN via `npm run user:create` (password never echoed) | 6 |
| §6 potholes: list (filters, sort, paging, bbox, crew scope), detail (reports, AI, notes), transition, bulk, notes, audit | 7, 8, 9, 10 |
| §6/§10 photos only via authenticated streaming | 10 |
| §6/§8 dashboard KPIs, charts, attention lists | 11 |
| §6 devices (register key once, disable, rotate) | 12 |
| §6 zones + ignore zones (GeoJSON in/out via PostGIS) | 13 |
| §6 users (create, role, zone, deactivate, reset password) | 6, 14 |
| §6 SSE: report.created, pothole.updated, ai.analyzed hook (`AppDeps.events`), 25 s keepalive, no-buffering headers | 5, 9, 10, 15 |
| §2/§13 SPA served by Express in production | 16 |
| §10 role/ownership enforced in queries; crew cannot read others' jobs or verify/reject | 5, 7–10, 15 |
| §11 Supertest integration tests per endpoint group incl. authorization boundaries | 5–16 |

**Hand-off to Plan 2 (AI):** publish results with `deps.events.publish({ type: "ai.analyzed", data: { potholeId, reportId, aiVerdict } }, pothole.assignedToId ? [pothole.assignedToId] : [])`; keep the spec's `AiAnalysis` table/column names so `loadAiAnalyses` picks results up, and add a detail test that inserts an analysis row and expects `reports[n].ai` to be filled. **Hand-off to Plan 6 (deploy):** set `JWT_SECRET`, `WEB_DIST_DIR`, leave `COOKIE_SECURE` unset (true).
