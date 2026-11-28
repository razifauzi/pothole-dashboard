import request from "supertest";
import { describe, expect, it } from "vitest";
import { makeApp } from "../helpers/app";

describe("security headers", () => {
  it("sends the origin as referrer so OpenStreetMap tiles are not blocked", async () => {
    const { app } = await makeApp();
    const res = await request(app).get("/api/health");
    expect(res.headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  });
});
