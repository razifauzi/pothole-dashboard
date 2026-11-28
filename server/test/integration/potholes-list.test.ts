import { PotholeListResponse } from "@pothole/shared";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createTestDevice, makeApp } from "../helpers/app";
import { createUser, signedIn } from "../helpers/auth";
import { createPothole, createReportFor, createZone, daysAgo } from "../helpers/portal";
import { BASE } from "../helpers/reports";

async function setup() {
  const { app, photoDir } = await makeApp();
  const { cookie } = await signedIn(app);
  const list = (query: Record<string, string> = {}, c = cookie) =>
    request(app).get("/api/v1/potholes").query(query).set("Cookie", c);
  return { app, photoDir, list };
}

const ids = (res: request.Response) => PotholeListResponse.parse(res.body).items.map((p) => p.id);

describe("GET /api/v1/potholes", () => {
  it("requires sign-in", async () => {
    const { app } = await makeApp();
    const res = await request(app).get("/api/v1/potholes");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("lists by priority with contract-shaped summaries", async () => {
    const { photoDir, list } = await setup();
    const zoneId = await createZone("Central");
    const { device } = await createTestDevice();
    const low = await createPothole({ priorityScore: 20, zoneId, address: "Jalan Ampang" });
    const high = await createPothole({ priorityScore: 80 });
    await createReportFor(low.id, device.id, photoDir);

    const res = await list();
    expect(res.status).toBe(200);
    const body = PotholeListResponse.parse(res.body);
    expect(body.items.map((p) => p.id)).toEqual([high.id, low.id]);
    expect(body).toMatchObject({ total: 2, page: 1, pageSize: 25 });
    expect(body.items[1]).toMatchObject({
      zoneName: "Central",
      address: "Jalan Ampang",
      status: "NEW",
      thumbnailUrl: expect.stringMatching(/^\/api\/v1\/photos\/[0-9a-f-]{36}\/thumb$/),
    });
    expect(body.items[0]!.thumbnailUrl).toBeNull();
  });

  it("filters by status, severity, zone, recurring and AI verdict", async () => {
    const { list } = await setup();
    const zoneId = await createZone("Central");
    const a = await createPothole({ status: "VERIFIED", severityLevel: "CRITICAL", zoneId, isRecurring: true, aiVerdict: "NEEDS_REVIEW" });
    const b = await createPothole({ status: "NEW", severityLevel: "LOW" });
    expect(ids(await list({ status: "VERIFIED" }))).toEqual([a.id]);
    expect(ids(await list({ severity: "LOW" }))).toEqual([b.id]);
    expect(ids(await list({ zoneId }))).toEqual([a.id]);
    expect(ids(await list({ recurring: "true" }))).toEqual([a.id]);
    expect(ids(await list({ recurring: "false" }))).toEqual([b.id]);
    expect(ids(await list({ aiVerdict: "NEEDS_REVIEW" }))).toEqual([a.id]);
  });

  it("filters by day range, text search and bounding box", async () => {
    const { list } = await setup();
    const zoneId = await createZone("Bukit Bintang");
    const old = await createPothole({ firstReportedAt: new Date("2026-11-01T10:00:00Z"), address: "Jalan Tun Razak" });
    const mid = await createPothole({ firstReportedAt: new Date("2026-11-10T23:30:00Z"), zoneId });
    const far = await createPothole({ lat: 5.4, lng: 100.3 }); // Penang
    expect(ids(await list({ from: "2026-11-10", to: "2026-11-10" }))).toEqual([mid.id]);
    expect(ids(await list({ to: "2026-11-05" }))).toEqual([old.id]);
    expect(ids(await list({ q: "tun razak" }))).toEqual([old.id]);
    expect(ids(await list({ q: "bintang" }))).toEqual([mid.id]);
    expect(ids(await list({ q: far.id.slice(0, 8) }))).toEqual([far.id]);
    const bbox = `${BASE.lng - 0.01},${BASE.lat - 0.01},${BASE.lng + 0.01},${BASE.lat + 0.01}`;
    expect(new Set(ids(await list({ bbox })))).toEqual(new Set([old.id, mid.id]));
  });

  it("sorts newest/oldest and paginates", async () => {
    const { list } = await setup();
    const first = await createPothole({ firstReportedAt: daysAgo(3), lastReportedAt: daysAgo(2) });
    const second = await createPothole({ firstReportedAt: daysAgo(2), lastReportedAt: daysAgo(1) });
    const third = await createPothole({ firstReportedAt: daysAgo(1), lastReportedAt: daysAgo(0) });
    expect(ids(await list({ sort: "newest" }))).toEqual([third.id, second.id, first.id]);
    expect(ids(await list({ sort: "oldest" }))).toEqual([first.id, second.id, third.id]);
    const page2 = PotholeListResponse.parse((await list({ sort: "oldest", page: "2", pageSize: "2" })).body);
    expect(page2).toMatchObject({ total: 3, page: 2, pageSize: 2 });
    expect(page2.items.map((p) => p.id)).toEqual([third.id]);
  });

  it("rejects an invalid query with 400 and per-field messages", async () => {
    const { list } = await setup();
    const res = await list({ pageSize: "1000", status: "BOGUS" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(Object.keys(res.body.error.fields)).toEqual(expect.arrayContaining(["pageSize", "status"]));
  });

  it("shows a crew member only their own assignments, whatever the filters", async () => {
    const { app, list } = await setup();
    const zoneId = await createZone();
    const crewA = await signedIn(app, { role: "CREW", zoneId });
    const crewB = await createUser({ role: "CREW", zoneId });
    const mine = await createPothole({ status: "ASSIGNED", assignedToId: crewA.user.id });
    await createPothole({ status: "ASSIGNED", assignedToId: crewB.id });
    await createPothole({ status: "NEW" });
    const res = await list({}, crewA.cookie);
    expect(ids(res)).toEqual([mine.id]);
    expect(PotholeListResponse.parse(res.body).total).toBe(1);
    expect(ids(await list({ status: "ASSIGNED", pageSize: "500" }, crewA.cookie))).toEqual([mine.id]);
  });
});
