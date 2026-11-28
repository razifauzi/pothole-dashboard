import { readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createTestDevice, makeApp } from "../helpers/app";
import { prisma } from "../helpers/db";
import { postReport, reportData } from "../helpers/reports";

async function countJpegs(dir: string) {
  const entries = await readdir(dir, { recursive: true });
  return entries.filter((e) => String(e).endsWith(".jpg")).length;
}

describe("POST /api/v1/device/reports ingestion", () => {
  it("creates a report and a new pothole", async () => {
    const { app, photoDir } = await makeApp();
    const { device, key } = await createTestDevice();
    const data = reportData({
      accel: { peakG: 2.7 },
      gps: { speedKmh: 30 },
      measurement: { lengthCm: 40, widthCm: 25, depthCm: 5, method: "ULTRASONIC", confidence: 0.8 },
      firmwareVersion: "1.0.3",
      batteryPct: 87,
    });

    const res = await postReport(app, key, data);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ reportId: expect.any(String), potholeId: expect.any(String), isNewPothole: true });

    const report = await prisma.report.findUniqueOrThrow({ where: { id: res.body.reportId } });
    expect(report.severityScore).toBe(2.7);
    expect(report.severityLevel).toBe("HIGH");
    expect(report.areaCm2).toBe(1000);
    expect(existsSync(join(photoDir, report.photoPath))).toBe(true);
    expect(existsSync(join(photoDir, report.thumbPath))).toBe(true);

    const pothole = await prisma.pothole.findUniqueOrThrow({ where: { id: res.body.potholeId } });
    expect(pothole.status).toBe("NEW");
    expect(pothole.reportCount).toBe(1);
    expect(pothole.severityLevel).toBe("HIGH");
    expect(pothole.areaCm2).toBe(1000);
    expect(pothole.priorityScore).toBeGreaterThan(0);

    const audit = await prisma.auditEvent.findMany({ where: { potholeId: pothole.id } });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: "CREATED", actorType: "DEVICE", actorId: device.id });

    const updated = await prisma.device.findUniqueOrThrow({ where: { id: device.id } });
    expect(updated.lastSeenAt).not.toBeNull();
    expect(updated.firmwareVersion).toBe("1.0.3");
    expect(updated.batteryPct).toBe(87);
  });

  it("uses receive time when capturedAt is null", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice();
    const res = await postReport(app, key, reportData({ capturedAt: null }));
    const report = await prisma.report.findUniqueOrThrow({ where: { id: res.body.reportId } });
    expect(Math.abs(report.capturedAt.getTime() - report.receivedAt.getTime())).toBeLessThan(5_000);
  });

  it("flags lowConfidenceLocation when GPS accuracy is worse than 25 m", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice();
    const res = await postReport(app, key, reportData({ gps: { accuracyM: 30 } }));
    expect(res.status).toBe(201);
    const report = await prisma.report.findUniqueOrThrow({ where: { id: res.body.reportId } });
    expect(report.lowConfidenceLocation).toBe(true);
  });

  it("returns 200 with the same ids for a duplicate clientReportId and stores nothing new", async () => {
    const { app, photoDir } = await makeApp();
    const { key } = await createTestDevice();
    const data = reportData();

    const first = await postReport(app, key, data);
    const second = await postReport(app, key, data);

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body).toEqual({ reportId: first.body.reportId, potholeId: first.body.potholeId, isNewPothole: false });
    expect(await prisma.report.count()).toBe(1);
    expect(await countJpegs(photoDir)).toBe(2);
  });

  it("treats the same clientReportId from different devices as different reports", async () => {
    const { app } = await makeApp();
    const a = await createTestDevice({ name: "A" });
    const b = await createTestDevice({ name: "B" });
    const data = reportData();
    expect((await postReport(app, a.key, data)).status).toBe(201);
    expect((await postReport(app, b.key, data)).status).toBe(201);
  });
});
