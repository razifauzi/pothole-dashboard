import type {
  AiAnalysis,
  AiVerdict,
  AuditEvent,
  DamageType,
  Device,
  IgnoreZone,
  MeasurementMethod,
  Note,
  PotholeStatus,
  PotholeSummary,
  RejectionReason,
  Report,
  SeverityLevel,
  User,
  Zone,
} from "@pothole/shared";
import { rectPolygon } from "./geo";
import { placeholderPhoto } from "./photos";
import { priorityScore } from "./priority";
import { between, createRand, intBetween, pick, seededUuid, type Rand } from "./random";

// ---------- Stored shapes (derived fields such as zoneName are computed on read in db.ts) ----------
export type PotholeRecord = Omit<PotholeSummary, "zoneName" | "assignedToName" | "thumbnailUrl"> & {
  measurementMethod: MeasurementMethod | null;
  measurementConfidence: number | null;
};
export type ReportRecord = Report & { potholeId: string };
export type NoteRecord = Note & { potholeId: string };
export type AuditRecord = AuditEvent & { potholeId: string };
export type UserRecord = User & { password: string };
export type DeviceRecord = Omit<Device, "online" | "reports24h">;

export interface MockDb {
  users: UserRecord[];
  zones: Zone[];
  ignoreZones: IgnoreZone[];
  devices: DeviceRecord[];
  potholes: PotholeRecord[];
  reports: ReportRecord[];
  notes: NoteRecord[];
  audit: AuditRecord[];
}

export const DEMO_PASSWORD = "demo1234";
export const MINUTE_MS = 60_000;
export const DAY_MS = 86_400_000;
const SEED = 20261128;

/** [minLng, minLat, maxLng, maxLat] */
export const ZONE_DEFS: readonly { name: string; rect: readonly [number, number, number, number] }[] = [
  { name: "KL City Centre", rect: [101.68, 3.135, 101.72, 3.165] },
  { name: "Bangsar", rect: [101.655, 3.11, 101.68, 3.135] },
  { name: "Cheras", rect: [101.72, 3.085, 101.76, 3.12] },
  { name: "Kepong", rect: [101.625, 3.195, 101.665, 3.225] },
];
const UNZONED_RECT = [101.6, 3.09, 101.64, 3.12] as const; // Petaling Jaya edge, outside every zone
const CREW_NAMES = ["Ahmad Faizal", "Tan Mei Ling", "Rajesh Kumar", "Siti Nurhaliza"];
const DEVICE_DEFS = [
  { name: "RapidKL Bus T407", firmware: "1.0.3", minutesAgo: 4, battery: 87 },
  { name: "DBKL Patrol Van 2", firmware: "1.0.3", minutesAgo: 12, battery: 64 },
  { name: "Grab Partner Car 11", firmware: "1.0.2", minutesAgo: 22, battery: 41 },
  { name: "Lorry WXY 2231", firmware: "0.9.8", minutesAgo: 190, battery: 12 },
] as const;
const STREETS = [
  "Jalan Ampang", "Jalan Tun Razak", "Jalan Bukit Bintang", "Jalan Sultan Ismail", "Jalan Maarof",
  "Jalan Bangsar", "Jalan Cheras", "Jalan Kepong", "Jalan Kuching", "Jalan Raja Laut",
];
export const SEVERITY_POOL: readonly SeverityLevel[] = ["LOW", "MEDIUM", "MEDIUM", "HIGH", "HIGH", "CRITICAL"];
const SEVERITY_SCORE: Record<SeverityLevel, [number, number]> = {
  LOW: [0.8, 1.4],
  MEDIUM: [1.6, 2.4],
  HIGH: [2.6, 3.4],
  CRITICAL: [3.6, 4.8],
};
const SIZE_FACTOR: Record<SeverityLevel, number> = { LOW: 0.6, MEDIUM: 0.85, HIGH: 1.1, CRITICAL: 1.4 };
const AUTO_METHODS: readonly MeasurementMethod[] = ["ULTRASONIC", "TOF", "VISION", "ACCEL_ESTIMATE"];
const METHOD_CONFIDENCE: Record<MeasurementMethod, [number, number]> = {
  ULTRASONIC: [0.8, 0.95],
  TOF: [0.75, 0.9],
  VISION: [0.4, 0.7],
  ACCEL_ESTIMATE: [0.2, 0.4],
  MANUAL: [0.9, 1],
};
const CONFIRMED_DESCRIPTIONS = [
  "Pothole with broken edges in the left wheel path; exposed aggregate and loose debris around the rim.",
  "Deep pothole holding standing water next to the lane marking; surrounding asphalt shows alligator cracking.",
  "Wide, shallow pothole spanning most of the lane; the edges are crumbling.",
  "Pothole along a utility trench seam where the previous patch has failed.",
];
const FALSE_POSITIVES: Record<RejectionReason, { damageType: DamageType; description: string }> = {
  SPEED_BUMP: { damageType: "SPEED_BUMP", description: "Painted speed hump across the lane; no surface damage visible." },
  MANHOLE: { damageType: "MANHOLE", description: "Manhole cover sitting slightly below road level; no pothole visible." },
  NOT_POTHOLE: { damageType: "CRACK", description: "Hairline longitudinal cracks only; no material loss." },
  DUPLICATE: { damageType: "POTHOLE", description: "Pothole already covered by a nearby ticket." },
  OTHER: { damageType: "OTHER", description: "Shadow from an overhead structure; road surface intact." },
};
const ADMIN_NOTES = ["Near a school entrance, please prioritise.", "Bus route, high traffic.", "Reported by a councillor as well."];
const STATUS_PATH: readonly PotholeStatus[] = ["NEW", "VERIFIED", "ASSIGNED", "IN_REPAIR", "FIXED"];

