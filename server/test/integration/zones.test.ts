import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createTestDevice, makeApp } from "../helpers/app";
import { prisma } from "../helpers/db";
import { BASE, postReport, reportData } from "../helpers/reports";

function squareWkt(lat: number, lng: number, half: number) {
  const [w, e, s, n] = [lng - half, lng + half, lat - half, lat + half];
  return `POLYGON((${w} ${s}, ${e} ${s}, ${e} ${n}, ${w} ${n}, ${w} ${s}))`;
}

async function insertZone(name: string, wkt: string) {
  const id = randomUUID();
  await prisma.$executeRaw`
    INSERT INTO "Zone" (id, name, boundary, "createdAt", "updatedAt")
    VALUES (${id}, ${name}, ST_GeomFromText(${wkt}, 4326), now(), now())`;
  return id;
}

async function insertIgnoreZone(label: string, wkt: string) {
  await prisma.$executeRaw`
    INSERT INTO "IgnoreZone" (id, label, area, "createdAt", "updatedAt")
    VALUES (${randomUUID()}, ${label}, ST_GeomFromText(${wkt}, 4326), now(), now())`;
}

async function fixedPothole(daysAgo: number) {
  const fixedAt = new Date(Date.now() - daysAgo * 86_400_000);
  return prisma.pothole.create({
    data: { ...BASE, status: "FIXED", fixedAt, firstReportedAt: fixedAt, lastReportedAt: fixedAt, reportCount: 1 },
  });
}

async function setup() {
  const { app } = await makeApp();
  const { key } = await createTestDevice();
  return { app, key };
}

describe("zones", () => {
  it("assigns the zone containing the pothole", async () => {
    const { app, key } = await setup();
    const zoneId = await insertZone("Central", squareWkt(BASE.lat, BASE.lng, 0.01));
    const res = await postReport(app, key, reportData());
    const p = await prisma.pothole.findUniqueOrThrow({ where: { id: res.body.potholeId } });
    expect(p.zoneId).toBe(zoneId);
  });

  it("leaves zone empty when outside every zone", async () => {
    const { app, key } = await setup();
    await insertZone("Far away", squareWkt(5, 100, 0.01));
    const res = await postReport(app, key, reportData());
    const p = await prisma.pothole.findUniqueOrThrow({ where: { id: res.body.potholeId } });
    expect(p.zoneId).toBeNull();
  });
});

describe("ignore zones", () => {
  it("stores the report as suppressed without creating a pothole", async () => {
    const { app, key } = await setup();
    await insertIgnoreZone("Speed bump", squareWkt(BASE.lat, BASE.lng, 0.0001));
    const res = await postReport(app, key, reportData());
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ potholeId: null, isNewPothole: false });
    const report = await prisma.report.findUniqueOrThrow({ where: { id: res.body.reportId } });
    expect(report.suppressed).toBe(true);
    expect(await prisma.pothole.count()).toBe(0);
  });
});

describe("recurring potholes", () => {
  it("links to a pothole fixed within 90 days", async () => {
    const { app, key } = await setup();
    const old = await fixedPothole(30);
    const res = await postReport(app, key, reportData());
    expect(res.body.isNewPothole).toBe(true);
    const p = await prisma.pothole.findUniqueOrThrow({ where: { id: res.body.potholeId } });
    expect(p.isRecurring).toBe(true);
    expect(p.previousPotholeId).toBe(old.id);
  });

  it("does not link to a pothole fixed more than 90 days ago", async () => {
    const { app, key } = await setup();
    await fixedPothole(120);
    const res = await postReport(app, key, reportData());
    const p = await prisma.pothole.findUniqueOrThrow({ where: { id: res.body.potholeId } });
    expect(p.isRecurring).toBe(false);
    expect(p.previousPotholeId).toBeNull();
  });
});
