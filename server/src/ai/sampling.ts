import type { PhotoQuality, Prisma } from "@prisma/client";
import { ai } from "../config/ai";

type Tx = Prisma.TransactionClient;

/** Provider/model recorded on a newly queued analysis. */
export interface AiTarget {
  provider: string;
  model: string;
}

export interface SamplingState {
  /** Pothole report count including the report just placed. */
  reportCount: number;
  /** photoQuality of the pothole's latest DONE analysis, if any. */
  lastPhotoQuality: PhotoQuality | null;
  /** Whether any analysis of this pothole is still PENDING. */
  hasPending: boolean;
}

/** Cost control (spec 4.4): first report, every 5th report, and a retry after a bad photo. */
export function shouldAnalyze(s: SamplingState): boolean {
  if (s.reportCount === 1 || s.reportCount % ai.sampling.everyNthReport === 0) return true;
  return !s.hasPending && (s.lastPhotoQuality === "POOR" || s.lastPhotoQuality === "UNUSABLE");
}

/** Runs inside the ingestion transaction, right after placeReport. Returns true if queued. */
export async function enqueueIfSampled(
  tx: Tx,
  placed: { reportId: string; potholeId: string },
  target: AiTarget,
): Promise<boolean> {
  const { reportCount } = await tx.pothole.findUniqueOrThrow({
    where: { id: placed.potholeId },
    select: { reportCount: true },
  });
  const ofPothole = { report: { potholeId: placed.potholeId } };
  const lastDone = await tx.aiAnalysis.findFirst({
    where: { ...ofPothole, status: "DONE" },
    orderBy: { analyzedAt: "desc" },
    select: { photoQuality: true },
  });
  const pending = await tx.aiAnalysis.count({ where: { ...ofPothole, status: "PENDING" } });

  if (!shouldAnalyze({ reportCount, lastPhotoQuality: lastDone?.photoQuality ?? null, hasPending: pending > 0 })) {
    return false;
  }
  await tx.aiAnalysis.create({ data: { reportId: placed.reportId, provider: target.provider, model: target.model } });
  return true;
}
