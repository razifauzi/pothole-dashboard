import {
  PotholeStatus,
  type ActorType,
  type AuditAction,
  type AuditEvent,
  type BulkTransitionRequest,
  type BulkTransitionResponse,
  type DashboardStats,
  type Device,
  type LiveEvent,
  type Note,
  type PotholeDetail,
  type PotholeListQuery,
  type PotholeListResponse,
  type PotholeSummary,
  type TransitionRequest,
  type User,
} from "@pothole/shared";
import { canTransition } from "@/lib/transitions";
import { pointInPolygon } from "./geo";
import { priorityScore } from "./priority";
import { between, pick, type Rand } from "./random";
import {
  buildAnalysis, buildReport, DAY_MS, MINUTE_MS, SEVERITY_POOL, ZONE_DEFS,
  type DeviceRecord, type MockDb, type PotholeRecord, type UserRecord,
} from "./seed";

export type Actor = Pick<User, "id" | "name" | "role">;
export interface DbFailure {
  ok: false;
  status: number;
  code: string;
  message: string;
  fields?: Record<string, string>;
}
export type DbResult<T> = { ok: true; value: T } | DbFailure;

export const SLA_DAYS = 14;
export const OFFLINE_AFTER_MS = 30 * MINUTE_MS;

const ok = <T,>(value: T): DbResult<T> => ({ ok: true, value });
const fail = (status: number, code: string, message: string, fields?: Record<string, string>): DbFailure => ({
  ok: false, status, code, message, fields,
});
const iso = (ms: number) => new Date(ms).toISOString();
const isOpen = (p: PotholeRecord) => p.status !== "FIXED" && p.status !== "REJECTED";

function recordAudit(
  db: MockDb,
  potholeId: string,
  actor: { id: string; name: string } | null,
  actorType: ActorType,
  action: AuditAction,
  oldValue: unknown,
  newValue: unknown,
  now: number,
): void {
  db.audit.push({
    id: crypto.randomUUID(), potholeId, actorType, actorId: actor?.id ?? null, actorName: actor?.name ?? null,
    action, oldValue, newValue, createdAt: iso(now),
  });
}

// ---------- read models ----------
export function toSummary(db: MockDb, p: PotholeRecord): PotholeSummary {
  const { measurementMethod: _method, measurementConfidence: _confidence, ...rest } = p;
  const latest = db.reports.filter((r) => r.potholeId === p.id).at(-1);
  return {
    ...rest,
    zoneName: db.zones.find((z) => z.id === p.zoneId)?.name ?? null,
    assignedToName: db.users.find((u) => u.id === p.assignedToId)?.name ?? null,
    thumbnailUrl: latest?.thumbUrl ?? null,
  };
}

export function toDetail(db: MockDb, p: PotholeRecord): PotholeDetail {
  return {
    ...toSummary(db, p),
    measurementMethod: p.measurementMethod,
    measurementConfidence: p.measurementConfidence,
    reports: db.reports.filter((r) => r.potholeId === p.id).map(({ potholeId: _id, ...r }) => r).reverse(),
    notes: db.notes.filter((n) => n.potholeId === p.id).map(({ potholeId: _id, ...n }) => n),
  };
}

export function toDevice(db: MockDb, d: DeviceRecord, now: number): Device {
  return {
    ...d,
    online: d.lastSeenAt !== null && now - Date.parse(d.lastSeenAt) < OFFLINE_AFTER_MS,
    reports24h: db.reports.filter((r) => r.deviceId === d.id && Date.parse(r.receivedAt) >= now - DAY_MS).length,
  };
}

export function publicUser({ password: _password, ...user }: UserRecord): User {
  return user;
}

/** undefined when missing or not visible to the actor (CREW sees only own assignments). */
export function findPothole(db: MockDb, actor: Actor, id: string): PotholeRecord | undefined {
  const p = db.potholes.find((x) => x.id === id);
  return p && (actor.role === "ADMIN" || p.assignedToId === actor.id) ? p : undefined;
}

