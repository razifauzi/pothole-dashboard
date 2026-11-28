import { randomUUID } from "node:crypto";
import { IgnoreZone, IgnoreZoneListResponse, Zone, ZoneListResponse, type GeoPolygon } from "@pothole/shared";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createTestDevice, makeApp } from "../helpers/app";
import { createUser, signedIn } from "../helpers/auth";
import { prisma } from "../helpers/db";
import { createPothole, createZone, square } from "../helpers/portal";
import { BASE, postReport, reportData } from "../helpers/reports";

async function setup() {
  const { app } = await makeApp();
  const admin = await signedIn(app);
  const as = (cookie: string) => ({
    get: (url: string) => request(app).get(url).set("Cookie", cookie),
    post: (url: string, body: object) => request(app).post(url).set("Cookie", cookie).send(body),
    patch: (url: string, body: object) => request(app).patch(url).set("Cookie", cookie).send(body),
    del: (url: string) => request(app).delete(url).set("Cookie", cookie),
  });
  return { app, admin, api: as(admin.cookie), as };
}

const ring = square(BASE.lat, BASE.lng, 0.01);
const bowTie: GeoPolygon = { type: "Polygon", coordinates: [[[101, 3], [101.01, 3.01], [101.01, 3], [101, 3.01], [101, 3]]] };

describe("zones", () => {
  it("creates, lists, updates and deletes zones with GeoJSON in and out", async () => {
    const { api } = await setup();
    const res = await api.post("/api/v1/zones", { name: "Central", boundary: ring });
    expect(res.status).toBe(201);
    const created = Zone.parse(res.body);
    expect(created).toMatchObject({ name: "Central", boundary: ring });
    expect(ZoneListResponse.parse((await api.get("/api/v1/zones")).body).items).toEqual([created]);

    const renamed = Zone.parse((await api.patch(`/api/v1/zones/${created.id}`, { name: "City" })).body);
    expect(renamed).toMatchObject({ name: "City", boundary: ring });
    const moved = square(BASE.lat + 0.1, BASE.lng, 0.01);
    expect(Zone.parse((await api.patch(`/api/v1/zones/${created.id}`, { boundary: moved })).body)).toMatchObject({ name: "City", boundary: moved });

    expect((await api.del(`/api/v1/zones/${created.id}`)).status).toBe(204);
    expect(ZoneListResponse.parse((await api.get("/api/v1/zones")).body).items).toEqual([]);
  });

  it("is used by ingestion to assign new potholes", async () => {
    const { app, api } = await setup();
    const zone = Zone.parse((await api.post("/api/v1/zones", { name: "Central", boundary: ring })).body);
    const { key } = await createTestDevice();
    const report = await postReport(app, key, reportData());
    const pothole = await prisma.pothole.findUniqueOrThrow({ where: { id: report.body.potholeId } });
    expect(pothole.zoneId).toBe(zone.id);
  });

  it("rejects open and self-intersecting polygons", async () => {
    const { api } = await setup();
    const open = { type: "Polygon", coordinates: [ring.coordinates[0]!.slice(0, 4)] };
    const openRes = await api.post("/api/v1/zones", { name: "Open", boundary: open });
    expect(openRes.status).toBe(400);
    expect(Object.keys(openRes.body.error.fields)[0]).toMatch(/^boundary/);
    const crossed = await api.post("/api/v1/zones", { name: "Bow tie", boundary: bowTie });
    expect(crossed.status).toBe(400);
    expect(crossed.body.error.fields).toEqual({ boundary: "Polygon edges must not cross" });
    expect(await prisma.zone.count()).toBe(0);
  });

  it("refuses to delete a zone that still has crew, and unzones its potholes on delete", async () => {
    const { api } = await setup();
    const zone = Zone.parse((await api.post("/api/v1/zones", { name: "Central", boundary: ring })).body);
    const crew = await createUser({ role: "CREW", zoneId: zone.id });
    const conflict = await api.del(`/api/v1/zones/${zone.id}`);
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe("CONFLICT");

    await prisma.user.update({ where: { id: crew.id }, data: { zoneId: null, role: "ADMIN" } });
    const pothole = await createPothole({ zoneId: zone.id });
    expect((await api.del(`/api/v1/zones/${zone.id}`)).status).toBe(204);
    expect((await prisma.pothole.findUniqueOrThrow({ where: { id: pothole.id } })).zoneId).toBeNull();
  });

  it("lets crew read zones but not change them", async () => {
    const { app, api, as } = await setup();
    const zone = Zone.parse((await api.post("/api/v1/zones", { name: "Central", boundary: ring })).body);
    const crew = as((await signedIn(app, { role: "CREW", zoneId: zone.id })).cookie);
    expect((await crew.get("/api/v1/zones")).status).toBe(200);
    expect((await crew.post("/api/v1/zones", { name: "Mine", boundary: ring })).status).toBe(403);
    expect((await crew.patch(`/api/v1/zones/${zone.id}`, { name: "Mine" })).status).toBe(403);
    expect((await crew.del(`/api/v1/zones/${zone.id}`)).status).toBe(403);
  });

  it("answers 404 for unknown zones", async () => {
    const { api } = await setup();
    expect((await api.patch(`/api/v1/zones/${randomUUID()}`, { name: "x" })).status).toBe(404);
    expect((await api.del(`/api/v1/zones/${randomUUID()}`)).status).toBe(404);
  });
});

describe("ignore zones", () => {
  it("creates with createdById, suppresses reports inside, updates and deletes", async () => {
    const { app, admin, api } = await setup();
    const area = square(BASE.lat, BASE.lng, 0.0001);
    const res = await api.post("/api/v1/ignore-zones", { label: "Speed bump", area });
    expect(res.status).toBe(201);
    const created = IgnoreZone.parse(res.body);
    expect(created).toMatchObject({ label: "Speed bump", area, createdById: admin.user.id });

    const { key } = await createTestDevice();
    const report = await postReport(app, key, reportData());
    expect(report.body).toMatchObject({ potholeId: null });

    expect(IgnoreZone.parse((await api.patch(`/api/v1/ignore-zones/${created.id}`, { label: "Bump" })).body).label).toBe("Bump");
    expect(IgnoreZoneListResponse.parse((await api.get("/api/v1/ignore-zones")).body).items).toHaveLength(1);
    expect((await api.del(`/api/v1/ignore-zones/${created.id}`)).status).toBe(204);
    expect((await api.del(`/api/v1/ignore-zones/${created.id}`)).status).toBe(404);
  });

  it("rejects self-intersecting areas and is ADMIN-only", async () => {
    const { app, api, as } = await setup();
    const res = await api.post("/api/v1/ignore-zones", { label: "x", area: bowTie });
    expect(res.status).toBe(400);
    expect(res.body.error.fields).toEqual({ area: "Polygon edges must not cross" });
    const crew = as((await signedIn(app, { role: "CREW", zoneId: await createZone() })).cookie);
    expect((await crew.get("/api/v1/ignore-zones")).status).toBe(403);
    expect((await crew.post("/api/v1/ignore-zones", { label: "x", area: square(BASE.lat, BASE.lng, 0.001) })).status).toBe(403);
  });
});
