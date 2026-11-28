import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Prisma, PrismaClient, Report } from "@prisma/client";
import { ai } from "../config/ai";
import { aggregateVerdict } from "../domain/ai-verdict";
import { computePriority, type AiVerdict } from "../domain/priority";
import { maxSeverity, type SeverityLevel } from "../domain/severity";
import { logger } from "../lib/logger";
import { describeError, isPermanentAiError, type AnalyzeOutput, type VisionAnalyzer } from "./analyzer";
import { prepareImage } from "./image";

export interface AiAnalyzedEvent {
  analysisId: string;
  reportId: string;
  potholeId: string;
  status: "DONE" | "FAILED";
  aiVerdict: AiVerdict;
  priorityScore: number;
}

export interface AiWorkerDeps {
  prisma: PrismaClient;
  analyzer: VisionAnalyzer;
  photoDir: string;
  /** Called after a finished (DONE or FAILED) analysis is committed. Plan 3 wires this to SSE `ai.analyzed`. */
  onAnalyzed?: (event: AiAnalyzedEvent) => void;
}

type Outcome = { kind: "done"; out: AnalyzeOutput } | { kind: "failed"; error: string };

/** Leases due jobs by moving nextAttemptAt forward; no transaction stays open during the API call. */
async function claimJobs(prisma: PrismaClient, limit: number): Promise<{ id: string }[]> {
  return prisma.$queryRaw<{ id: string }[]>`
    UPDATE "AiAnalysis"
    SET "nextAttemptAt" = now() + make_interval(secs => ${ai.worker.leaseMs / 1000}::float8), "updatedAt" = now()
    WHERE id IN (
      SELECT id FROM "AiAnalysis"
      WHERE status = 'PENDING' AND "nextAttemptAt" <= now()
      ORDER BY "nextAttemptAt"
      LIMIT ${limit}::int
      FOR UPDATE SKIP LOCKED)
    RETURNING id`;
}

async function analyzeReport(deps: AiWorkerDeps, report: Report): Promise<AnalyzeOutput> {
  const photo = await readFile(join(deps.photoDir, report.photoPath));
  return deps.analyzer.analyze({
    image: await prepareImage(photo),
    mimeType: "image/jpeg",
    context: {
      trigger: report.trigger,
      peakG: report.peakG,
      speedKmh: report.speedKmh,
      lengthCm: report.lengthCm,
      widthCm: report.widthCm,
      depthCm: report.depthCm,
      measurementMethod: report.measurementMethod,
    },
  });
}

/** Stores the outcome and recomputes the pothole's verdict + priority under its row lock. */
async function finish(
  deps: AiWorkerDeps,
  analysisId: string,
  report: Report,
  attempts: number,
  outcome: Outcome,
): Promise<AiAnalyzedEvent | null> {
  const potholeId = report.potholeId;
  const status = outcome.kind === "done" ? "DONE" : "FAILED";
  return deps.prisma.$transaction(async (tx) => {
    if (potholeId) await tx.$queryRaw`SELECT id FROM "Pothole" WHERE id = ${potholeId} FOR UPDATE`;

    const ran = { attempts, provider: deps.analyzer.provider, model: deps.analyzer.model };
    let visual: SeverityLevel | null = null;
    if (outcome.kind === "done") {
      const r = outcome.out.result;
      visual = r.visualSeverity;
      await tx.aiAnalysis.update({
        where: { id: analysisId },
        data: {
          ...ran,
          status,
          isPothole: r.isPothole,
          confidence: r.confidence,
          damageType: r.damageType,
          visualSeverity: r.visualSeverity,
          photoQuality: r.photoQuality,
          description: r.description,
          rawResponse: outcome.out.raw as Prisma.InputJsonObject,
          lastError: null,
          analyzedAt: new Date(),
        },
      });
      // Spec 4.1: without a peakG reading the report's severity comes from the AI's visual severity.
      if (report.peakG == null) {
        await tx.report.update({ where: { id: report.id }, data: { severityLevel: r.visualSeverity } });
      }
    } else {
      await tx.aiAnalysis.update({ where: { id: analysisId }, data: { ...ran, status, lastError: outcome.error } });
    }
    if (!potholeId) return null;

    const p = await tx.pothole.findUniqueOrThrow({ where: { id: potholeId } });
    const analyses = await tx.aiAnalysis.findMany({
      where: { report: { potholeId } },
      include: { report: { select: { peakG: true, severityLevel: true } } },
    });
    const aiVerdict = aggregateVerdict(
      analyses.map((a) => ({
        status: a.status,
        isPothole: a.isPothole,
        confidence: a.confidence,
        visualSeverity: a.visualSeverity,
        photoQuality: a.photoQuality,
        sensorSeverity: a.report.peakG == null ? null : a.report.severityLevel,
        analyzedAt: a.analyzedAt,
      })),
    );
    const severityLevel = visual && report.peakG == null ? maxSeverity(p.severityLevel, visual) : p.severityLevel;
    const priorityScore = computePriority({
      severityLevel,
      reportCount: p.reportCount,
      areaCm2: p.areaCm2,
      firstReportedAt: p.firstReportedAt,
      aiVerdict,
    });
    await tx.pothole.update({ where: { id: potholeId }, data: { aiVerdict, severityLevel, priorityScore } });

    const detail =
      outcome.kind === "done"
        ? {
            isPothole: outcome.out.result.isPothole,
            confidence: outcome.out.result.confidence,
            damageType: outcome.out.result.damageType,
            photoQuality: outcome.out.result.photoQuality,
          }
        : { error: outcome.error };
    await tx.auditEvent.create({
      data: {
        potholeId,
        actorType: "AI",
        action: "AI_ANALYZED",
        oldValue: { aiVerdict: p.aiVerdict, priorityScore: p.priorityScore },
        newValue: { analysisId, reportId: report.id, status, aiVerdict, priorityScore, ...detail },
      },
    });
    return { analysisId, reportId: report.id, potholeId, status, aiVerdict, priorityScore };
  });
}