const iso = (ms: number) => new Date(ms).toISOString();
const round = (value: number, dp = 0) => Math.round(value * 10 ** dp) / 10 ** dp;
const repeat = <T,>(value: T, n: number): T[] => Array.from({ length: n }, () => value);

export function buildAnalysis(
  rand: Rand,
  verdict: AiVerdict,
  severity: SeverityLevel,
  atMs: number,
  reason: RejectionReason | null = null,
): AiAnalysis {
  const base = {
    provider: "anthropic",
    model: "claude-opus-5-5",
    isPothole: null,
    confidence: null,
    damageType: null,
    visualSeverity: null,
    photoQuality: null,
    description: null,
    analyzedAt: null,
  };
  switch (verdict) {
    case "PENDING":
      return { ...base, status: "PENDING" };
    case "UNAVAILABLE":
      return { ...base, status: "FAILED" };
    case "CONFIRMED":
      return {
        ...base,
        status: "DONE",
        isPothole: true,
        confidence: round(between(rand, 0.8, 0.97), 2),
        damageType: "POTHOLE",
        visualSeverity: severity,
        photoQuality: "GOOD",
        description: pick(rand, CONFIRMED_DESCRIPTIONS),
        analyzedAt: iso(atMs),
      };
    case "NEEDS_REVIEW":
      return {
        ...base,
        status: "DONE",
        isPothole: true,
        confidence: round(between(rand, 0.5, 0.65), 2),
        damageType: "DEPRESSION",
        visualSeverity: severity,
        photoQuality: "POOR",
        description: "Photo is motion-blurred; possible pothole or depression near the kerb. Needs a human look.",
        analyzedAt: iso(atMs),
      };
    case "SUSPECTED_FALSE": {
      const fp = FALSE_POSITIVES[reason ?? "OTHER"];
      return {
        ...base,
        status: "DONE",
        isPothole: false,
        confidence: round(between(rand, 0.75, 0.92), 2),
        damageType: fp.damageType,
        visualSeverity: "LOW",
        photoQuality: "GOOD",
        description: fp.description,
        analyzedAt: iso(atMs),
      };
    }
  }
}

export interface BuildReportInput {
  potholeId: string;
  lat: number;
  lng: number;
  headingDeg: number;
  severity: SeverityLevel;
  device: DeviceRecord;
  capturedAtMs: number;
  ai: AiAnalysis | null;
}

