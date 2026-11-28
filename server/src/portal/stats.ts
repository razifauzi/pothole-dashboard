import type { Prisma, PrismaClient } from "@prisma/client";
import { PotholeStatus, type DashboardStats } from "@pothole/shared";
import { dashboard } from "../config/scoring";
import { summaryInclude, toPotholeSummary } from "./serializers";

const OPEN: Prisma.PotholeWhereInput = { status: { notIn: ["FIXED", "REJECTED"] } };
const DAY_MS = 86_400_000;

export async function dashboardStats(prisma: PrismaClient, timezone: string, now = new Date()): Promise<DashboardStats> {
  const [{ startOfToday }] = await prisma.$queryRaw<{ startOfToday: Date }[]>`
    SELECT (date_trunc('day', ${now}::timestamptz AT TIME ZONE ${timezone}::text) AT TIME ZONE ${timezone}::text) AS "startOfToday"`;
  const offlineBefore = new Date(now.getTime() - dashboard.deviceOfflineAfterMin * 60_000);
  const overdueBefore = new Date(now.getTime() - dashboard.slaDays * DAY_MS);
  const topOpen = (where: Prisma.PotholeWhereInput) =>
    prisma.pothole.findMany({
      where: { AND: [OPEN, where] },
      include: summaryInclude,
      orderBy: [{ priorityScore: "desc" }, { id: "asc" }],
      take: 10,
    });

  const [open, newToday, criticalOpen, overdue, devicesOffline, avgRows, perDay, byZone, byStatus, topPriority, needsReview, recurring] =
    await Promise.all([
      prisma.pothole.count({ where: OPEN }),
      prisma.pothole.count({ where: { firstReportedAt: { gte: startOfToday } } }),
      prisma.pothole.count({ where: { AND: [OPEN, { severityLevel: "CRITICAL" }] } }),
      prisma.pothole.count({ where: { AND: [OPEN, { firstReportedAt: { lt: overdueBefore } }] } }),
      prisma.device.count({ where: { active: true, OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: offlineBefore } }] } }),
      prisma.$queryRaw<{ avg: number | null }[]>`
        SELECT avg(EXTRACT(EPOCH FROM ("fixedAt" - "firstReportedAt")) / 86400)::float8 AS avg
        FROM "Pothole" WHERE status = 'FIXED' AND "fixedAt" IS NOT NULL`,
      prisma.$queryRaw<{ date: string; count: number }[]>`
        SELECT to_char(d.day, 'YYYY-MM-DD') AS date, count(r.id)::int AS count
        FROM generate_series(
          ((${now}::timestamptz AT TIME ZONE ${timezone}::text)::date - 29)::timestamp,
          ((${now}::timestamptz AT TIME ZONE ${timezone}::text)::date)::timestamp,
          interval '1 day') AS d(day)
        LEFT JOIN "Report" r
          ON r.suppressed = false
         AND r."receivedAt" >= ${new Date(now.getTime() - 31 * DAY_MS)}::timestamptz
         AND ((r."receivedAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone}::text)::date = d.day::date
        GROUP BY d.day
        ORDER BY d.day`,
      prisma.pothole.groupBy({ by: ["zoneId"], where: OPEN, _count: { _all: true } }),
      prisma.pothole.groupBy({ by: ["status"], _count: { _all: true } }),
      topOpen({}),
      topOpen({ aiVerdict: "NEEDS_REVIEW" }),
      topOpen({ isRecurring: true }),
    ]);

  const zoneIds = byZone.flatMap((z) => (z.zoneId ? [z.zoneId] : []));
  const zones = await prisma.zone.findMany({ where: { id: { in: zoneIds } }, select: { id: true, name: true } });
  const zoneName = new Map(zones.map((z) => [z.id, z.name]));
  const avg = avgRows[0]?.avg ?? null;

  return {
    kpis: {
      open,
      newToday,
      criticalOpen,
      avgDaysToFix: avg === null ? null : Math.max(0, Math.round(avg * 10) / 10),
      overdue,
      devicesOffline,
    },
    slaDays: dashboard.slaDays,
    reportsPerDay: perDay.map((d) => ({ date: d.date, count: d.count })),
    openByZone: byZone
      .map((z) => ({ zoneId: z.zoneId, zoneName: (z.zoneId && zoneName.get(z.zoneId)) || "Unzoned", count: z._count._all }))
      .sort((a, b) => b.count - a.count || a.zoneName.localeCompare(b.zoneName)),
    statusBreakdown: PotholeStatus.options.map((status) => ({
      status,
      count: byStatus.find((s) => s.status === status)?._count._all ?? 0,
    })),
    topPriority: topPriority.map(toPotholeSummary),
    needsReview: needsReview.map(toPotholeSummary),
    recurring: recurring.map(toPotholeSummary),
  };
}
