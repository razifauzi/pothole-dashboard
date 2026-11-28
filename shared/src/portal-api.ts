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
