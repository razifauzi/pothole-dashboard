import { randomUUID } from "node:crypto";
import { User, UserListResponse } from "@pothole/shared";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { makeApp } from "../helpers/app";
import { createUser, loginCookie, signedIn, TEST_PASSWORD } from "../helpers/auth";
import { createZone, square } from "../helpers/portal";

async function setup() {
  const { app } = await makeApp();
  const admin = await signedIn(app, { name: "Aisyah" });
  const zoneId = await createZone();
  const as = (cookie: string) => ({
    get: (url: string) => request(app).get(url).set("Cookie", cookie),
    post: (url: string, body: object) => request(app).post(url).set("Cookie", cookie).send(body),
    patch: (url: string, body: object) => request(app).patch(url).set("Cookie", cookie).send(body),
  });
  return { app, admin, zoneId, api: as(admin.cookie), as };
}

describe("users admin", () => {
  it("creates users with lower-cased emails, never returns hashes, and lists them", async () => {
    const { app, api, zoneId } = await setup();
    const res = await api.post("/api/v1/users", { name: "Ahmad", email: "Ahmad@Test.my", password: "secret123", role: "CREW", zoneId });
    expect(res.status).toBe(201);
    const created = User.parse(res.body);
    expect(created).toMatchObject({ name: "Ahmad", email: "ahmad@test.my", role: "CREW", zoneId, active: true });
    expect(res.body.passwordHash).toBeUndefined();
    await expect(loginCookie(app, "ahmad@test.my", "secret123")).resolves.toMatch(/pothole_session=/);

    const list = await api.get("/api/v1/users");
    expect(UserListResponse.parse(list.body).items).toHaveLength(2);
    expect(JSON.stringify(list.body)).not.toContain("passwordHash");
  });

  it("rejects duplicate emails in any case, crew without a zone and unknown zones", async () => {
    const { admin, api } = await setup();
    const dup = await api.post("/api/v1/users", { name: "X", email: admin.user.email.toUpperCase(), password: "secret123", role: "ADMIN" });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toMatchObject({ code: "CONFLICT", fields: { email: "Email already in use" } });
    const noZone = await api.post("/api/v1/users", { name: "Y", email: "y@test.my", password: "secret123", role: "CREW" });
    expect(noZone.status).toBe(400);
    expect(noZone.body.error.fields).toHaveProperty("zoneId");
    const badZone = await api.post("/api/v1/users", { name: "Z", email: "z@test.my", password: "secret123", role: "CREW", zoneId: randomUUID() });
    expect(badZone.status).toBe(400);
    expect(badZone.body.error.fields).toEqual({ zoneId: "Unknown zone" });
  });

  it("changes zone, resets the password, deactivates and keeps crew zoned", async () => {
    const { app, api, zoneId } = await setup();
    const crew = await createUser({ role: "CREW", zoneId });
    const north = await createZone("North", square(4, 101, 0.01));

    const moved = await api.patch(`/api/v1/users/${crew.id}`, { zoneId: north, password: "new-secret-1" });
    expect(moved.status).toBe(200);
    expect(User.parse(moved.body).zoneId).toBe(north);
    await expect(loginCookie(app, crew.email, "new-secret-1")).resolves.toMatch(/pothole_session=/);
    await expect(loginCookie(app, crew.email, TEST_PASSWORD)).rejects.toThrow(/401/);

    const unzoned = await api.patch(`/api/v1/users/${crew.id}`, { zoneId: null });
    expect(unzoned.status).toBe(400);
    expect(unzoned.body.error.fields).toHaveProperty("zoneId");

    expect(User.parse((await api.patch(`/api/v1/users/${crew.id}`, { active: false })).body).active).toBe(false);
    await expect(loginCookie(app, crew.email, "new-secret-1")).rejects.toThrow(/401/);

    const promoted = await api.patch(`/api/v1/users/${crew.id}`, { role: "ADMIN", zoneId: null, active: true });
    expect(User.parse(promoted.body)).toMatchObject({ role: "ADMIN", zoneId: null, active: true });
  });

  it("stops admins from deactivating or demoting themselves", async () => {
    const { admin, api, zoneId } = await setup();
    for (const body of [{ active: false }, { role: "CREW", zoneId }]) {
      const res = await api.patch(`/api/v1/users/${admin.user.id}`, body);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe("CONFLICT");
    }
  });

  it("answers 404 for unknown users and is ADMIN-only", async () => {
    const { app, api, as, zoneId } = await setup();
    expect((await api.patch(`/api/v1/users/${randomUUID()}`, { name: "x" })).status).toBe(404);
    const crew = as((await signedIn(app, { role: "CREW", zoneId })).cookie);
    expect((await crew.get("/api/v1/users")).status).toBe(403);
    expect((await crew.post("/api/v1/users", { name: "x", email: "x@test.my", password: "secret123", role: "ADMIN" })).status).toBe(403);
  });
});
