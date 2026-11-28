import { DashboardStats, LiveEvent, PotholeDetail, type PotholeStatus } from "@pothole/shared";
import { beforeEach, describe, expect, it } from "vitest";
import {
  addNote, bulkTransition, dashboardStats, listPotholes, simulateReport, toDetail, transitionPothole, type Actor,
} from "./db";
import { createRand } from "./random";
import { createSeedDb, type MockDb, type PotholeRecord } from "./seed";

const NOW = Date.parse("2026-11-28T08:00:00Z");
const PHOTO = "data:image/svg+xml,proof";
let db: MockDb;
beforeEach(() => {
  db = createSeedDb(NOW);
});

const admin = (): Actor => db.users.find((u) => u.role === "ADMIN")!;
const zoned = (status: PotholeStatus): PotholeRecord => db.potholes.find((p) => p.status === status && p.zoneId !== null)!;
const crewOf = (zoneId: string | null): Actor => db.users.find((u) => u.role === "CREW" && u.zoneId === zoneId)!;
const otherCrew = (zoneId: string | null): Actor => db.users.find((u) => u.role === "CREW" && u.zoneId !== zoneId)!;
const query = { sort: "priority" as const, page: 1, pageSize: 500 };

describe("contract shape", () => {
  it("serves details and dashboard stats that satisfy the shared schemas", () => {
    for (const p of db.potholes) expect(() => PotholeDetail.parse(toDetail(db, p))).not.toThrow();
    expect(() => DashboardStats.parse(dashboardStats(db, NOW))).not.toThrow();
  });
});

describe("transitionPothole", () => {
  it("lets ADMIN verify a NEW pothole and records it", () => {
    const p = zoned("NEW");
    const r = transitionPothole(db, admin(), p.id, { to: "VERIFIED" }, NOW);
    expect(r.ok && r.value.status).toBe("VERIFIED");
    expect(p.verifiedAt).toBe(new Date(NOW).toISOString());
    expect(db.audit.at(-1)).toMatchObject({ potholeId: p.id, action: "STATUS_CHANGED", newValue: { status: "VERIFIED" } });
  });

  it("forbids CREW from verifying", () => {
    const p = zoned("ASSIGNED");
    const assignee = db.users.find((u) => u.id === p.assignedToId)!;
    const r = transitionPothole(db, assignee, p.id, { to: "VERIFIED" }, NOW);
    expect(r).toMatchObject({ ok: false, status: 403, code: "FORBIDDEN" });
  });

  it("refuses transitions outside the table with 409", () => {
    const r = transitionPothole(db, admin(), zoned("NEW").id, { to: "FIXED" }, NOW);
    expect(r).toMatchObject({ ok: false, status: 409, code: "INVALID_TRANSITION" });
  });

  it("only assigns crew that covers the pothole's zone", () => {
    const p = zoned("VERIFIED");
    const wrong = transitionPothole(db, admin(), p.id, { to: "ASSIGNED", assignedToId: otherCrew(p.zoneId).id }, NOW);
    expect(wrong).toMatchObject({ ok: false, status: 409, code: "CREW_NOT_IN_ZONE" });
    const right = transitionPothole(db, admin(), p.id, { to: "ASSIGNED", assignedToId: crewOf(p.zoneId).id }, NOW);
    expect(right.ok && right.value.assignedToName).toBe(crewOf(p.zoneId).name);
  });

  it("requires a proof photo note before the crew marks the repair fixed", () => {
    const p = zoned("ASSIGNED");
    const crew = db.users.find((u) => u.id === p.assignedToId)!;
    expect(transitionPothole(db, crew, p.id, { to: "IN_REPAIR" }, NOW).ok).toBe(true);
    expect(transitionPothole(db, crew, p.id, { to: "FIXED" }, NOW + 1000)).toMatchObject({ code: "PROOF_PHOTO_REQUIRED" });
    expect(addNote(db, crew, p.id, "Patched", PHOTO, NOW + 2000).ok).toBe(true);
    const fixed = transitionPothole(db, crew, p.id, { to: "FIXED" }, NOW + 3000);
    expect(fixed.ok && fixed.value.status).toBe("FIXED");
  });
});

describe("crew visibility", () => {
  it("lists only the crew member's own assignments and hides the rest", () => {
    const p = zoned("ASSIGNED");
    const crew = db.users.find((u) => u.id === p.assignedToId)!;
    const mine = listPotholes(db, crew, query).items;
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((x) => x.assignedToId === crew.id)).toBe(true);
    const foreign = db.potholes.find((x) => x.assignedToId !== crew.id)!;
    expect(transitionPothole(db, crew, foreign.id, { to: "IN_REPAIR" }, NOW)).toMatchObject({ status: 404 });
  });
});

describe("bulkTransition", () => {
  it("applies each id independently", () => {
    const fresh = zoned("NEW");
    const done = zoned("FIXED");
    const r = bulkTransition(db, admin(), { ids: [fresh.id, done.id], to: "VERIFIED" }, NOW);
    expect(r.updated).toEqual([fresh.id]);
    expect(r.failed).toEqual([{ id: done.id, code: "INVALID_TRANSITION", message: expect.any(String) }]);
  });
});

describe("simulateReport", () => {
  it("adds a report and returns a report.created event", () => {
    const before = db.reports.length;
    const event = simulateReport(db, createRand(1), NOW);
    expect(db.reports.length).toBe(before + 1);
    expect(LiveEvent.parse(event).type).toBe("report.created");
  });
});
