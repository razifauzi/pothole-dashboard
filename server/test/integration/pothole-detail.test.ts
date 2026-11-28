import { randomUUID } from "node:crypto";
import { AuditListResponse, PotholeDetail } from "@pothole/shared";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createTestDevice, makeApp } from "../helpers/app";
import { createUser, signedIn } from "../helpers/auth";
import { prisma } from "../helpers/db";
import { createNote, createPothole, createReportFor, createZone, daysAgo } from "../helpers/portal";

describe("GET /api/v1/potholes/:id", () => {
  it("returns reports newest first, notes oldest first and the measurement source", async () => {
    const { app, photoDir } = await makeApp();
    const { user: admin, cookie } = await signedIn(app, { name: "Aisyah" });
    const { device } = await createTestDevice({ name: "Car 7" });
    const pothole = await createPothole({
      lengthCm: 40, widthCm: 25, depthCm: 5, areaCm2: 1000, measurementConfidence: 0.8, reportCount: 2,
    });
    const older = await createReportFor(pothole.id, device.id, photoDir, {
      capturedAt: daysAgo(1), lengthCm: 40, widthCm: 25, depthCm: 5, areaCm2: 1000,
      measurementMethod: "ULTRASONIC", measurementConfidence: 0.8,
    });
    const newer = await createReportFor(pothole.id, device.id, photoDir, { capturedAt: new Date() });
    const n1 = await createNote(pothole.id, admin.id, { text: "First", createdAt: daysAgo(1) });
    const n2 = await createNote(pothole.id, admin.id, { text: "Second", photoPath: "ab/x.jpg", thumbPath: "ab/x_thumb.jpg" });

    const res = await request(app).get(`/api/v1/potholes/${pothole.id}`).set("Cookie", cookie);
    expect(res.status).toBe(200);
    const detail = PotholeDetail.parse(res.body);
    expect(detail.reports.map((r) => r.id)).toEqual([newer.id, older.id]);
    expect(detail.reports[0]).toMatchObject({
      deviceName: "Car 7",
      photoUrl: `/api/v1/photos/${newer.id}`,
      thumbUrl: `/api/v1/photos/${newer.id}/thumb`,
      ai: null,
    });
    expect(detail).toMatchObject({
      measurementMethod: "ULTRASONIC",
      measurementConfidence: 0.8,
      thumbnailUrl: `/api/v1/photos/${newer.id}/thumb`,
    });
    expect(detail.notes).toEqual([
      { id: n1.id, authorId: admin.id, authorName: "Aisyah", text: "First", photoUrl: null, createdAt: n1.createdAt.toISOString() },
      { id: n2.id, authorId: admin.id, authorName: "Aisyah", text: "Second", photoUrl: `/api/v1/photos/${n2.id}`, createdAt: n2.createdAt.toISOString() },
    ]);
  });

  it("has no measurement source when the pothole has no measurements", async () => {
    const { app } = await makeApp();
    const { cookie } = await signedIn(app);
    const pothole = await createPothole();
    const detail = PotholeDetail.parse((await request(app).get(`/api/v1/potholes/${pothole.id}`).set("Cookie", cookie)).body);
    expect(detail).toMatchObject({ measurementMethod: null, measurementConfidence: null, reports: [], notes: [] });
  });

  it("answers 404 for unknown and malformed ids", async () => {
    const { app } = await makeApp();
    const { cookie } = await signedIn(app);
    for (const id of [randomUUID(), "not-a-uuid"]) {
      const res = await request(app).get(`/api/v1/potholes/${id}`).set("Cookie", cookie);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("NOT_FOUND");
    }
  });

  it("answers 404 to crew for someone else's pothole and 200 for their own", async () => {
    const { app } = await makeApp();
    const zoneId = await createZone();
    const crew = await signedIn(app, { role: "CREW", zoneId });
    const other = await createUser({ role: "CREW", zoneId });
    const mine = await createPothole({ status: "ASSIGNED", assignedToId: crew.user.id, zoneId });
    const theirs = await createPothole({ status: "ASSIGNED", assignedToId: other.id, zoneId });
    expect((await request(app).get(`/api/v1/potholes/${mine.id}`).set("Cookie", crew.cookie)).status).toBe(200);
    expect((await request(app).get(`/api/v1/potholes/${theirs.id}`).set("Cookie", crew.cookie)).status).toBe(404);
  });
});

describe("GET /api/v1/potholes/:id/audit", () => {
  it("lists events newest first with actor names", async () => {
    const { app } = await makeApp();
    const { user: admin, cookie } = await signedIn(app, { name: "Aisyah" });
    const { device } = await createTestDevice({ name: "Car 7" });
    const { id: potholeId } = await createPothole();
    await prisma.auditEvent.create({
      data: { potholeId, actorType: "DEVICE", actorId: device.id, action: "CREATED", newValue: { reportId: "r1" }, createdAt: daysAgo(1) },
    });
    await prisma.auditEvent.create({
      data: { potholeId, actorType: "USER", actorId: admin.id, action: "STATUS_CHANGED", oldValue: { status: "NEW" }, newValue: { status: "VERIFIED" } },
    });
    await prisma.auditEvent.create({ data: { potholeId, actorType: "SYSTEM", action: "AI_ANALYZED", createdAt: daysAgo(2) } });

    const res = await request(app).get(`/api/v1/potholes/${potholeId}/audit`).set("Cookie", cookie);
    expect(res.status).toBe(200);
    const { items } = AuditListResponse.parse(res.body);
    expect(items.map((e) => e.action)).toEqual(["STATUS_CHANGED", "CREATED", "AI_ANALYZED"]);
    expect(items[0]).toMatchObject({ actorType: "USER", actorName: "Aisyah", oldValue: { status: "NEW" }, newValue: { status: "VERIFIED" } });
    expect(items[1]).toMatchObject({ actorType: "DEVICE", actorName: "Car 7" });
    expect(items[2]).toMatchObject({ actorType: "SYSTEM", actorId: null, actorName: null, oldValue: null, newValue: null });
  });

  it("answers 404 to crew who are not assigned", async () => {
    const { app } = await makeApp();
    const zoneId = await createZone();
    const crew = await signedIn(app, { role: "CREW", zoneId });
    const pothole = await createPothole();
    expect((await request(app).get(`/api/v1/potholes/${pothole.id}/audit`).set("Cookie", crew.cookie)).status).toBe(404);
  });
});
