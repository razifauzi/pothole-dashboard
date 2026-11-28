import { randomUUID } from "node:crypto";
import { BulkTransitionResponse, PotholeStatus, PotholeSummary, type TransitionRequest } from "@pothole/shared";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { transitionExists } from "../../src/domain/transitions";
import type { BusMessage } from "../../src/events/bus";
import { makeApp } from "../helpers/app";
import { createUser, signedIn } from "../helpers/auth";
import { prisma } from "../helpers/db";
import { createNote, createPothole, createZone, daysAgo, square } from "../helpers/portal";

async function setup() {
  const { app, events } = await makeApp();
  const zoneId = await createZone();
  const admin = await signedIn(app, { name: "Aisyah" });
  const crew = await signedIn(app, { role: "CREW", zoneId, name: "Ahmad" });
  const post = (id: string, body: object, cookie = admin.cookie) =>
    request(app).post(`/api/v1/potholes/${id}/transition`).set("Cookie", cookie).send(body);
  const bulk = (body: object, cookie = admin.cookie) =>
    request(app).post("/api/v1/potholes/bulk-transition").set("Cookie", cookie).send(body);
  return { events, zoneId, admin, crew, post, bulk };
}

const bodyFor = (to: PotholeStatus, crewId: string): TransitionRequest => ({
  to,
  ...(to === "ASSIGNED" ? { assignedToId: crewId } : {}),
  ...(to === "REJECTED" ? { rejectionReason: "OTHER" as const } : {}),
});

const pairs = PotholeStatus.options.flatMap((from) => PotholeStatus.options.map((to) => [from, to] as const));

describe("transition matrix (ADMIN, spec §4.5)", () => {
  it.each(pairs)("%s → %s", async (from, to) => {
    const { admin, crew, zoneId, post } = await setup();
    const assigned = ["ASSIGNED", "IN_REPAIR", "FIXED"].includes(from);
    const p = await createPothole({ status: from, zoneId, firstReportedAt: daysAgo(1), assignedToId: assigned ? crew.user.id : null });
    if (to === "FIXED") await createNote(p.id, admin.user.id, { photoPath: "ab/proof.jpg" });
    const res = await post(p.id, bodyFor(to, crew.user.id));
    if (transitionExists(from, to)) {
      expect(res.status).toBe(200);
      expect(PotholeSummary.parse(res.body).status).toBe(to);
    } else {
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe("INVALID_TRANSITION");
    }
  });
});

describe("POST /api/v1/potholes/:id/transition", () => {
  it("verifies, sets verifiedAt and writes an audit event", async () => {
    const { admin, zoneId, post } = await setup();
    const p = await createPothole({ zoneId });
    const res = await post(p.id, { to: "VERIFIED" });
    expect(PotholeSummary.parse(res.body)).toMatchObject({ status: "VERIFIED", verifiedAt: expect.any(String) });
    const audit = await prisma.auditEvent.findFirstOrThrow({ where: { potholeId: p.id } });
    expect(audit).toMatchObject({
      actorType: "USER", actorId: admin.user.id, action: "STATUS_CHANGED",
      oldValue: { status: "NEW" }, newValue: { status: "VERIFIED" },
    });
  });

  it("assigns only an active crew member who covers the pothole's zone", async () => {
    const { admin, crew, zoneId, post } = await setup();
    const p = await createPothole({ status: "VERIFIED", zoneId });
    const north = await createZone("North", square(4, 101, 0.01));
    const outsider = await createUser({ role: "CREW", zoneId: north });
    const inactive = await createUser({ role: "CREW", zoneId, active: false });

    const wrongZone = await post(p.id, { to: "ASSIGNED", assignedToId: outsider.id });
    expect(wrongZone.status).toBe(409);
    expect(wrongZone.body.error.code).toBe("CREW_NOT_IN_ZONE");
    for (const assignedToId of [inactive.id, admin.user.id, randomUUID()]) {
      const res = await post(p.id, { to: "ASSIGNED", assignedToId });
      expect(res.status).toBe(400);
      expect(res.body.error.fields).toHaveProperty("assignedToId");
    }
    expect((await post(p.id, { to: "ASSIGNED" })).body.error.fields).toHaveProperty("assignedToId");

    const ok = await post(p.id, { to: "ASSIGNED", assignedToId: crew.user.id });
    expect(PotholeSummary.parse(ok.body)).toMatchObject({
      status: "ASSIGNED", assignedToId: crew.user.id, assignedToName: "Ahmad", assignedAt: expect.any(String),
    });
    expect(await prisma.auditEvent.count({ where: { potholeId: p.id, action: "ASSIGNED" } })).toBe(1);
  });

  it("refuses to assign a pothole that lies outside every zone", async () => {
    const { crew, post } = await setup();
    const p = await createPothole({ status: "VERIFIED", zoneId: null });
    const res = await post(p.id, { to: "ASSIGNED", assignedToId: crew.user.id });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("CREW_NOT_IN_ZONE");
  });

  it("unassigns back to VERIFIED", async () => {
    const { crew, zoneId, post } = await setup();
    const p = await createPothole({ status: "ASSIGNED", zoneId, assignedToId: crew.user.id, assignedAt: new Date() });
    const res = await post(p.id, { to: "VERIFIED" });
    expect(PotholeSummary.parse(res.body)).toMatchObject({ status: "VERIFIED", assignedToId: null, assignedAt: null });
    expect(await prisma.auditEvent.count({ where: { potholeId: p.id, action: "UNASSIGNED" } })).toBe(1);
  });

  it("requires a rejection reason and stores it", async () => {
    const { zoneId, post } = await setup();
    const p = await createPothole({ zoneId });
    const missing = await post(p.id, { to: "REJECTED" });
    expect(missing.status).toBe(400);
    expect(missing.body.error.fields).toHaveProperty("rejectionReason");
    const res = await post(p.id, { to: "REJECTED", rejectionReason: "SPEED_BUMP" });
    expect(PotholeSummary.parse(res.body)).toMatchObject({ status: "REJECTED", rejectionReason: "SPEED_BUMP" });
  });

  it("reopens and clears workflow fields", async () => {
    const { crew, zoneId, post } = await setup();
    const at = daysAgo(1);
    const p = await createPothole({
      status: "FIXED", zoneId, assignedToId: crew.user.id, verifiedAt: at, assignedAt: at, fixedAt: at,
    });
    const res = await post(p.id, { to: "NEW" });
    expect(PotholeSummary.parse(res.body)).toMatchObject({
      status: "NEW", assignedToId: null, verifiedAt: null, assignedAt: null, fixedAt: null, rejectionReason: null,
    });
    expect(await prisma.auditEvent.count({ where: { potholeId: p.id, action: "REOPENED" } })).toBe(1);
  });

  it("publishes pothole.updated for admins and the affected crew member", async () => {
    const { events, crew, zoneId, post } = await setup();
    const messages: BusMessage[] = [];
    events.subscribe((m) => messages.push(m));
    const p = await createPothole({ status: "ASSIGNED", zoneId, assignedToId: crew.user.id });
    await post(p.id, { to: "VERIFIED" });
    expect(messages).toEqual([
      { event: { type: "pothole.updated", data: { potholeId: p.id, status: "VERIFIED" } }, crewIds: [crew.user.id] },
    ]);
  });
});

