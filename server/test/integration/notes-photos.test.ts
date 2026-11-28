import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { Note } from "@pothole/shared";
import type { Express } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import type { BusMessage } from "../../src/events/bus";
import { createTestDevice, makeApp } from "../helpers/app";
import { createUser, signedIn } from "../helpers/auth";
import { prisma } from "../helpers/db";
import { createNote, createPothole, createReportFor, createZone } from "../helpers/portal";
import { testJpeg } from "../helpers/reports";

async function setup() {
  const { app, photoDir, events } = await makeApp();
  const zoneId = await createZone();
  const admin = await signedIn(app, { name: "Aisyah" });
  const crew = await signedIn(app, { role: "CREW", zoneId, name: "Ahmad" });
  const { device } = await createTestDevice();
  return { app, photoDir, events, zoneId, admin, crew, device };
}

function addNote(app: Express, potholeId: string, cookie: string, text?: string, photo?: Buffer) {
  const req = request(app).post(`/api/v1/potholes/${potholeId}/notes`).set("Cookie", cookie);
  if (text !== undefined) req.field("text", text);
  if (photo) req.attach("photo", photo, { filename: "proof.jpg", contentType: "image/jpeg" });
  return req;
}

describe("POST /api/v1/potholes/:id/notes", () => {
  it("adds a text note with an audit event and a pothole.updated event", async () => {
    const { app, events, admin } = await setup();
    const messages: BusMessage[] = [];
    events.subscribe((m) => messages.push(m));
    const p = await createPothole();
    const res = await addNote(app, p.id, admin.cookie, "Cones placed");
    expect(res.status).toBe(201);
    expect(Note.parse(res.body)).toMatchObject({ authorId: admin.user.id, authorName: "Aisyah", text: "Cones placed", photoUrl: null });
    expect(await prisma.auditEvent.findFirstOrThrow({ where: { potholeId: p.id } })).toMatchObject({
      action: "NOTE_ADDED", actorType: "USER", actorId: admin.user.id,
    });
    expect(messages.map((m) => m.event)).toEqual([{ type: "pothole.updated", data: { potholeId: p.id, status: "NEW" } }]);
  });

  it("stores an optional photo with a thumbnail and serves it back", async () => {
    const { app, photoDir, admin } = await setup();
    const p = await createPothole();
    const res = await addNote(app, p.id, admin.cookie, "Patched", await testJpeg());
    expect(res.status).toBe(201);
    const note = Note.parse(res.body);
    expect(note.photoUrl).toBe(`/api/v1/photos/${note.id}`);
    const row = await prisma.note.findUniqueOrThrow({ where: { id: note.id } });
    expect(existsSync(join(photoDir, row.photoPath!))).toBe(true);
    expect(existsSync(join(photoDir, row.thumbPath!))).toBe(true);
    const photo = await request(app).get(note.photoUrl!).set("Cookie", admin.cookie);
    expect(photo.status).toBe(200);
    expect(photo.headers["content-type"]).toBe("image/jpeg");
    expect((await request(app).get(`${note.photoUrl}/thumb`).set("Cookie", admin.cookie)).status).toBe(200);
  });

  it("validates the text and the photo and stores nothing on failure", async () => {
    const { app, admin } = await setup();
    const p = await createPothole();
    const blank = await addNote(app, p.id, admin.cookie, "   ");
    expect(blank.status).toBe(400);
    expect(blank.body.error.fields).toHaveProperty("text");
    expect((await addNote(app, p.id, admin.cookie)).status).toBe(400);
    const bad = await addNote(app, p.id, admin.cookie, "x", Buffer.from("not an image"));
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields).toHaveProperty("photo");
    expect(await prisma.note.count()).toBe(0);
  });

  it("answers 413 for photos over 2 MB", async () => {
    const { app, admin } = await setup();
    const p = await createPothole();
    const res = await addNote(app, p.id, admin.cookie, "big", Buffer.alloc(2 * 1024 * 1024 + 1));
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("lets crew note only their own jobs, and a photo note unlocks Mark Fixed", async () => {
    const { app, crew, zoneId } = await setup();
    const other = await createUser({ role: "CREW", zoneId });
    const theirs = await createPothole({ status: "ASSIGNED", zoneId, assignedToId: other.id });
    expect((await addNote(app, theirs.id, crew.cookie, "hi")).status).toBe(404);

    const mine = await createPothole({ status: "ASSIGNED", zoneId, assignedToId: crew.user.id });
    const transition = (body: object) =>
      request(app).post(`/api/v1/potholes/${mine.id}/transition`).set("Cookie", crew.cookie).send(body);
    expect((await transition({ to: "IN_REPAIR" })).status).toBe(200);
    expect((await transition({ to: "FIXED" })).body.error.code).toBe("PROOF_PHOTO_REQUIRED");
    expect((await addNote(app, mine.id, crew.cookie, "Patched", await testJpeg())).status).toBe(201);
    expect((await transition({ to: "FIXED" })).body.status).toBe("FIXED");
  });
});

describe("GET /api/v1/photos/:id and /thumb", () => {
  it("requires sign-in", async () => {
    const { app, photoDir, device } = await setup();
    const p = await createPothole();
    const r = await createReportFor(p.id, device.id, photoDir);
    expect((await request(app).get(`/api/v1/photos/${r.id}`)).status).toBe(401);
  });

  it("streams report photos and thumbnails with private caching", async () => {
    const { app, photoDir, device, admin } = await setup();
    const p = await createPothole();
    const r = await createReportFor(p.id, device.id, photoDir);
    const full = await request(app).get(`/api/v1/photos/${r.id}`).set("Cookie", admin.cookie);
    expect(full.status).toBe(200);
    expect(full.headers["content-type"]).toBe("image/jpeg");
    expect(full.headers["cache-control"]).toBe("private, max-age=86400");
    expect(Buffer.compare(full.body as Buffer, await readFile(join(photoDir, r.photoPath)))).toBe(0);
    const thumb = await request(app).get(`/api/v1/photos/${r.id}/thumb`).set("Cookie", admin.cookie);
    expect(thumb.status).toBe(200);
    expect(Buffer.compare(thumb.body as Buffer, await readFile(join(photoDir, r.thumbPath)))).toBe(0);
  });

  it("lets crew see photos of their own jobs only", async () => {
    const { app, photoDir, device, admin, crew, zoneId } = await setup();
    const other = await createUser({ role: "CREW", zoneId });
    const mine = await createReportFor((await createPothole({ status: "ASSIGNED", zoneId, assignedToId: crew.user.id })).id, device.id, photoDir);
    const theirs = await createReportFor((await createPothole({ status: "ASSIGNED", zoneId, assignedToId: other.id })).id, device.id, photoDir);
    const suppressed = await createReportFor(null, device.id, photoDir, { suppressed: true });
    const get = (id: string, cookie: string) => request(app).get(`/api/v1/photos/${id}`).set("Cookie", cookie);
    expect((await get(mine.id, crew.cookie)).status).toBe(200);
    expect((await get(theirs.id, crew.cookie)).status).toBe(404);
    expect((await get(suppressed.id, crew.cookie)).status).toBe(404);
    expect((await get(suppressed.id, admin.cookie)).status).toBe(200);
  });

  it("answers 404 for unknown or malformed ids, photo-less notes and missing files", async () => {
    const { app, photoDir, device, admin } = await setup();
    const p = await createPothole();
    const textNote = await createNote(p.id, admin.user.id);
    const r = await createReportFor(p.id, device.id, photoDir);
    await rm(join(photoDir, r.photoPath));
    for (const id of [randomUUID(), "abc", textNote.id, r.id]) {
      const res = await request(app).get(`/api/v1/photos/${id}`).set("Cookie", admin.cookie);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("NOT_FOUND");
    }
  });
});
