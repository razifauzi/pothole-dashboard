import { randomUUID } from "node:crypto";
import { Device, DeviceListResponse, DeviceWithKey } from "@pothole/shared";
import type { Express } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createTestDevice, makeApp } from "../helpers/app";
import { signedIn } from "../helpers/auth";
import { createPothole, createReportFor, createZone, daysAgo } from "../helpers/portal";

async function setup() {
  const { app, photoDir } = await makeApp();
  const admin = await signedIn(app);
  const as = (cookie = admin.cookie) => ({
    get: (url: string) => request(app).get(url).set("Cookie", cookie),
    post: (url: string, body: object = {}) => request(app).post(url).set("Cookie", cookie).send(body),
    patch: (url: string, body: object) => request(app).patch(url).set("Cookie", cookie).send(body),
  });
  return { app, photoDir, api: as(), as };
}

const heartbeat = (app: Express, key: string) =>
  request(app).post("/api/v1/device/heartbeat").set("X-Device-Key", key).send({ batteryPct: 80 });

describe("devices admin", () => {
  it("registers a device and shows its key exactly once; the key works on the device API", async () => {
    const { app, api } = await setup();
    const res = await api.post("/api/v1/devices", { name: "Car 9" });
    expect(res.status).toBe(201);
    const created = DeviceWithKey.parse(res.body);
    expect(created.device).toMatchObject({ name: "Car 9", active: true, online: false, reports24h: 0, lastSeenAt: null });

    expect((await heartbeat(app, created.apiKey)).status).toBe(204);
    const list = DeviceListResponse.parse((await api.get("/api/v1/devices")).body);
    expect(list.items).toEqual([expect.objectContaining({ id: created.device.id, online: true, batteryPct: 80 })]);
    const raw = JSON.stringify(list);
    expect(raw).not.toContain(created.apiKey);
    expect(raw).not.toContain("apiKeyHash");
  });

  it("counts reports received in the last 24 hours", async () => {
    const { photoDir, api } = await setup();
    const { device } = await createTestDevice();
    const p = await createPothole();
    await createReportFor(p.id, device.id, photoDir);
    await createReportFor(p.id, device.id, photoDir);
    await createReportFor(p.id, device.id, photoDir, { receivedAt: daysAgo(2) });
    const list = DeviceListResponse.parse((await api.get("/api/v1/devices")).body);
    expect(list.items[0]).toMatchObject({ id: device.id, reports24h: 2 });
  });

  it("renames and disables; a disabled device is refused by the device API", async () => {
    const { app, api } = await setup();
    const { device, key } = await createTestDevice();
    const res = await api.patch(`/api/v1/devices/${device.id}`, { name: "Old car", active: false });
    expect(res.status).toBe(200);
    expect(Device.parse(res.body)).toMatchObject({ name: "Old car", active: false });
    expect((await heartbeat(app, key)).status).toBe(401);
  });

  it("rotates the key: the old key stops working, the new one works", async () => {
    const { app, api } = await setup();
    const { device, key } = await createTestDevice();
    const res = await api.post(`/api/v1/devices/${device.id}/rotate-key`);
    expect(res.status).toBe(200);
    const rotated = DeviceWithKey.parse(res.body);
    expect(rotated.apiKey).not.toBe(key);
    expect((await heartbeat(app, key)).status).toBe(401);
    expect((await heartbeat(app, rotated.apiKey)).status).toBe(204);
  });

  it("validates input and answers 404 for unknown devices", async () => {
    const { api } = await setup();
    const blank = await api.post("/api/v1/devices", { name: "  " });
    expect(blank.status).toBe(400);
    expect(blank.body.error.fields).toHaveProperty("name");
    expect((await api.patch(`/api/v1/devices/${randomUUID()}`, { name: "x" })).status).toBe(404);
    expect((await api.post(`/api/v1/devices/${randomUUID()}/rotate-key`)).status).toBe(404);
  });

  it("is ADMIN-only", async () => {
    const { app, as } = await setup();
    const zoneId = await createZone();
    const crew = await signedIn(app, { role: "CREW", zoneId });
    expect((await as(crew.cookie).get("/api/v1/devices")).status).toBe(403);
    expect((await as(crew.cookie).post("/api/v1/devices", { name: "Sneaky" })).status).toBe(403);
  });
});
