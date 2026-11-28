import type { MeasurementMethod, Pothole, Prisma, SeverityLevel, TriggerType } from "@prisma/client";
import { grouping } from "../config/scoring";
import { headingDiff, neighbourhoodCells } from "../domain/geo";
import { computePriority } from "../domain/priority";
import { maxSeverity } from "../domain/severity";

type Tx = Prisma.TransactionClient;

export interface ReportInput {
  clientReportId: string;
  deviceId: string;
  capturedAt: Date;
  lat: number;
  lng: number;
  gpsAccuracyM: number | null;
  headingDeg: number | null;
  speedKmh: number | null;
  lowConfidenceLocation: boolean;
  trigger: TriggerType;
  peakG: number | null;
  severityScore: number;
  severityLevel: SeverityLevel;
  lengthCm: number | null;
  widthCm: number | null;
  depthCm: number | null;
  areaCm2: number | null;
  measurementMethod: MeasurementMethod | null;
  measurementConfidence: number | null;
  photoPath: string;
  thumbPath: string;
}

export interface PlaceResult {
  reportId: string;
  potholeId: string | null;
  isNewPothole: boolean;
}

/** Confidence used to compare measurements; null when the report carries no measurement. */
function measurementScore(r: ReportInput): number | null {
  const has = r.lengthCm != null || r.widthCm != null || r.depthCm != null;
  return has ? (r.measurementConfidence ?? 0) : null;
}

/**
 * Serialises writers near this point for the rest of the transaction.
 * Relies on READ COMMITTED (Prisma's default): every statement after the lock takes a
 * fresh snapshot, so it sees potholes committed by the writer that held the lock before us.
 */
async function lockNeighbourhood(tx: Tx, r: ReportInput): Promise<void> {
  for (const [a, b] of neighbourhoodCells(r.lat, r.lng, grouping.lockCellM)) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${a}::int, ${b}::int)`;
  }
}

async function findMatchingPotholeId(tx: Tx, r: ReportInput): Promise<string | null> {
  const candidates = await tx.$queryRaw<{ id: string; headingDeg: number | null }[]>`
    SELECT id, "headingDeg"
    FROM "Pothole"
    WHERE status NOT IN ('FIXED', 'REJECTED')
      AND ST_DWithin(
        ST_MakePoint(lng, lat)::geography,
        ST_MakePoint(${r.lng}::float8, ${r.lat}::float8)::geography,
        ${grouping.radiusM}::float8)
    ORDER BY ST_Distance(
      ST_MakePoint(lng, lat)::geography,
      ST_MakePoint(${r.lng}::float8, ${r.lat}::float8)::geography)`;
  const match = candidates.find(
    (p) =>
      p.headingDeg == null ||
      r.headingDeg == null ||
      headingDiff(p.headingDeg, r.headingDeg) <= grouping.maxHeadingDiffDeg,
  );
  return match?.id ?? null;
}

async function insideIgnoreZone(tx: Tx, r: ReportInput): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "IgnoreZone"
    WHERE ST_Contains(area, ST_SetSRID(ST_MakePoint(${r.lng}::float8, ${r.lat}::float8), 4326))
    LIMIT 1`;
  return rows.length > 0;
}

async function findZoneId(tx: Tx, r: ReportInput): Promise<string | null> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Zone"
    WHERE ST_Contains(boundary, ST_SetSRID(ST_MakePoint(${r.lng}::float8, ${r.lat}::float8), 4326))
    LIMIT 1`;
  return rows[0]?.id ?? null;
}

async function findRecentlyFixedId(tx: Tx, r: ReportInput): Promise<string | null> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Pothole"
    WHERE status = 'FIXED'
      AND "fixedAt" >= now() - make_interval(days => ${grouping.recurringWindowDays}::int)
      AND ST_DWithin(
        ST_MakePoint(lng, lat)::geography,
        ST_MakePoint(${r.lng}::float8, ${r.lat}::float8)::geography,
        ${grouping.radiusM}::float8)
    ORDER BY "fixedAt" DESC
    LIMIT 1`;
  return rows[0]?.id ?? null;
}