export function buildReport(rand: Rand, input: BuildReportInput): ReportRecord {
  const speedKmh = round(between(rand, 15, 60));
  const speedFactor = Math.min(2, Math.max(0.5, 30 / Math.max(speedKmh, 1)));
  const [scoreLo, scoreHi] = SEVERITY_SCORE[input.severity];
  const severityScore = round(between(rand, scoreLo, scoreHi), 2);
  const method = pick(rand, AUTO_METHODS);
  const [confLo, confHi] = METHOD_CONFIDENCE[method];
  const size = SIZE_FACTOR[input.severity];
  const lengthCm = round(between(rand, 25, 70) * size);
  const widthCm = round(between(rand, 15, 45) * size);
  const photo = placeholderPhoto(
    Math.floor(rand() * 1e9),
    `${input.device.name} · ${iso(input.capturedAtMs).slice(0, 16).replace("T", " ")} UTC`,
  );
  return {
    id: seededUuid(rand),
    clientReportId: seededUuid(rand),
    potholeId: input.potholeId,
    deviceId: input.device.id,
    deviceName: input.device.name,
    capturedAt: iso(input.capturedAtMs),
    receivedAt: iso(input.capturedAtMs + intBetween(rand, 1, 20) * 1000),
    lat: input.lat + between(rand, -0.00004, 0.00004),
    lng: input.lng + between(rand, -0.00004, 0.00004),
    gpsAccuracyM: round(between(rand, 2, 12), 1),
    headingDeg: round((input.headingDeg + between(rand, -10, 10) + 360) % 360),
    speedKmh,
    lowConfidenceLocation: false,
    trigger: "ACCEL_SPIKE",
    peakG: round(severityScore / speedFactor, 2),
    severityScore,
    severityLevel: input.severity,
    lengthCm,
    widthCm,
    depthCm: round(between(rand, 2, 12) * size),
    areaCm2: lengthCm * widthCm,
    measurementMethod: method,
    measurementConfidence: round(between(rand, confLo, confHi), 2),
    photoUrl: photo,
    thumbUrl: photo,
    ai: input.ai,
  };
}

interface PotholePlan {
  status: PotholeStatus;
  zoneIndex: number | null;
  ageDays: number;
  verdict: AiVerdict;
  rejectionReason: RejectionReason | null;
  /** Fixed pothole this one recurs on. */
  near?: PotholeRecord;
}

