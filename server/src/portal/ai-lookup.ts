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
