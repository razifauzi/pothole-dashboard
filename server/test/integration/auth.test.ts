import { AuthResponse } from "@pothole/shared";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { makeApp } from "../helpers/app";
import { createUser, signedIn, TEST_PASSWORD } from "../helpers/auth";
import { prisma } from "../helpers/db";

const setCookies = (res: request.Response) => (res.headers["set-cookie"] as unknown as string[] | undefined) ?? [];

describe("POST /api/v1/auth/login", () => {
  it("signs in case-insensitively and sets an httpOnly SameSite=Lax 8 h cookie", async () => {
    const { app } = await makeApp();
    const user = await createUser({ email: "aisyah@test.my", name: "Aisyah" });
    const res = await request(app).post("/api/v1/auth/login").send({ email: "AISYAH@test.my", password: TEST_PASSWORD });
    expect(res.status).toBe(200);
    expect(AuthResponse.parse(res.body).user).toMatchObject({ id: user.id, name: "Aisyah", role: "ADMIN" });
    expect(res.body.user.passwordHash).toBeUndefined();
    const cookie = setCookies(res)[0]!;
    expect(cookie).toMatch(/^pothole_session=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Max-Age=28800/);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).not.toMatch(/Secure/);
  });

  it("marks the cookie Secure when configured", async () => {
    const { app } = await makeApp({ cookieSecure: true });
    const user = await createUser();
    const res = await request(app).post("/api/v1/auth/login").send({ email: user.email, password: TEST_PASSWORD });
    expect(setCookies(res)[0]).toMatch(/Secure/);
  });

  it("answers 401 for a wrong password, an unknown email or a deactivated user", async () => {
    const { app } = await makeApp();
    const user = await createUser();
    const inactive = await createUser({ active: false });
    for (const body of [
      { email: user.email, password: "wrong-password" },
      { email: "nobody@test.my", password: TEST_PASSWORD },
      { email: inactive.email, password: TEST_PASSWORD },
    ]) {
      const res = await request(app).post("/api/v1/auth/login").send(body);
      expect(res.status).toBe(401);
      expect(res.body.error).toMatchObject({ code: "UNAUTHENTICATED", message: "Wrong email or password" });
      expect(setCookies(res)).toEqual([]);
    }
  });

  it("validates the body", async () => {
    const { app } = await makeApp();
    const res = await request(app).post("/api/v1/auth/login").send({ email: "nope" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(Object.keys(res.body.error.fields)).toEqual(expect.arrayContaining(["email", "password"]));
  });

  it("allows 5 attempts per minute per IP, then answers 429", async () => {
    const { app } = await makeApp({ loginRateLimitPerMin: 5 });
    const attempt = () => request(app).post("/api/v1/auth/login").send({ email: "x@test.my", password: "bad-password" });
    for (let i = 0; i < 5; i++) expect((await attempt()).status).toBe(401);
    const res = await attempt();
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe("RATE_LIMITED");
  });
});

describe("GET /api/v1/auth/me", () => {
  it("returns the signed-in user", async () => {
    const { app } = await makeApp();
    const { user, cookie } = await signedIn(app, { role: "CREW" });
    const res = await request(app).get("/api/v1/auth/me").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(AuthResponse.parse(res.body).user).toMatchObject({ id: user.id, role: "CREW" });
  });

  it("answers 401 without a cookie or with a tampered one", async () => {
    const { app } = await makeApp();
    const { cookie } = await signedIn(app);
    expect((await request(app).get("/api/v1/auth/me")).status).toBe(401);
    const res = await request(app).get("/api/v1/auth/me").set("Cookie", `${cookie}x`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("answers 401 as soon as the user is deactivated", async () => {
    const { app } = await makeApp();
    const { user, cookie } = await signedIn(app);
    await prisma.user.update({ where: { id: user.id }, data: { active: false } });
    expect((await request(app).get("/api/v1/auth/me").set("Cookie", cookie)).status).toBe(401);
  });
});

describe("POST /api/v1/auth/logout", () => {
  it("clears the session cookie with 204", async () => {
    const { app } = await makeApp();
    const { cookie } = await signedIn(app);
    const res = await request(app).post("/api/v1/auth/logout").set("Cookie", cookie);
    expect(res.status).toBe(204);
    expect(setCookies(res)[0]).toMatch(/^pothole_session=;.*Expires=Thu, 01 Jan 1970/);
  });
});