async function processJob(deps: AiWorkerDeps, analysisId: string): Promise<void> {
  const analysis = await deps.prisma.aiAnalysis.findUniqueOrThrow({ where: { id: analysisId }, include: { report: true } });
  const attempts = analysis.attempts + 1;
  let outcome: Outcome;
  try {
    outcome = { kind: "done", out: await analyzeReport(deps, analysis.report) };
  } catch (err) {
    const error = describeError(err);
    if (!isPermanentAiError(err) && attempts < ai.worker.maxAttempts) {
      const delay = ai.worker.retryDelaysMs[attempts - 1];
      await deps.prisma.aiAnalysis.update({
        where: { id: analysisId },
        data: { attempts, lastError: error, nextAttemptAt: new Date(Date.now() + delay) },
      });
      logger.warn({ analysisId, attempts, error }, "AI analysis failed; will retry");
      return;
    }
    outcome = { kind: "failed", error };
    logger.warn({ analysisId, attempts, error }, "AI analysis failed permanently");
  }
  const event = await finish(deps, analysisId, analysis.report, attempts, outcome);
  if (event) deps.onAnalyzed?.(event);
}

/** Claims up to `limit` due analyses and processes them in parallel. Returns how many were claimed. */
export async function runAiWorkerOnce(deps: AiWorkerDeps, limit: number = ai.worker.concurrency): Promise<number> {
  const jobs = await claimJobs(deps.prisma, limit);
  await Promise.all(
    jobs.map((j) =>
      processJob(deps, j.id).catch((err) =>
        logger.error({ err: describeError(err), analysisId: j.id }, "AI job crashed; it will be retried when its lease expires"),
      ),
    ),
  );
  return jobs.length;
}

export interface AiWorkerHandle {
  /** Stops polling and waits for the in-flight batch to finish. */
  stop(): Promise<void>;
}

/** In-process polling loop (spec 7). Re-polls at once while there is work, else every pollIntervalMs. */
export function startAiWorker(deps: AiWorkerDeps, opts: { pollIntervalMs?: number } = {}): AiWorkerHandle {
  const interval = opts.pollIntervalMs ?? ai.worker.pollIntervalMs;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let current: Promise<void> = Promise.resolve();

  const tick = () => {
    current = runAiWorkerOnce(deps)
      .catch((err) => {
        logger.error({ err: describeError(err) }, "AI worker poll failed");
        return 0;
      })
      .then((claimed) => {
        if (!stopped) timer = setTimeout(tick, claimed > 0 ? 0 : interval);
      });
  };
  tick();

  return {
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await current;
    },
  };
}