export function listPotholes(db: MockDb, actor: Actor, q: PotholeListQuery): PotholeListResponse {
  const { status, severity, zoneId, aiVerdict, recurring, from, to, bbox, sort, page, pageSize } = q;
  const search = q.q?.toLowerCase();
  let items = db.potholes.filter((p) => actor.role === "ADMIN" || p.assignedToId === actor.id);
  if (status) items = items.filter((p) => p.status === status);
  if (severity) items = items.filter((p) => p.severityLevel === severity);
  if (zoneId) items = items.filter((p) => p.zoneId === zoneId);
  if (aiVerdict) items = items.filter((p) => p.aiVerdict === aiVerdict);
  if (recurring !== undefined) items = items.filter((p) => p.isRecurring === recurring);
  if (from) items = items.filter((p) => p.firstReportedAt.slice(0, 10) >= from);
  if (to) items = items.filter((p) => p.firstReportedAt.slice(0, 10) <= to);
  if (search) {
    items = items.filter((p) => {
      const zoneName = db.zones.find((z) => z.id === p.zoneId)?.name ?? "";
      return p.id.startsWith(search) || (p.address ?? "").toLowerCase().includes(search) || zoneName.toLowerCase().includes(search);
    });
  }
  if (bbox) {
    const [minLng, minLat, maxLng, maxLat] = bbox.split(",").map(Number) as [number, number, number, number];
    items = items.filter((p) => p.lng >= minLng && p.lng <= maxLng && p.lat >= minLat && p.lat <= maxLat);
  }
  const compare =
    sort === "newest"
      ? (a: PotholeRecord, b: PotholeRecord) => b.lastReportedAt.localeCompare(a.lastReportedAt)
      : sort === "oldest"
        ? (a: PotholeRecord, b: PotholeRecord) => a.firstReportedAt.localeCompare(b.firstReportedAt)
        : (a: PotholeRecord, b: PotholeRecord) => b.priorityScore - a.priorityScore;
  const sorted = [...items].sort(compare);
  const start = (page - 1) * pageSize;
  return { items: sorted.slice(start, start + pageSize).map((p) => toSummary(db, p)), total: sorted.length, page, pageSize };
}

export function getAudit(db: MockDb, actor: Actor, potholeId: string): DbResult<AuditEvent[]> {
  if (!findPothole(db, actor, potholeId)) return fail(404, "NOT_FOUND", "Pothole not found");
  return ok(db.audit.filter((a) => a.potholeId === potholeId).map(({ potholeId: _id, ...a }) => a).reverse());
}

// ---------- mutations ----------
function hasProofPhoto(db: MockDb, p: PotholeRecord): boolean {
  const repairStarted =
    db.audit
      .filter((a) => a.potholeId === p.id && a.action === "STATUS_CHANGED" && (a.newValue as { status?: string } | null)?.status === "IN_REPAIR")
      .at(-1)?.createdAt ?? p.firstReportedAt;
  return db.notes.some((n) => n.potholeId === p.id && n.photoUrl !== null && n.createdAt >= repairStarted);
}

