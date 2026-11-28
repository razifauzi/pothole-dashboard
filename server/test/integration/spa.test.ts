import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { makeApp } from "../helpers/app";

async function webDist(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "pothole-web-"));
  await writeFile(join(dir, "index.html"), "<!doctype html><title>Pothole Portal</title>");
  await mkdir(join(dir, "assets"));
  await writeFile(join(dir, "assets", "app.js"), "console.log('app');");
  return dir;
}

describe("SPA serving", () => {
  it("serves index.html for / and for client-side routes", async () => {
    const { app } = await makeApp({ webDistDir: await webDist() });
    for (const path of ["/", "/potholes/6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b", "/jobs"]) {
      const res = await request(app).get(path);
      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toMatch(/text\/html/);
      expect(res.headers["cache-control"]).toBe("no-cache");
      expect(res.text).toContain("Pothole Portal");
    }
  });

  it("serves static assets", async () => {
    const { app } = await makeApp({ webDistDir: await webDist() });
    const res = await request(app).get("/assets/app.js");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/javascript/);
  });

  it("keeps JSON 404s for /api and does not answer non-GET requests", async () => {
    const { app } = await makeApp({ webDistDir: await webDist() });
    const api = await request(app).get("/api/v1/nope");
    expect(api.status).toBe(404);
    expect(api.body.error.code).toBe("NOT_FOUND");
    expect((await request(app).post("/potholes")).status).toBe(404);
  });

  it("allows CARTO map tiles and blob previews in the content security policy", async () => {
    const { app } = await makeApp({ webDistDir: await webDist() });
    const res = await request(app).get("/");
    expect(res.headers["content-security-policy"]).toContain("img-src 'self' data: blob: https://*.basemaps.cartocdn.com");
  });

  it("serves no SPA when WEB_DIST_DIR is unset", async () => {
    const { app } = await makeApp();
    expect((await request(app).get("/")).status).toBe(404);
  });

  it("serves no SPA when WEB_DIST_DIR has no index.html (web not built yet)", async () => {
    const { app } = await makeApp({ webDistDir: await mkdtemp(join(tmpdir(), "pothole-web-empty-")) });
    expect((await request(app).get("/jobs")).status).toBe(404);
  });
});
