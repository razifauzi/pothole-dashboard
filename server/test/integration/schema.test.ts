import { describe, expect, it } from "vitest";
import { prisma } from "../helpers/db";

describe("database schema", () => {
  it("has PostGIS available", async () => {
    const rows = await prisma.$queryRaw<{ v: string }[]>`SELECT PostGIS_Version() AS v`;
    expect(rows[0].v).toMatch(/^3\./);
  });

  it("enforces unique clientReportId per device", async () => {
    const device = await prisma.device.create({ data: { name: "d", apiKeyHash: "h1" } });
    const data = {
      clientReportId: "same",
      deviceId: device.id,
      capturedAt: new Date(),
      lat: 3.1,
      lng: 101.6,
      trigger: "ACCEL_SPIKE" as const,
      severityScore: 1,
      severityLevel: "LOW" as const,
      photoPath: "a.jpg",
      thumbPath: "a_thumb.jpg",
    };
    await prisma.report.create({ data });
    await expect(prisma.report.create({ data })).rejects.toMatchObject({ code: "P2002" });
  });

  it("allows one AI analysis per report and cascades on report delete", async () => {
    const device = await prisma.device.create({ data: { name: "d", apiKeyHash: "h2" } });
    const report = await prisma.report.create({
      data: {
        clientReportId: "r1",
        deviceId: device.id,
        capturedAt: new Date(),
        lat: 3.1,
        lng: 101.6,
        trigger: "ACCEL_SPIKE",
        severityScore: 1,
        severityLevel: "LOW",
        photoPath: "a.jpg",
        thumbPath: "a_thumb.jpg",
      },
    });
    const a = await prisma.aiAnalysis.create({ data: { reportId: report.id, provider: "openai", model: "gpt-5.4-nano" } });
    expect(a).toMatchObject({ status: "PENDING", attempts: 0, isPothole: null, analyzedAt: null });
    await expect(
      prisma.aiAnalysis.create({ data: { reportId: report.id, provider: "openai", model: "gpt-5.4-nano" } }),
    ).rejects.toMatchObject({ code: "P2002" });

    await prisma.report.delete({ where: { id: report.id } });
    expect(await prisma.aiAnalysis.count()).toBe(0);
  });

  it("stores notes and deletes them with their pothole", async () => {
    const user = await prisma.user.create({
      data: { name: "A", email: "a@test.my", passwordHash: "x", role: "ADMIN" },
    });
    const now = new Date();
    const pothole = await prisma.pothole.create({
      data: { lat: 3.1, lng: 101.6, firstReportedAt: now, lastReportedAt: now, reportCount: 1 },
    });
    const note = await prisma.note.create({
      data: { potholeId: pothole.id, authorId: user.id, text: "Cones placed", photoPath: "ab/x.jpg", thumbPath: "ab/x_thumb.jpg" },
    });
    expect(note.photoPath).toBe("ab/x.jpg");
    await prisma.pothole.delete({ where: { id: pothole.id } });
    expect(await prisma.note.count()).toBe(0);
  });
});
