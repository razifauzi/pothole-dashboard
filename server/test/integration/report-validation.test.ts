import { describe, expect, it } from "vitest";
import { createTestDevice, makeApp } from "../helpers/app";
import { prisma } from "../helpers/db";
import { postReport, reportData } from "../helpers/reports";

describe("POST /api/v1/device/reports validation", () => {
  it("requires a photo", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice();
    const res = await postReport(app, key, reportData(), null);
    expect(res.status).toBe(400);
    expect(res.body.error.fields.photo).toBeDefined();
  });

  it("requires the data field", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice();
    const res = await postReport(app, key, undefined);
    expect(res.status).toBe(400);
    expect(res.body.error.fields.data).toBeDefined();
  });

  it("rejects data that is not JSON", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice();
    const res = await postReport(app, key, "{not json");
    expect(res.status).toBe(400);
    expect(res.body.error.fields.data).toMatch(/JSON/);
  });

  it("reports nested field errors by path", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice();
    const res = await postReport(app, key, reportData({ gps: { lat: 91 } }));
    expect(res.status).toBe(400);
    expect(res.body.error.fields["gps.lat"]).toBeDefined();
  });

  it("rejects a photo that is not an image", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice();
    const res = await postReport(app, key, reportData(), Buffer.from("definitely not a jpeg"));
    expect(res.status).toBe(400);
    expect(res.body.error.fields.photo).toBeDefined();
  });

  it("returns 413 for photos over 2 MB", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice();
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(2 * 1024 * 1024 + 1024)]);
    const res = await postReport(app, key, reportData(), big);
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("writes nothing when validation fails", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice();
    await postReport(app, key, reportData({ gps: { lat: 91 } }));
    expect(await prisma.report.count()).toBe(0);
    expect(await prisma.pothole.count()).toBe(0);
  });
});
