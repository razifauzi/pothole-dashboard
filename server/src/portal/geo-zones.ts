import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import type {
  CreateIgnoreZoneRequest, CreateZoneRequest, GeoPolygon, IgnoreZone, UpdateIgnoreZoneRequest, UpdateZoneRequest, Zone,
} from "@pothole/shared";
import { AppError, notFound, validationError } from "../lib/errors";
import { iso } from "./serializers";

const toJson = (g: GeoPolygon | undefined): string | null => (g ? JSON.stringify(g) : null);

/** Zod checks closure; PostGIS catches self-intersections. */
async function assertValidPolygon(prisma: PrismaClient, geometry: GeoPolygon | undefined, field: string): Promise<void> {
  if (!geometry) return;
  const [row] = await prisma.$queryRaw<{ valid: boolean }[]>`
    SELECT ST_IsValid(ST_GeomFromGeoJSON(${JSON.stringify(geometry)}::text)) AS valid`;
  if (!row?.valid) throw validationError({ [field]: "Polygon edges must not cross" }, "Invalid polygon");
}

// ---------- Zones ----------
// ST_AsGeoJSON defaults to 9 decimals; 17 returns the stored doubles exactly (GeoJSON round-trips unchanged).
interface ZoneRow {
  id: string;
  name: string;
  boundary: GeoPolygon;
  createdAt: Date;
}
const toZone = (r: ZoneRow): Zone => ({ id: r.id, name: r.name, boundary: r.boundary, createdAt: iso(r.createdAt) });

export async function listZones(prisma: PrismaClient): Promise<Zone[]> {
  const rows = await prisma.$queryRaw<ZoneRow[]>`
    SELECT id, name, ST_AsGeoJSON(boundary, 17)::json AS boundary, "createdAt" FROM "Zone" ORDER BY name, id`;
  return rows.map(toZone);
}

async function getZone(prisma: PrismaClient, id: string): Promise<Zone> {
  const [row] = await prisma.$queryRaw<ZoneRow[]>`
    SELECT id, name, ST_AsGeoJSON(boundary, 17)::json AS boundary, "createdAt" FROM "Zone" WHERE id = ${id}`;
  if (!row) throw notFound("Zone");
  return toZone(row);
}

export async function createZone(prisma: PrismaClient, input: CreateZoneRequest): Promise<Zone> {
  await assertValidPolygon(prisma, input.boundary, "boundary");
  const id = randomUUID();
  await prisma.$executeRaw`
    INSERT INTO "Zone" (id, name, boundary, "createdAt", "updatedAt")
    VALUES (${id}, ${input.name}, ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(input.boundary)}::text), 4326), now(), now())`;
  return getZone(prisma, id);
}

export async function updateZone(prisma: PrismaClient, id: string, input: UpdateZoneRequest): Promise<Zone> {
  await assertValidPolygon(prisma, input.boundary, "boundary");
  const updated = await prisma.$executeRaw`
    UPDATE "Zone" SET
      name = COALESCE(${input.name ?? null}::text, name),
      boundary = COALESCE(ST_SetSRID(ST_GeomFromGeoJSON(${toJson(input.boundary)}::text), 4326), boundary),
      "updatedAt" = now()
    WHERE id = ${id}`;
  if (updated === 0) throw notFound("Zone");
  return getZone(prisma, id);
}

/** Potholes in the zone become unzoned (FK ON DELETE SET NULL); crew must be moved first. */
export async function deleteZone(prisma: PrismaClient, id: string): Promise<void> {
  if ((await prisma.zone.count({ where: { id } })) === 0) throw notFound("Zone");
  if ((await prisma.user.count({ where: { zoneId: id } })) > 0) {
    throw new AppError(409, "CONFLICT", "Move the crew members in this zone to another zone first");
  }
  await prisma.$executeRaw`DELETE FROM "Zone" WHERE id = ${id}`;
}

// ---------- Ignore zones ----------
interface IgnoreZoneRow {
  id: string;
  label: string;
  area: GeoPolygon;
  createdById: string;
  createdAt: Date;
}
const toIgnoreZone = (r: IgnoreZoneRow): IgnoreZone => ({
  id: r.id, label: r.label, area: r.area, createdById: r.createdById, createdAt: iso(r.createdAt),
});

export async function listIgnoreZones(prisma: PrismaClient): Promise<IgnoreZone[]> {
  const rows = await prisma.$queryRaw<IgnoreZoneRow[]>`
    SELECT id, label, ST_AsGeoJSON(area, 17)::json AS area, "createdById", "createdAt" FROM "IgnoreZone" ORDER BY label, id`;
  return rows.map(toIgnoreZone);
}

async function getIgnoreZone(prisma: PrismaClient, id: string): Promise<IgnoreZone> {
  const [row] = await prisma.$queryRaw<IgnoreZoneRow[]>`
    SELECT id, label, ST_AsGeoJSON(area, 17)::json AS area, "createdById", "createdAt" FROM "IgnoreZone" WHERE id = ${id}`;
  if (!row) throw notFound("Ignore zone");
  return toIgnoreZone(row);
}

export async function createIgnoreZone(prisma: PrismaClient, createdById: string, input: CreateIgnoreZoneRequest): Promise<IgnoreZone> {
  await assertValidPolygon(prisma, input.area, "area");
  const id = randomUUID();
  await prisma.$executeRaw`
    INSERT INTO "IgnoreZone" (id, label, area, "createdById", "createdAt", "updatedAt")
    VALUES (${id}, ${input.label}, ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(input.area)}::text), 4326), ${createdById}, now(), now())`;
  return getIgnoreZone(prisma, id);
}

export async function updateIgnoreZone(prisma: PrismaClient, id: string, input: UpdateIgnoreZoneRequest): Promise<IgnoreZone> {
  await assertValidPolygon(prisma, input.area, "area");
  const updated = await prisma.$executeRaw`
    UPDATE "IgnoreZone" SET
      label = COALESCE(${input.label ?? null}::text, label),
      area = COALESCE(ST_SetSRID(ST_GeomFromGeoJSON(${toJson(input.area)}::text), 4326), area),
      "updatedAt" = now()
    WHERE id = ${id}`;
  if (updated === 0) throw notFound("Ignore zone");
  return getIgnoreZone(prisma, id);
}

export async function deleteIgnoreZone(prisma: PrismaClient, id: string): Promise<void> {
  const deleted = await prisma.$executeRaw`DELETE FROM "IgnoreZone" WHERE id = ${id}`;
  if (deleted === 0) throw notFound("Ignore zone");
}