export function transitionPothole(
  db: MockDb,
  actor: Actor,
  id: string,
  req: TransitionRequest,
  now: number = Date.now(),
): DbResult<PotholeSummary> {
  const p = findPothole(db, actor, id);
  if (!p) return fail(404, "NOT_FOUND", "Pothole not found");
  const from = p.status;
  if (!canTransition(from, req.to, { role: actor.role, isAssignee: p.assignedToId === actor.id })) {
    return canTransition(from, req.to, { role: "ADMIN", isAssignee: false })
      ? fail(403, "FORBIDDEN", "You are not allowed to make this change")
      : fail(409, "INVALID_TRANSITION", `Cannot move a pothole from ${from} to ${req.to}`);
  }
  let crewName: string | null = null;
  if (req.to === "ASSIGNED") {
    const crew = db.users.find((u) => u.id === req.assignedToId && u.role === "CREW" && u.active);
    if (!crew) return fail(400, "VALIDATION_ERROR", "Choose an active crew member", { assignedToId: "Unknown or inactive crew member" });
    if (crew.zoneId === null || crew.zoneId !== p.zoneId) {
      return fail(409, "CREW_NOT_IN_ZONE", `${crew.name} does not cover this pothole's zone`);
    }
    crewName = crew.name;
  }
  if (req.to === "REJECTED" && !req.rejectionReason) {
    return fail(400, "VALIDATION_ERROR", "Choose a rejection reason", { rejectionReason: "Required" });
  }
  if (req.to === "FIXED" && !hasProofPhoto(db, p)) {
    return fail(409, "PROOF_PHOTO_REQUIRED", "Add a note with a photo of the repair before marking it fixed");
  }

  const at = iso(now);
  p.status = req.to;
  switch (req.to) {
    case "VERIFIED":
      if (from === "NEW") {
        p.verifiedAt = at;
      } else {
        recordAudit(db, p.id, actor, "USER", "UNASSIGNED", { assignedToId: p.assignedToId }, null, now);
        p.assignedToId = null;
        p.assignedAt = null;
      }
      break;
    case "ASSIGNED":
      p.assignedToId = req.assignedToId ?? null;
      p.assignedAt = at;
      recordAudit(db, p.id, actor, "USER", "ASSIGNED", null, { assignedToId: p.assignedToId, assignedToName: crewName }, now);
      break;
    case "FIXED":
      p.fixedAt = at;
      break;
    case "REJECTED":
      p.rejectionReason = req.rejectionReason ?? null;
      break;
    case "NEW":
      Object.assign(p, { rejectionReason: null, assignedToId: null, assignedAt: null, verifiedAt: null, fixedAt: null });
      break;
    case "IN_REPAIR":
      break;
  }
  recordAudit(
    db, p.id, actor, "USER", req.to === "NEW" ? "REOPENED" : "STATUS_CHANGED",
    { status: from }, req.rejectionReason ? { status: req.to, rejectionReason: req.rejectionReason } : { status: req.to }, now,
  );
  return ok(toSummary(db, p));
}

export function bulkTransition(db: MockDb, actor: Actor, req: BulkTransitionRequest, now: number = Date.now()): BulkTransitionResponse {
  const result: BulkTransitionResponse = { updated: [], failed: [] };
  for (const id of req.ids) {
    const r = transitionPothole(db, actor, id, { to: req.to, assignedToId: req.assignedToId, rejectionReason: req.rejectionReason }, now);
    if (r.ok) result.updated.push(id);
    else result.failed.push({ id, code: r.code, message: r.message });
  }
  return result;
}

export function addNote(db: MockDb, actor: Actor, potholeId: string, text: string, photoUrl: string | null, now: number = Date.now()): DbResult<Note> {
  if (!findPothole(db, actor, potholeId)) return fail(404, "NOT_FOUND", "Pothole not found");
  const note: Note = { id: crypto.randomUUID(), authorId: actor.id, authorName: actor.name, text, photoUrl, createdAt: iso(now) };
  db.notes.push({ ...note, potholeId });
  recordAudit(db, potholeId, actor, "USER", "NOTE_ADDED", null, { text, hasPhoto: photoUrl !== null }, now);
  return ok(note);
}

// ---------- dashboard ----------
export function dashboardStats(db: MockDb, now: number = Date.now()): DashboardStats {
  const open = db.potholes.filter(isOpen);
  const today = iso(now).slice(0, 10); // UTC day, like reportsPerDay and the `from` filter
  const fixed = db.potholes.filter((p) => p.fixedAt !== null);
  const avgDays = fixed.length
    ? fixed.reduce((sum, p) => sum + (Date.parse(p.fixedAt!) - Date.parse(p.firstReportedAt)), 0) / fixed.length / DAY_MS
    : null;
  const days = Array.from({ length: 30 }, (_, i) => iso(now - (29 - i) * DAY_MS).slice(0, 10));
  const perDay = new Map<string, number>(days.map((d) => [d, 0]));
  for (const r of db.reports) {
    const day = r.receivedAt.slice(0, 10);
    const count = perDay.get(day);
    if (count !== undefined) perDay.set(day, count + 1);
  }
  const byZone = new Map<string | null, number>();
  for (const p of open) byZone.set(p.zoneId, (byZone.get(p.zoneId) ?? 0) + 1);
  const byPriority = [...open].sort((a, b) => b.priorityScore - a.priorityScore);
  const top10 = (list: PotholeRecord[]) => list.slice(0, 10).map((p) => toSummary(db, p));

  return {
    kpis: {
      open: open.length,
      newToday: db.potholes.filter((p) => p.firstReportedAt.slice(0, 10) === today).length,
      criticalOpen: open.filter((p) => p.severityLevel === "CRITICAL").length,
      avgDaysToFix: avgDays === null ? null : Math.round(avgDays * 10) / 10,
      overdue: open.filter((p) => now - Date.parse(p.firstReportedAt) > SLA_DAYS * DAY_MS).length,
      devicesOffline: db.devices.filter((d) => d.active && !toDevice(db, d, now).online).length,
    },
    slaDays: SLA_DAYS,
    reportsPerDay: days.map((date) => ({ date, count: perDay.get(date) ?? 0 })),
    openByZone: [...byZone]
      .map(([zoneId, count]) => ({ zoneId, zoneName: db.zones.find((z) => z.id === zoneId)?.name ?? "Unzoned", count }))
      .sort((a, b) => b.count - a.count),
    statusBreakdown: PotholeStatus.options.map((status) => ({ status, count: db.potholes.filter((p) => p.status === status).length })),
    topPriority: top10(byPriority),
    needsReview: top10(byPriority.filter((p) => p.aiVerdict === "NEEDS_REVIEW")),
    recurring: top10(byPriority.filter((p) => p.isRecurring)),
  };
}