describe("crew rules", () => {
  it("lets the assignee start the repair, then requires a photo note added after it started", async () => {
    const { crew, zoneId, post } = await setup();
    const p = await createPothole({ status: "ASSIGNED", zoneId, assignedToId: crew.user.id, firstReportedAt: daysAgo(2) });
    await createNote(p.id, crew.user.id, { photoPath: "ab/before.jpg", createdAt: daysAgo(1) });
    expect((await post(p.id, { to: "IN_REPAIR" }, crew.cookie)).status).toBe(200);

    const blocked = await post(p.id, { to: "FIXED" }, crew.cookie);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe("PROOF_PHOTO_REQUIRED");
    await createNote(p.id, crew.user.id, { text: "Text only" });
    expect((await post(p.id, { to: "FIXED" }, crew.cookie)).body.error.code).toBe("PROOF_PHOTO_REQUIRED");

    await createNote(p.id, crew.user.id, { photoPath: "ab/proof.jpg" });
    const fixed = await post(p.id, { to: "FIXED" }, crew.cookie);
    expect(fixed.status).toBe(200);
    expect(PotholeSummary.parse(fixed.body)).toMatchObject({ status: "FIXED", fixedAt: expect.any(String) });
  });

  it("forbids crew from verifying, rejecting or reopening their own job", async () => {
    const { crew, zoneId, post } = await setup();
    const assigned = await createPothole({ status: "ASSIGNED", zoneId, assignedToId: crew.user.id });
    const inRepair = await createPothole({ status: "IN_REPAIR", zoneId, assignedToId: crew.user.id });
    const fixed = await createPothole({ status: "FIXED", zoneId, assignedToId: crew.user.id });
    const attempts: [string, object][] = [
      [assigned.id, { to: "VERIFIED" }],
      [inRepair.id, { to: "REJECTED", rejectionReason: "OTHER" }],
      [fixed.id, { to: "NEW" }],
    ];
    for (const [id, body] of attempts) {
      const res = await post(id, body, crew.cookie);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("FORBIDDEN");
    }
    expect((await post(assigned.id, { to: "FIXED" }, crew.cookie)).body.error.code).toBe("INVALID_TRANSITION");
  });

  it("answers 404 to crew acting on someone else's job and changes nothing", async () => {
    const { crew, zoneId, post } = await setup();
    const other = await createUser({ role: "CREW", zoneId });
    const p = await createPothole({ status: "ASSIGNED", zoneId, assignedToId: other.id });
    expect((await post(p.id, { to: "IN_REPAIR" }, crew.cookie)).status).toBe(404);
    expect((await prisma.pothole.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("ASSIGNED");
  });
});

describe("POST /api/v1/potholes/bulk-transition", () => {
  it("applies each id independently", async () => {
    const { zoneId, bulk } = await setup();
    const fresh = await createPothole({ zoneId });
    const done = await createPothole({ status: "FIXED", zoneId });
    const missing = randomUUID();
    const res = await bulk({ ids: [fresh.id, done.id, missing], to: "VERIFIED" });
    expect(res.status).toBe(200);
    expect(BulkTransitionResponse.parse(res.body)).toEqual({
      updated: [fresh.id],
      failed: [
        { id: done.id, code: "INVALID_TRANSITION", message: expect.any(String) },
        { id: missing, code: "NOT_FOUND", message: "Pothole not found" },
      ],
    });
  });

  it("is ADMIN-only and validates the body", async () => {
    const { crew, zoneId, bulk } = await setup();
    const p = await createPothole({ zoneId });
    expect((await bulk({ ids: [p.id], to: "VERIFIED" }, crew.cookie)).status).toBe(403);
    expect((await bulk({ ids: [], to: "VERIFIED" })).status).toBe(400);
  });
});
