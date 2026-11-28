import { describe, expect, it } from "vitest";
import { offsetMeters } from "../../src/domain/geo";
import { createTestDevice, makeApp } from "../helpers/app";
import { prisma } from "../helpers/db";
import { BASE, postReport, reportData } from "../helpers/reports";

const at = (northM: number, eastM = 0) => offsetMeters(BASE.lat, BASE.lng, northM, eastM);

async function seedPothole(northM: number, headingDeg: number | null) {
  const now = new Date();
  return prisma.pothole.create({
    data: { ...at(northM), headingDeg, reportCount: 1, firstReportedAt: now, lastReportedAt: now },
  });
}

async function setup() {
  const { app } = await makeApp();
  const { key } = await createTestDevice();
  return { app, key };
}

describe("grouping", () => {
  it("merges a report 5 m away travelling the same direction", async () => {
    const { app, key } = await setup();
    const a = await postReport(app, key, reportData({ gps: { ...at(0), headingDeg: 90 } }));
    const b = await postReport(app, key, reportData({ gps: { ...at(5), headingDeg: 100 } }));
    expect(b.status).toBe(201);
    expect(b.body.isNewPothole).toBe(false);
    expect(b.body.potholeId).toBe(a.body.potholeId);
    const p = await prisma.pothole.findUniqueOrThrow({ where: { id: a.body.potholeId } });
    expect(p.reportCount).toBe(2);
    expect(await prisma.auditEvent.count({ where: { potholeId: p.id, action: "REPORT_ADDED" } })).toBe(1);
  });

  it("keeps the most severe level", async () => {
    const { app, key } = await setup();
    const a = await postReport(app, key, reportData({ accel: { peakG: 1.0 } }));
    await postReport(app, key, reportData({ gps: at(3), accel: { peakG: 4.0 } }));
    await postReport(app, key, reportData({ gps: at(2), accel: { peakG: 1.2 } }));
    const p = await prisma.pothole.findUniqueOrThrow({ where: { id: a.body.potholeId } });
    expect(p.severityLevel).toBe("CRITICAL");
  });

  it("does not merge a report from the opposite direction", async () => {
    const { app, key } = await setup();
    const a = await postReport(app, key, reportData({ gps: { ...at(0), headingDeg: 92 } }));
    const b = await postReport(app, key, reportData({ gps: { ...at(5), headingDeg: 272 } }));
    expect(b.body.isNewPothole).toBe(true);
    expect(b.body.potholeId).not.toBe(a.body.potholeId);
  });

  it("does not merge a report 30 m away", async () => {
    const { app, key } = await setup();
    await postReport(app, key, reportData());
    const b = await postReport(app, key, reportData({ gps: at(30) }));
    expect(b.body.isNewPothole).toBe(true);
    expect(await prisma.pothole.count()).toBe(2);
  });

  it("merges when the new report has no heading", async () => {
    const { app, key } = await setup();
    const a = await postReport(app, key, reportData());
    const data = reportData({ gps: at(4) });
    delete (data.gps as Record<string, unknown>).headingDeg;
    const b = await postReport(app, key, data);
    expect(b.body.potholeId).toBe(a.body.potholeId);
  });

  it("never merges a low-accuracy report and flags it", async () => {
    const { app, key } = await setup();
    await postReport(app, key, reportData());
    const b = await postReport(app, key, reportData({ gps: { ...at(1), accuracyM: 40 } }));
    expect(b.body.isNewPothole).toBe(true);
    const report = await prisma.report.findUniqueOrThrow({ where: { id: b.body.reportId } });
    expect(report.lowConfidenceLocation).toBe(true);
  });

  it("does not merge into a rejected pothole", async () => {
    const { app, key } = await setup();
    const a = await postReport(app, key, reportData());
    await prisma.pothole.update({ where: { id: a.body.potholeId }, data: { status: "REJECTED" } });
    const b = await postReport(app, key, reportData({ gps: at(1) }));
    expect(b.body.isNewPothole).toBe(true);
  });

  it("adopts measurements only from more confident reports", async () => {
    const { app, key } = await setup();
    const a = await postReport(app, key, reportData({ measurement: { lengthCm: 40, widthCm: 20, confidence: 0.5 } }));
    await postReport(app, key, reportData({ gps: at(2), measurement: { lengthCm: 50, widthCm: 30, confidence: 0.9 } }));
    await postReport(app, key, reportData({ gps: at(3), measurement: { lengthCm: 90, widthCm: 90, confidence: 0.3 } }));
    const p = await prisma.pothole.findUniqueOrThrow({ where: { id: a.body.potholeId } });
    expect(p.areaCm2).toBe(1500);
    expect(p.measurementConfidence).toBe(0.9);
  });

  it("widens first/last reported times for backdated reports", async () => {
    const { app, key } = await setup();
    const now = Date.now();
    const a = await postReport(app, key, reportData({ capturedAt: new Date(now).toISOString() }));
    await postReport(app, key, reportData({ gps: at(2), capturedAt: new Date(now - 3_600_000).toISOString() }));
    const p = await prisma.pothole.findUniqueOrThrow({ where: { id: a.body.potholeId } });
    expect(p.firstReportedAt.getTime()).toBe(now - 3_600_000);
    expect(p.lastReportedAt.getTime()).toBe(now);
  });

  it("creates exactly one pothole for concurrent reports at the same spot", async () => {
    const { app, key } = await setup();
    const results = await Promise.all(
      [0, 1, 2, 3, 4].map((i) => postReport(app, key, reportData({ gps: at(i * 0.5) }))),
    );
    expect(results.every((r) => r.status === 201)).toBe(true);
    expect(await prisma.pothole.count()).toBe(1);
    const p = await prisma.pothole.findFirstOrThrow();
    expect(p.reportCount).toBe(5);
    expect(results.filter((r) => r.body.isNewPothole)).toHaveLength(1);
  });
  it("does not merge into a fixed pothole", async () => {
    const { app, key } = await setup();
    const a = await postReport(app, key, reportData());
    const longAgo = new Date(Date.now() - 200 * 24 * 3_600_000);
    await prisma.pothole.update({ where: { id: a.body.potholeId }, data: { status: "FIXED", fixedAt: longAgo } });
    const b = await postReport(app, key, reportData({ gps: at(1) }));
    expect(b.body.isNewPothole).toBe(true);
    expect(b.body.potholeId).not.toBe(a.body.potholeId);
  });

  it("merges into the nearest open pothole", async () => {
    const { app, key } = await setup();
    await seedPothole(0, 90);
    const near = await seedPothole(8, 90);
    const b = await postReport(app, key, reportData({ gps: { ...at(6), headingDeg: 90 } }));
    expect(b.body.isNewPothole).toBe(false);
    expect(b.body.potholeId).toBe(near.id);
  });

  it("skips a nearer pothole with an incompatible heading for a farther compatible one", async () => {
    const { app, key } = await setup();
    const far = await seedPothole(0, 90);
    await seedPothole(8, 270);
    const b = await postReport(app, key, reportData({ gps: { ...at(6), headingDeg: 90 } }));
    expect(b.body.isNewPothole).toBe(false);
    expect(b.body.potholeId).toBe(far.id);
  });

  it("merges any heading into a pothole without a heading", async () => {
    const { app, key } = await setup();
    const p = await seedPothole(0, null);
    const b = await postReport(app, key, reportData({ gps: { ...at(2), headingDeg: 200 } }));
    expect(b.body.potholeId).toBe(p.id);
  });

  it("only the newest report updates the heading", async () => {
    const { app, key } = await setup();
    const now = Date.now();
    const a = await postReport(app, key, reportData({ capturedAt: new Date(now).toISOString(), gps: { headingDeg: 90 } }));
    await postReport(app, key, reportData({ capturedAt: new Date(now - 60_000).toISOString(), gps: { ...at(1), headingDeg: 120 } }));
    expect((await prisma.pothole.findUniqueOrThrow({ where: { id: a.body.potholeId } })).headingDeg).toBe(90);
    await postReport(app, key, reportData({ capturedAt: new Date(now + 60_000).toISOString(), gps: { ...at(1), headingDeg: 100 } }));
    expect((await prisma.pothole.findUniqueOrThrow({ where: { id: a.body.potholeId } })).headingDeg).toBe(100);
  });

  it("raises the priority score after a merge", async () => {
    const { app, key } = await setup();
    const a = await postReport(app, key, reportData());
    const before = await prisma.pothole.findUniqueOrThrow({ where: { id: a.body.potholeId } });
    await postReport(app, key, reportData({ gps: at(2) }));
    const after = await prisma.pothole.findUniqueOrThrow({ where: { id: a.body.potholeId } });
    expect(after.priorityScore).toBeGreaterThan(before.priorityScore);
  });
});