export function createSeedDb(now: number = Date.now()): MockDb {
  const rand = createRand(SEED);
  const id = () => seededUuid(rand);
  const db: MockDb = { users: [], zones: [], ignoreZones: [], devices: [], potholes: [], reports: [], notes: [], audit: [] };

  db.zones = ZONE_DEFS.map((z) => ({ id: id(), name: z.name, boundary: rectPolygon(...z.rect), createdAt: iso(now - 90 * DAY_MS) }));
  const userBase = { active: true, createdAt: iso(now - 60 * DAY_MS), password: DEMO_PASSWORD };
  const admin: UserRecord = { ...userBase, id: id(), name: "Aisyah Rahman", email: "admin@demo.my", role: "ADMIN", zoneId: null };
  const crews: UserRecord[] = db.zones.map((zone, i) => ({
    ...userBase,
    id: id(),
    name: CREW_NAMES[i]!,
    email: i === 0 ? "crew@demo.my" : `crew${i + 1}@demo.my`,
    role: "CREW" as const,
    zoneId: zone.id,
  }));
  db.users = [admin, ...crews];
  db.devices = DEVICE_DEFS.map((d) => ({
    id: id(),
    name: d.name,
    firmwareVersion: d.firmware,
    lastSeenAt: iso(now - d.minutesAgo * MINUTE_MS),
    batteryPct: d.battery,
    active: true,
    createdAt: iso(now - 45 * DAY_MS),
  }));
  db.ignoreZones = [
    { id: id(), label: "Jalan Ampang speed humps", area: rectPolygon(101.712, 3.158, 101.716, 3.161), createdById: admin.id, createdAt: iso(now - 20 * DAY_MS) },
  ];

  const audit = (
    potholeId: string,
    atMs: number,
    actorType: AuditEvent["actorType"],
    actor: { id: string; name: string } | null,
    action: AuditEvent["action"],
    oldValue: unknown,
    newValue: unknown,
  ) => {
    db.audit.push({ id: id(), potholeId, actorType, actorId: actor?.id ?? null, actorName: actor?.name ?? null, action, oldValue, newValue, createdAt: iso(atMs) });
  };
  const pushNote = (potholeId: string, author: UserRecord, atMs: number, text: string, photoUrl: string | null) => {
    db.notes.push({ id: id(), potholeId, authorId: author.id, authorName: author.name, text, photoUrl, createdAt: iso(atMs) });
    audit(potholeId, atMs, "USER", author, "NOTE_ADDED", null, { text, hasPhoto: photoUrl !== null });
  };

  function createPothole(plan: PotholePlan): PotholeRecord {
    const zone = plan.zoneIndex === null ? null : db.zones[plan.zoneIndex]!;
    const crew = plan.zoneIndex === null ? null : crews[plan.zoneIndex]!;
    const [minLng, minLat, maxLng, maxLat] = plan.zoneIndex === null ? UNZONED_RECT : ZONE_DEFS[plan.zoneIndex]!.rect;
    const lat = plan.near ? plan.near.lat + 0.00002 : between(rand, minLat + 0.002, maxLat - 0.002);
    const lng = plan.near ? plan.near.lng + 0.00002 : between(rand, minLng + 0.002, maxLng - 0.002);
    const severity = pick(rand, SEVERITY_POOL);
    const heading = round(between(rand, 0, 359));
    const span = plan.ageDays * DAY_MS;
    const first = now - span;
    const at = (fraction: number) => first + fraction * span;
    const closed = plan.status === "FIXED" || plan.status === "REJECTED";
    const reportsEnd = closed ? at(0.15) : at(0.9);
    const reportCount = intBetween(rand, 1, 6);
    const potholeId = id();

    const reports = Array.from({ length: reportCount }, (_, k) => {
      const capturedAtMs = reportCount === 1 ? first : first + ((reportsEnd - first) * k) / (reportCount - 1);
      // Spec §4.4 sampling: first report, then every 5th.
      const ai = k % 5 === 0 ? buildAnalysis(rand, plan.verdict, severity, capturedAtMs + 2 * MINUTE_MS, plan.rejectionReason) : null;
      return buildReport(rand, { potholeId, lat, lng, headingDeg: heading, severity, device: pick(rand, db.devices), capturedAtMs, ai });
    });
    db.reports.push(...reports);
    const best = reports.reduce((a, b) => ((b.measurementConfidence ?? 0) > (a.measurementConfidence ?? 0) ? b : a));

    const reached = (s: PotholeStatus) => STATUS_PATH.indexOf(plan.status) >= STATUS_PATH.indexOf(s);
    const assignee = reached("ASSIGNED") ? crew : null;
    const p: PotholeRecord = {
      id: potholeId,
      lat,
      lng,
      zoneId: zone?.id ?? null,
      address: `${pick(rand, STREETS)}, ${zone?.name ?? "Petaling Jaya"}`,
      status: plan.status,
      rejectionReason: plan.status === "REJECTED" ? plan.rejectionReason : null,
      severityLevel: severity,
      lengthCm: best.lengthCm,
      widthCm: best.widthCm,
      depthCm: best.depthCm,
      areaCm2: best.areaCm2,
      measurementMethod: best.measurementMethod,
      measurementConfidence: best.measurementConfidence,
      reportCount,
      priorityScore: 0,
      aiVerdict: plan.verdict,
      assignedToId: assignee?.id ?? null,
      previousPotholeId: plan.near?.id ?? null,
      isRecurring: plan.near !== undefined,
      firstReportedAt: iso(first),
      lastReportedAt: reports[reports.length - 1]!.capturedAt,
      verifiedAt: reached("VERIFIED") ? iso(at(0.2)) : null,
      assignedAt: assignee ? iso(at(0.35)) : null,
      fixedAt: plan.status === "FIXED" ? iso(at(0.8)) : null,
    };
    p.priorityScore = priorityScore(p, now);
    db.potholes.push(p);

    reports.forEach((r, k) => {
      audit(p.id, Date.parse(r.receivedAt), "DEVICE", { id: r.deviceId, name: r.deviceName }, k === 0 ? "CREATED" : "REPORT_ADDED", null, { reportId: r.id });
      if (r.ai?.status === "DONE" && r.ai.analyzedAt) {
        audit(p.id, Date.parse(r.ai.analyzedAt), "AI", null, "AI_ANALYZED", null, { reportId: r.id, aiVerdict: plan.verdict });
      }
    });
    const step = (from: PotholeStatus, to: PotholeStatus, fraction: number, actor: UserRecord) =>
      audit(p.id, at(fraction), "USER", actor, "STATUS_CHANGED", { status: from }, { status: to });
    if (reached("VERIFIED")) step("NEW", "VERIFIED", 0.2, admin);
    if (assignee) {
      step("VERIFIED", "ASSIGNED", 0.35, admin);
      audit(p.id, at(0.35), "USER", admin, "ASSIGNED", null, { assignedToId: assignee.id, assignedToName: assignee.name });
      pushNote(p.id, admin, at(0.36), pick(rand, ADMIN_NOTES), null);
    }
    if (assignee && reached("IN_REPAIR")) {
      step("ASSIGNED", "IN_REPAIR", 0.5, assignee);
      pushNote(p.id, assignee, at(0.55), "Cones placed, cold-mix patch scheduled for tonight.", null);
    }
    if (assignee && plan.status === "FIXED") {
      const proof = placeholderPhoto(Math.floor(rand() * 1e9), "After repair", "patched");
      pushNote(p.id, assignee, at(0.78), "Patched with hot-mix asphalt and compacted.", proof);
      step("IN_REPAIR", "FIXED", 0.8, assignee);
    }
    if (plan.status === "REJECTED") {
      audit(p.id, at(0.2), "USER", admin, "STATUS_CHANGED", { status: "NEW" }, { status: "REJECTED", rejectionReason: plan.rejectionReason });
    }
    return p;
  }

  const statusPlan: PotholeStatus[] = [
    ...repeat<PotholeStatus>("NEW", 14),
    ...repeat<PotholeStatus>("VERIFIED", 8),
    ...repeat<PotholeStatus>("ASSIGNED", 8),
    ...repeat<PotholeStatus>("IN_REPAIR", 5),
    ...repeat<PotholeStatus>("FIXED", 9),
    ...repeat<PotholeStatus>("REJECTED", 4),
  ];
  const rejectReasons: RejectionReason[] = ["SPEED_BUMP", "MANHOLE", "NOT_POTHOLE", "DUPLICATE"];
  let rejectedCount = 0;
  statusPlan.forEach((status, i) => {
    const needsZone = status === "ASSIGNED" || status === "IN_REPAIR" || status === "FIXED";
    const zoneIndex = !needsZone && i % 9 === 0 ? null : i % db.zones.length;
    const rejectionReason = status === "REJECTED" ? rejectReasons[rejectedCount++ % rejectReasons.length]! : null;
    const verdict: AiVerdict =
      rejectionReason !== null && rejectionReason !== "DUPLICATE"
        ? "SUSPECTED_FALSE"
        : status === "NEW" && i % 5 === 1
          ? "PENDING"
          : i === 13
            ? "UNAVAILABLE"
            : i % 7 === 3
              ? "NEEDS_REVIEW"
              : "CONFIRMED";
    createPothole({ status, zoneIndex, ageDays: between(rand, 0.3, 28), verdict, rejectionReason });
  });

  // Recurring: new reports on 3 fixed spots, after the fix (spec §4.2 step 4).
  for (const prev of db.potholes.filter((p) => p.status === "FIXED").slice(0, 3)) {
    const sinceFixDays = (now - Date.parse(prev.fixedAt!)) / DAY_MS;
    createPothole({
      status: "NEW",
      zoneIndex: db.zones.findIndex((z) => z.id === prev.zoneId),
      ageDays: sinceFixDays * 0.5,
      verdict: "CONFIRMED",
      rejectionReason: null,
      near: prev,
    });
  }
  return db;
}
