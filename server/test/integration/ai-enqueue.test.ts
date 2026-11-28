import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { TEST_AI, createTestDevice, makeApp } from "../helpers/app";
import { prisma } from "../helpers/db";
import { BASE, postReport, reportData } from "../helpers/reports";

async function setup() {
  const { app } = await makeApp();
  const { key } = await createTestDevice();
  return { app, key };
}

describe("AI analysis enqueueing on ingest", () => {
  it("queues the first report of a new pothole", async () => {
    const { app, key } = await setup();
    const res = await postReport(app, key, reportData());
    expect(res.status).toBe(201);

    const analyses = await prisma.aiAnalysis.findMany();
    expect(analyses).toHaveLength(1);
    expect(analyses[0]).toMatchObject({
      reportId: res.body.reportId,
      status: "PENDING",
      attempts: 0,
      provider: TEST_AI.provider,
      model: TEST_AI.model,
    });
    expect(analyses[0].nextAttemptAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("queues every 5th report of the same pothole, not the ones in between", async () => {
    const { app, key } = await setup();
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await postReport(app, key, reportData());
      expect(res.status).toBe(201);
      ids.push(res.body.reportId);
    }
    const potholes = await prisma.pothole.findMany();
    expect(potholes).toHaveLength(1);
    expect(potholes[0].reportCount).toBe(6);

    const queued = (await prisma.aiAnalysis.findMany()).map((a) => a.reportId).sort();
    expect(queued).toEqual([ids[0], ids[4]].sort());
  });

  it("queues the next report after a POOR photo, once", async () => {
    const { app, key } = await setup();
    const first = await postReport(app, key, reportData());
    await prisma.aiAnalysis.update({
      where: { reportId: first.body.reportId },
      data: { status: "DONE", photoQuality: "POOR", isPothole: true, confidence: 0.5, analyzedAt: new Date() },
    });

    const second = await postReport(app, key, reportData());
    const third = await postReport(app, key, reportData());

    expect(await prisma.aiAnalysis.findUnique({ where: { reportId: second.body.reportId } })).not.toBeNull();
    // second is still PENDING, so third is not queued
    expect(await prisma.aiAnalysis.findUnique({ where: { reportId: third.body.reportId } })).toBeNull();
  });

  it("never queues suppressed reports", async () => {
    const { app, key } = await setup();
    const h = 0.001;
    const wkt = `POLYGON((${BASE.lng - h} ${BASE.lat - h}, ${BASE.lng + h} ${BASE.lat - h}, ${BASE.lng + h} ${BASE.lat + h}, ${BASE.lng - h} ${BASE.lat + h}, ${BASE.lng - h} ${BASE.lat - h}))`;
    await prisma.$executeRaw`
      INSERT INTO "IgnoreZone" (id, label, area, "createdAt", "updatedAt")
      VALUES (${randomUUID()}, 'depot', ST_GeomFromText(${wkt}, 4326), now(), now())`;

    const res = await postReport(app, key, reportData());
    expect(res.status).toBe(201);
    expect(res.body.potholeId).toBeNull();
    expect(await prisma.aiAnalysis.count()).toBe(0);
  });

  it("does not queue twice for a retried (duplicate) report", async () => {
    const { app, key } = await setup();
    const data = reportData();
    await postReport(app, key, data);
    const again = await postReport(app, key, data);
    expect(again.status).toBe(200);
    expect(await prisma.aiAnalysis.count()).toBe(1);
  });
});
