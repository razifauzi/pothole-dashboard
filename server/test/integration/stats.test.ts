import { DashboardStats } from "@pothole/shared";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createTestDevice, makeApp } from "../helpers/app";
import { signedIn } from "../helpers/auth";
import { prisma } from "../helpers/db";
import { createPothole, createReportFor, createZone, daysAgo } from "../helpers/portal";

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date());

describe("GET /api/v1/stats/dashboard", () => {
  it("computes KPIs, charts and attention lists from the database", async () => {
    const { app, photoDir } = await makeApp();
    const { cookie } = await signedIn(app);
    const central = await createZone("Central");
    const { device: online } = await createTestDevice({ name: "Online" });
    await prisma.device.update({ where: { id: online.id }, data: { lastSeenAt: new Date() } });
    const { device: stale } = await createTestDevice({ name: "Stale" });
    await prisma.device.update({ where: { id: stale.id }, data: { lastSeenAt: new Date(Date.now() - 2 * 3_600_000) } });
    await createTestDevice({ name: "Never seen" });
    await createTestDevice({ name: "Retired", active: false }); // inactive devices are not "offline"

    const critical = await createPothole({ severityLevel: "CRITICAL", priorityScore: 90, zoneId: central, aiVerdict: "NEEDS_REVIEW" });
    const overdue = await createPothole({
      status: "VERIFIED", firstReportedAt: daysAgo(20), lastReportedAt: daysAgo(20), priorityScore: 50, isRecurring: true,
    });
    await createPothole({ status: "FIXED", firstReportedAt: daysAgo(4), lastReportedAt: daysAgo(4), fixedAt: daysAgo(1) });
    await createPothole({ status: "REJECTED", firstReportedAt: daysAgo(30), lastReportedAt: daysAgo(30) });
    await createReportFor(critical.id, online.id, photoDir);
    await createReportFor(critical.id, online.id, photoDir);
    await createReportFor(null, online.id, photoDir, { suppressed: true });

    const res = await request(app).get("/api/v1/stats/dashboard").set("Cookie", cookie);
    expect(res.status).toBe(200);
    const stats = DashboardStats.parse(res.body);
    expect(stats.kpis).toEqual({ open: 2, newToday: 1, criticalOpen: 1, avgDaysToFix: 3, overdue: 1, devicesOffline: 2 });
    expect(stats.slaDays).toBe(14);
    expect(stats.reportsPerDay).toHaveLength(30);
    expect(stats.reportsPerDay.at(-1)).toEqual({ date: today, count: 2 });
    expect(stats.reportsPerDay.reduce((sum, d) => sum + d.count, 0)).toBe(2);
    expect(stats.openByZone).toEqual([
      { zoneId: central, zoneName: "Central", count: 1 },
      { zoneId: null, zoneName: "Unzoned", count: 1 },
    ]);
    expect(stats.statusBreakdown).toEqual([
      { status: "NEW", count: 1 },
      { status: "VERIFIED", count: 1 },
      { status: "ASSIGNED", count: 0 },
      { status: "IN_REPAIR", count: 0 },
      { status: "FIXED", count: 1 },
      { status: "REJECTED", count: 1 },
    ]);
    expect(stats.topPriority.map((p) => p.id)).toEqual([critical.id, overdue.id]);
    expect(stats.needsReview.map((p) => p.id)).toEqual([critical.id]);
    expect(stats.recurring.map((p) => p.id)).toEqual([overdue.id]);
  });

  it("works on an empty database", async () => {
    const { app } = await makeApp();
    const { cookie } = await signedIn(app);
    const stats = DashboardStats.parse((await request(app).get("/api/v1/stats/dashboard").set("Cookie", cookie)).body);
    expect(stats.kpis).toEqual({ open: 0, newToday: 0, criticalOpen: 0, avgDaysToFix: null, overdue: 0, devicesOffline: 0 });
    expect(stats.reportsPerDay.every((d) => d.count === 0)).toBe(true);
  });

  it("is ADMIN-only", async () => {
    const { app } = await makeApp();
    const zoneId = await createZone();
    const crew = await signedIn(app, { role: "CREW", zoneId });
    const res = await request(app).get("/api/v1/stats/dashboard").set("Cookie", crew.cookie);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
  });
});
