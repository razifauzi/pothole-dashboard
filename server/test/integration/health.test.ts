import request from "supertest";
import { describe, expect, it } from "vitest";
import { makeApp } from "../helpers/app";

describe("GET /api/health", () => {
  it("reports ok when the database is reachable", async () => {
    const { app } = await makeApp();
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", db: "ok" });
  });

  it("returns JSON 404 for unknown API routes", async () => {
    const { app } = await makeApp();
    const res = await request(app).get("/api/nope");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });
});
