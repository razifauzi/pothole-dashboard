import { readdir } from "node:fs/promises";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createTestDevice, makeApp } from "../helpers/app";
import { prisma } from "../helpers/db";
import { postReport, reportData, testJpeg } from "../helpers/reports";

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
  it("rejects a request with an extra multipart field", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice();
    const res = await request(app)
      .post("/api/v1/device/reports")
      .set("X-Device-Key", key)
      .field("data", JSON.stringify(reportData()))
      .field("extra", "x")
      .attach("photo", await testJpeg(), { filename: "p.jpg", contentType: "image/jpeg" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.fields).toBeDefined();
    expect(await prisma.report.count()).toBe(0);
  });

  it("writes no rows and no files for an invalid photo", async () => {
    const { app, photoDir } = await makeApp();
    const { key } = await createTestDevice();
    const res = await postReport(app, key, reportData(), Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01, 0x02, 0x03]));
    expect(res.status).toBe(400);
    expect(await prisma.report.count()).toBe(0);
    expect(await prisma.pothole.count()).toBe(0);
    const files = (await readdir(photoDir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile());
    expect(files).toHaveLength(0);
  });
});
