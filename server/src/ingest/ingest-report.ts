import { Prisma, type PrismaClient } from "@prisma/client";
import type { DeviceReportData } from "@pothole/shared";
import { enqueueIfSampled, type AiTarget } from "../ai/sampling";
import { grouping } from "../config/scoring";
import { computeSeverity } from "../domain/severity";
import { logger } from "../lib/logger";
import { deletePhoto, savePhoto, type StoredPhoto } from "../storage/photos";
import { placeReport, type ReportInput } from "./grouping";

export interface IngestResult {
  reportId: string;
  potholeId: string | null;
  isNewPothole: boolean;
  duplicate: boolean;
}

async function findExisting(prisma: PrismaClient, deviceId: string, clientReportId: string): Promise<IngestResult | null> {
  const r = await prisma.report.findUnique({
    where: { deviceId_clientReportId: { deviceId, clientReportId } },
    select: { id: true, potholeId: true },
  });
  return r ? { reportId: r.id, potholeId: r.potholeId, isNewPothole: false, duplicate: true } : null;
}

function toReportInput(deviceId: string, data: DeviceReportData, stored: StoredPhoto): ReportInput {
  const severity = computeSeverity(data.accel?.peakG, data.gps.speedKmh);
  const m = data.measurement;
  return {
    clientReportId: data.clientReportId,
    deviceId,
    capturedAt: data.capturedAt ? new Date(data.capturedAt) : new Date(),
    lat: data.gps.lat,
    lng: data.gps.lng,
    gpsAccuracyM: data.gps.accuracyM ?? null,
    headingDeg: data.gps.headingDeg ?? null,
    speedKmh: data.gps.speedKmh ?? null,
    lowConfidenceLocation: (data.gps.accuracyM ?? 0) > grouping.maxAccuracyM,
    trigger: data.trigger,
    peakG: data.accel?.peakG ?? null,
    severityScore: severity.score,
    severityLevel: severity.level,
    lengthCm: m?.lengthCm ?? null,
    widthCm: m?.widthCm ?? null,
    depthCm: m?.depthCm ?? null,
    areaCm2: m && m.lengthCm != null && m.widthCm != null ? m.lengthCm * m.widthCm : null,
    measurementMethod: m?.method ?? null,
    measurementConfidence: m?.confidence ?? null,
    photoPath: stored.photoPath,
    thumbPath: stored.thumbPath,
  };
}

export async function ingestReport(
  prisma: PrismaClient,
  photoDir: string,
  deviceId: string,
  data: DeviceReportData,
  photo: Buffer,
  ai: AiTarget,
): Promise<IngestResult> {
  const existing = await findExisting(prisma, deviceId, data.clientReportId);
  if (existing) return existing;

  const stored = await savePhoto(photoDir, photo);
  const input = toReportInput(deviceId, data, stored);

  try {
    const placed = await prisma.$transaction(
      async (tx) => {
        const result = await placeReport(tx, input);
        if (result.potholeId) {
          await enqueueIfSampled(tx, { reportId: result.reportId, potholeId: result.potholeId }, ai);
        }
        return result;
      },
      { maxWait: 10_000, timeout: 15_000 },
    );
    return { ...placed, duplicate: false };
  } catch (err) {
    try {
      await deletePhoto(photoDir, stored);
    } catch (cleanupErr) {
      logger.warn({ err: cleanupErr, photoPath: stored.photoPath }, "failed to delete photo after ingest error");
    }
    // Two identical retries raced past findExisting: the loser returns the winner's result.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const raced = await findExisting(prisma, deviceId, data.clientReportId);
      if (raced) return raced;
    }
    throw err;
  }
}
