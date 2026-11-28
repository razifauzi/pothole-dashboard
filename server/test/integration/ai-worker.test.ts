import { describe, expect, it, vi } from "vitest";
import { createAnalyzer, resolveAiConfig } from "../../src/ai/registry";
import { runAiWorkerOnce, startAiWorker, type AiAnalyzedEvent } from "../../src/ai/worker";
import type { VisionAnalyzer } from "../../src/ai/analyzer";
import { failing, makeAllDue, returning } from "../helpers/ai";
import { createTestDevice, makeApp } from "../helpers/app";
import { prisma } from "../helpers/db";
import { BASE, postReport, reportData } from "../helpers/reports";

async function ingest(data: unknown = reportData()) {
  const { app, photoDir } = await makeApp();
  const { key } = await createTestDevice();
  const res = await postReport(app, key, data);
  expect(res.status).toBe(201);
  return { photoDir, reportId: res.body.reportId as string, potholeId: res.body.potholeId as string, app, key };
}

function deps(photoDir: string, analyzer: VisionAnalyzer) {
  const onAnalyzed = vi.fn<(e: AiAnalyzedEvent) => void>();
  return { onAnalyzed, deps: { prisma, analyzer, photoDir, onAnalyzed } };
}

describe("AI worker", () => {
  it("stores a successful result, confirms the pothole and raises its priority", async () => {
    const { photoDir, reportId, potholeId } = await ingest();
    const before = await prisma.pothole.findUniqueOrThrow({ where: { id: potholeId } });
    expect(before.aiVerdict).toBe("PENDING");
    const analyzer = returning();
    const { deps: d, onAnalyzed } = deps(photoDir, analyzer);

    expect(await runAiWorkerOnce(d)).toBe(1);

    const a = await prisma.aiAnalysis.findUniqueOrThrow({ where: { reportId } });
    expect(a).toMatchObject({
      status: "DONE",
      attempts: 1,
      provider: "fake",
      model: "fake-1",
      isPothole: true,
      confidence: 0.9,
      damageType: "POTHOLE",
      visualSeverity: "MEDIUM",
      photoQuality: "GOOD",
      rawResponse: { fake: true },
      lastError: null,
    });
    expect(a.analyzedAt).not.toBeNull();

    const after = await prisma.pothole.findUniqueOrThrow({ where: { id: potholeId } });
    expect(after.aiVerdict).toBe("CONFIRMED");
    expect(after.status).toBe("NEW"); // AI never changes ticket status
    expect(after.priorityScore).toBeCloseTo(before.priorityScore + 5, 0); // ai weight 10: 0.5 → 1

    const audit = await prisma.auditEvent.findFirstOrThrow({ where: { potholeId, action: "AI_ANALYZED" } });
    expect(audit).toMatchObject({ actorType: "AI", actorId: null });
    expect(audit.oldValue).toMatchObject({ aiVerdict: "PENDING" });
    expect(audit.newValue).toMatchObject({ status: "DONE", aiVerdict: "CONFIRMED", reportId, isPothole: true });

    expect(onAnalyzed).toHaveBeenCalledWith({
      analysisId: a.id,
      reportId,
      potholeId,
      status: "DONE",
      aiVerdict: "CONFIRMED",
      priorityScore: after.priorityScore,
    });

    const call = analyzer.calls[0];
    expect(call.mimeType).toBe("image/jpeg");
    expect(call.image.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    expect(call.context).toMatchObject({ trigger: "ACCEL_SPIKE", peakG: 2, speedKmh: 30 });
  });

  it("marks a confident non-pothole as SUSPECTED_FALSE and lowers priority", async () => {
    const { photoDir, potholeId } = await ingest();
    const before = await prisma.pothole.findUniqueOrThrow({ where: { id: potholeId } });
    await runAiWorkerOnce(deps(photoDir, returning({ isPothole: false, damageType: "MANHOLE", confidence: 0.95 })).deps);
    const after = await prisma.pothole.findUniqueOrThrow({ where: { id: potholeId } });
    expect(after.aiVerdict).toBe("SUSPECTED_FALSE");
    expect(after.priorityScore).toBeCloseTo(before.priorityScore - 5, 0);
  });

  it("retries with 1 min then 5 min backoff and fails after 3 attempts", async () => {
    const { photoDir, reportId, potholeId } = await ingest();
    const analyzer = failing();
    const { deps: d, onAnalyzed } = deps(photoDir, analyzer);

    await runAiWorkerOnce(d);
    let a = await prisma.aiAnalysis.findUniqueOrThrow({ where: { reportId } });
    expect(a).toMatchObject({ status: "PENDING", attempts: 1 });
    expect(a.lastError).toContain("provider down");
    const wait1 = a.nextAttemptAt.getTime() - Date.now();
    expect(wait1).toBeGreaterThan(50_000);
    expect(wait1).toBeLessThan(65_000);

    expect(await runAiWorkerOnce(d)).toBe(0); // not due yet
    expect(analyzer.calls).toHaveLength(1);

    await makeAllDue();
    await runAiWorkerOnce(d);
    a = await prisma.aiAnalysis.findUniqueOrThrow({ where: { reportId } });
    expect(a).toMatchObject({ status: "PENDING", attempts: 2 });
    const wait2 = a.nextAttemptAt.getTime() - Date.now();
    expect(wait2).toBeGreaterThan(290_000);
    expect(wait2).toBeLessThan(305_000);
    expect(onAnalyzed).not.toHaveBeenCalled();

    await makeAllDue();
    await runAiWorkerOnce(d);
    a = await prisma.aiAnalysis.findUniqueOrThrow({ where: { reportId } });
    expect(a).toMatchObject({ status: "FAILED", attempts: 3 });
    expect(analyzer.calls).toHaveLength(3);

    const p = await prisma.pothole.findUniqueOrThrow({ where: { id: potholeId } });
    expect(p.aiVerdict).toBe("UNAVAILABLE");
    expect(onAnalyzed).toHaveBeenCalledWith(expect.objectContaining({ status: "FAILED", aiVerdict: "UNAVAILABLE" }));
    const audit = await prisma.auditEvent.findFirstOrThrow({ where: { potholeId, action: "AI_ANALYZED" } });
    expect(audit.newValue).toMatchObject({ status: "FAILED", aiVerdict: "UNAVAILABLE" });
  });

  it("fails immediately on a permanent error (e.g. HTTP 401)", async () => {
    const { photoDir, reportId } = await ingest();
    const analyzer = failing(Object.assign(new Error("invalid api key"), { status: 401 }));
    await runAiWorkerOnce(deps(photoDir, analyzer).deps);
    const a = await prisma.aiAnalysis.findUniqueOrThrow({ where: { reportId } });
    expect(a).toMatchObject({ status: "FAILED", attempts: 1 });
    expect(analyzer.calls).toHaveLength(1);
  });

  it("works end to end with AI_PROVIDER=none", async () => {
    const { photoDir, reportId, potholeId } = await ingest();
    const analyzer = createAnalyzer(
      resolveAiConfig({ AI_PROVIDER: "none", AI_MODEL: undefined, AI_API_KEY: undefined, AI_TIMEOUT_MS: 30_000, AI_REASONING_EFFORT: "none" }),
    );
    await runAiWorkerOnce(deps(photoDir, analyzer).deps);
    const a = await prisma.aiAnalysis.findUniqueOrThrow({ where: { reportId } });
    expect(a).toMatchObject({ status: "FAILED", attempts: 1, provider: "none", model: "none" });
    expect(a.lastError).toContain("AI_PROVIDER=none");
    expect((await prisma.pothole.findUniqueOrThrow({ where: { id: potholeId } })).aiVerdict).toBe("UNAVAILABLE");
  });

  it("uses the visual severity for a report without a peakG reading (spec 4.1)", async () => {
    const { accel: _accel, ...noAccel } = reportData();
    const { photoDir, reportId, potholeId } = await ingest(noAccel);
    expect((await prisma.report.findUniqueOrThrow({ where: { id: reportId } })).severityLevel).toBe("LOW");

    await runAiWorkerOnce(deps(photoDir, returning({ visualSeverity: "HIGH" })).deps);

    expect((await prisma.report.findUniqueOrThrow({ where: { id: reportId } })).severityLevel).toBe("HIGH");
    const p = await prisma.pothole.findUniqueOrThrow({ where: { id: potholeId } });
    expect(p.severityLevel).toBe("HIGH");
    expect(p.aiVerdict).toBe("CONFIRMED"); // no sensor severity → no mismatch check
  });

  it("flags NEEDS_REVIEW when sensor and visual severity disagree by 2+ levels", async () => {
    const { photoDir, potholeId } = await ingest(reportData({ accel: { peakG: 1.0 } })); // LOW
    await runAiWorkerOnce(deps(photoDir, returning({ visualSeverity: "HIGH" })).deps);
    expect((await prisma.pothole.findUniqueOrThrow({ where: { id: potholeId } })).aiVerdict).toBe("NEEDS_REVIEW");
  });

  it("never processes a job twice when two pollers run at once", async () => {
    const { photoDir, app, key } = await ingest();
    const far = await postReport(app, key, reportData({ gps: { lat: BASE.lat + 0.01, lng: BASE.lng } }));
    expect(far.body.isNewPothole).toBe(true);
    expect(await prisma.aiAnalysis.count({ where: { status: "PENDING" } })).toBe(2);

    const analyzer = returning();
    const d = deps(photoDir, analyzer).deps;
    const [n1, n2] = await Promise.all([runAiWorkerOnce(d), runAiWorkerOnce(d)]);

    expect(n1 + n2).toBe(2);
    expect(analyzer.calls).toHaveLength(2);
    expect(await prisma.aiAnalysis.count({ where: { status: "DONE" } })).toBe(2);
  });
});

describe("startAiWorker", () => {
  it("polls until stopped and does nothing after stop", async () => {
    const { photoDir, reportId } = await ingest();
    const worker = startAiWorker({ prisma, analyzer: returning(), photoDir }, { pollIntervalMs: 20 });

    await vi.waitFor(
      async () => {
        expect((await prisma.aiAnalysis.findUniqueOrThrow({ where: { reportId } })).status).toBe("DONE");
      },
      { timeout: 5_000, interval: 50 },
    );
    await worker.stop();

    const later = await ingest(reportData({ gps: { lat: BASE.lat + 0.01, lng: BASE.lng } }));
    await new Promise((r) => setTimeout(r, 150));
    expect((await prisma.aiAnalysis.findUniqueOrThrow({ where: { reportId: later.reportId } })).status).toBe("PENDING");
  });
});