// ---------- live simulation ----------
/** A device reports a pothole: half the time on an open pothole, otherwise a new one inside a random zone. */
export function simulateReport(db: MockDb, rand: Rand, now: number = Date.now()): LiveEvent {
  const activeDevices = db.devices.filter((d) => d.active);
  const device = pick(rand, activeDevices.length > 0 ? activeDevices : db.devices);
  device.lastSeenAt = iso(now);
  const open = db.potholes.filter(isOpen);
  const existing = open.length > 0 && rand() < 0.5 ? pick(rand, open) : null;

  let pothole: PotholeRecord;
  if (existing) {
    pothole = existing;
  } else {
    const [minLng, minLat, maxLng, maxLat] = pick(rand, ZONE_DEFS).rect;
    const lat = between(rand, minLat, maxLat);
    const lng = between(rand, minLng, maxLng);
    pothole = {
      id: crypto.randomUUID(), lat, lng,
      zoneId: db.zones.find((z) => pointInPolygon(lat, lng, z.boundary))?.id ?? null,
      address: `Near ${lat.toFixed(4)}, ${lng.toFixed(4)}`,
      status: "NEW", rejectionReason: null, severityLevel: pick(rand, SEVERITY_POOL),
      lengthCm: null, widthCm: null, depthCm: null, areaCm2: null, measurementMethod: null, measurementConfidence: null,
      reportCount: 0, priorityScore: 0, aiVerdict: "PENDING", assignedToId: null, previousPotholeId: null, isRecurring: false,
      firstReportedAt: iso(now), lastReportedAt: iso(now), verifiedAt: null, assignedAt: null, fixedAt: null,
    };
    db.potholes.push(pothole);
  }

  const report = buildReport(rand, {
    potholeId: pothole.id, lat: pothole.lat, lng: pothole.lng, headingDeg: between(rand, 0, 359),
    severity: pothole.severityLevel, device, capturedAtMs: now - 5_000,
    ai: existing ? null : buildAnalysis(rand, "PENDING", pothole.severityLevel, now),
  });
  db.reports.push(report);
  pothole.reportCount += 1;
  pothole.lastReportedAt = report.capturedAt;
  if ((report.measurementConfidence ?? 0) > (pothole.measurementConfidence ?? -1)) {
    Object.assign(pothole, {
      lengthCm: report.lengthCm, widthCm: report.widthCm, depthCm: report.depthCm, areaCm2: report.areaCm2,
      measurementMethod: report.measurementMethod, measurementConfidence: report.measurementConfidence,
    });
  }
  pothole.priorityScore = priorityScore(pothole, now);
  recordAudit(db, pothole.id, { id: device.id, name: device.name }, "DEVICE", existing ? "REPORT_ADDED" : "CREATED", null, { reportId: report.id }, now);
  return {
    type: "report.created",
    data: { reportId: report.id, potholeId: pothole.id, isNewPothole: !existing, severityLevel: pothole.severityLevel },
  };
}