async function createPothole(tx: Tx, r: ReportInput): Promise<Pothole> {
  const score = measurementScore(r);
  const zoneId = await findZoneId(tx, r);
  const previousPotholeId = await findRecentlyFixedId(tx, r);
  return tx.pothole.create({
    data: {
      lat: r.lat,
      lng: r.lng,
      zoneId,
      previousPotholeId,
      isRecurring: previousPotholeId !== null,
      headingDeg: r.headingDeg,
      severityLevel: r.severityLevel,
      ...(score !== null
        ? { lengthCm: r.lengthCm, widthCm: r.widthCm, depthCm: r.depthCm, areaCm2: r.areaCm2, measurementConfidence: score }
        : {}),
      reportCount: 1,
      firstReportedAt: r.capturedAt,
      lastReportedAt: r.capturedAt,
      priorityScore: computePriority({
        severityLevel: r.severityLevel,
        reportCount: 1,
        areaCm2: score !== null ? r.areaCm2 : null,
        firstReportedAt: r.capturedAt,
        aiVerdict: "PENDING",
      }),
    },
  });
}

/** Returns null (no merge) if the pothole was closed after it was matched. */
async function mergeIntoPothole(tx: Tx, potholeId: string, r: ReportInput): Promise<Pothole | null> {
  // Row lock: a concurrent portal update (e.g. marking it FIXED) must wait for us, or we for it.
  await tx.$queryRaw`SELECT id FROM "Pothole" WHERE id = ${potholeId} FOR UPDATE`;
  const p = await tx.pothole.findUniqueOrThrow({ where: { id: potholeId } });
  if (p.status === "FIXED" || p.status === "REJECTED") return null;
  const score = measurementScore(r);
  const adopt = score !== null && (p.measurementConfidence == null || score > p.measurementConfidence);

  const reportCount = p.reportCount + 1;
  const severityLevel = maxSeverity(p.severityLevel, r.severityLevel);
  const firstReportedAt = r.capturedAt < p.firstReportedAt ? r.capturedAt : p.firstReportedAt;
  const isNewest = r.capturedAt >= p.lastReportedAt;
  const lastReportedAt = isNewest ? r.capturedAt : p.lastReportedAt;
  const areaCm2 = adopt ? r.areaCm2 : p.areaCm2;

  return tx.pothole.update({
    where: { id: potholeId },
    data: {
      reportCount,
      severityLevel,
      firstReportedAt,
      lastReportedAt,
      headingDeg: isNewest && r.headingDeg != null ? r.headingDeg : p.headingDeg,
      ...(adopt
        ? { lengthCm: r.lengthCm, widthCm: r.widthCm, depthCm: r.depthCm, areaCm2: r.areaCm2, measurementConfidence: score }
        : {}),
      priorityScore: computePriority({ severityLevel, reportCount, areaCm2, firstReportedAt, aiVerdict: p.aiVerdict }),
    },
  });
}

export async function placeReport(tx: Tx, r: ReportInput): Promise<PlaceResult> {
  if (await insideIgnoreZone(tx, r)) {
    const report = await tx.report.create({ data: { ...r, suppressed: true }, select: { id: true } });
    return { reportId: report.id, potholeId: null, isNewPothole: false };
  }
  await lockNeighbourhood(tx, r);
  const matchId = r.lowConfidenceLocation ? null : await findMatchingPotholeId(tx, r);
  const merged = matchId === null ? null : await mergeIntoPothole(tx, matchId, r);
  const isNewPothole = merged === null;
  const pothole = merged ?? (await createPothole(tx, r));

  const report = await tx.report.create({ data: { ...r, potholeId: pothole.id }, select: { id: true } });
  await tx.auditEvent.create({
    data: {
      potholeId: pothole.id,
      actorType: "DEVICE",
      actorId: r.deviceId,
      action: isNewPothole ? "CREATED" : "REPORT_ADDED",
      newValue: { reportId: report.id, reportCount: pothole.reportCount },
    },
  });
  return { reportId: report.id, potholeId: pothole.id, isNewPothole };
}
