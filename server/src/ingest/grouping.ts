import type { MeasurementMethod, Prisma, SeverityLevel, TriggerType } from "@prisma/client";
import { computePriority } from "../domain/priority";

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

export async function placeReport(tx: Tx, r: ReportInput): Promise<PlaceResult> {
  const score = measurementScore(r);
  const pothole = await tx.pothole.create({
    data: {
      lat: r.lat,
      lng: r.lng,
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
  const report = await tx.report.create({ data: { ...r, potholeId: pothole.id }, select: { id: true } });
  await tx.auditEvent.create({
    data: {
      potholeId: pothole.id,
      actorType: "DEVICE",
      actorId: r.deviceId,
      action: "CREATED",
      newValue: { reportId: report.id, reportCount: pothole.reportCount },
    },
  });
  return { reportId: report.id, potholeId: pothole.id, isNewPothole: true };
}
