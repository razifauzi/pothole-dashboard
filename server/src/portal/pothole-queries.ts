import type { Prisma, PrismaClient } from "@prisma/client";
import type { PotholeListQuery, PotholeListResponse } from "@pothole/shared";
import { notFound } from "../lib/errors";
import type { Actor } from "./actor";
import { summaryInclude, toPotholeSummary } from "./serializers";

const DAY_MS = 86_400_000;

/** Spec §10: crew only ever reach potholes assigned to them — enforced in every query's WHERE. */
export function visibleTo(actor: Actor): Prisma.PotholeWhereInput {
  return actor.role === "ADMIN" ? {} : { assignedToId: actor.id };
}

/** 404 when missing or not visible to the actor (contract: crew get NOT_FOUND, not FORBIDDEN). */
export async function findVisiblePothole(db: Pick<PrismaClient, "pothole">, actor: Actor, id: string) {
  const pothole = await db.pothole.findFirst({ where: { id, ...visibleTo(actor) } });
  if (!pothole) throw notFound("Pothole");
  return pothole;
}

const ORDER = {
  priority: [{ priorityScore: "desc" }, { id: "asc" }],
  newest: [{ lastReportedAt: "desc" }, { id: "asc" }],
  oldest: [{ firstReportedAt: "asc" }, { id: "asc" }],
} satisfies Record<PotholeListQuery["sort"], Prisma.PotholeOrderByWithRelationInput[]>;

function filters(q: PotholeListQuery): Prisma.PotholeWhereInput[] {
  const and: Prisma.PotholeWhereInput[] = [];
  if (q.status) and.push({ status: q.status });
  if (q.severity) and.push({ severityLevel: q.severity });
  if (q.zoneId) and.push({ zoneId: q.zoneId });
  if (q.aiVerdict) and.push({ aiVerdict: q.aiVerdict });
  if (q.recurring !== undefined) and.push({ isRecurring: q.recurring });
  // Inclusive UTC day range on firstReportedAt (same rule as the Plan 5a mock).
  if (q.from) and.push({ firstReportedAt: { gte: new Date(`${q.from}T00:00:00.000Z`) } });
  if (q.to) and.push({ firstReportedAt: { lt: new Date(Date.parse(`${q.to}T00:00:00.000Z`) + DAY_MS) } });
  if (q.q) {
    and.push({
      OR: [
        { id: { startsWith: q.q.toLowerCase() } },
        { address: { contains: q.q, mode: "insensitive" } },
        { zone: { name: { contains: q.q, mode: "insensitive" } } },
      ],
    });
  }
  if (q.bbox) {
    const [minLng, minLat, maxLng, maxLat] = q.bbox.split(",").map(Number) as [number, number, number, number];
    and.push({ lng: { gte: minLng, lte: maxLng }, lat: { gte: minLat, lte: maxLat } });
  }
  return and;
}

export async function listPotholes(prisma: PrismaClient, actor: Actor, q: PotholeListQuery): Promise<PotholeListResponse> {
  const where: Prisma.PotholeWhereInput = { AND: [visibleTo(actor), ...filters(q)] };
  const [total, rows] = await Promise.all([
    prisma.pothole.count({ where }),
    prisma.pothole.findMany({
      where,
      include: summaryInclude,
      orderBy: ORDER[q.sort],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  return { items: rows.map(toPotholeSummary), total, page: q.page, pageSize: q.pageSize };
}
