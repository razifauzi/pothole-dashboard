import request from "supertest";
import { describe, expect, it } from "vitest";
import { createTestDevice, makeApp } from "../helpers/app";
import { prisma } from "../helpers/db";

describe("device authentication", () => {
  it("rejects requests without a key", async () => {
    const { app } = await makeApp();
    const res = await request(app).post("/api/v1/device/heartbeat").send({});
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
  });

  it("rejects an unknown key", async () => {
    const { app } = await makeApp();
    const res = await request(app).post("/api/v1/device/heartbeat").set("X-Device-Key", "wrong").send({});
    expect(res.status).toBe(401);
  });

  it("rejects an inactive device", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice({ active: false });
    const res = await request(app).post("/api/v1/device/heartbeat").set("X-Device-Key", key).send({});
    expect(res.status).toBe(401);
  });
});

describe("POST /api/v1/device/heartbeat", () => {
  it("updates lastSeenAt, firmware and battery", async () => {
    const { app } = await makeApp();
    const { device, key } = await createTestDevice();
    const res = await request(app)
      .post("/api/v1/device/heartbeat")
      .set("X-Device-Key", key)
      .send({ firmwareVersion: "1.2.0", batteryPct: 55, queuedReports: 3 });
    expect(res.status).toBe(204);
    const updated = await prisma.device.findUniqueOrThrow({ where: { id: device.id } });
    expect(updated.lastSeenAt).not.toBeNull();
    expect(updated.firmwareVersion).toBe("1.2.0");
    expect(updated.batteryPct).toBe(55);
  });

  it("rejects an invalid body", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice();
    const res = await request(app).post("/api/v1/device/heartbeat").set("X-Device-Key", key).send({ batteryPct: 150 });
    expect(res.status).toBe(400);
    expect(res.body.error.fields.batteryPct).toBeDefined();
  });

  it("rejects an oversized JSON body with 413", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice();
    const res = await request(app)
      .post("/api/v1/device/heartbeat")
      .set("X-Device-Key", key)
      .send({ firmwareVersion: "x".repeat(11 * 1024) });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("rejects malformed JSON with 400", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice();
    const res = await request(app)
      .post("/api/v1/device/heartbeat")
      .set("X-Device-Key", key)
      .set("Content-Type", "application/json")
      .send('{"batteryPct":');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });
});

describe("device rate limiting", () => {
  it("returns 429 after the per-device limit", async () => {
    const { app } = await makeApp({ deviceRateLimitPerMin: 2 });
    const { key } = await createTestDevice();
    const send = () => request(app).post("/api/v1/device/heartbeat").set("X-Device-Key", key).send({});
    expect((await send()).status).toBe(204);
    expect((await send()).status).toBe(204);
    const third = await send();
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe("RATE_LIMITED");
    expect(third.headers["retry-after"]).toBeDefined();
  });

  it("limits each device independently", async () => {
    const { app } = await makeApp({ deviceRateLimitPerMin: 2 });
    const a = await createTestDevice({ name: "Car A" });
    const b = await createTestDevice({ name: "Car B" });
    const send = (key: string) => request(app).post("/api/v1/device/heartbeat").set("X-Device-Key", key).send({});
    await send(a.key);
    await send(a.key);
    expect((await send(a.key)).status).toBe(429);
    expect((await send(b.key)).status).toBe(204);
  });
});
