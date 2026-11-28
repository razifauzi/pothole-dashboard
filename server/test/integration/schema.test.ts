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
});
