import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { GeoPolygon } from "@pothole/shared";
import { savePhoto } from "../../src/storage/photos";
import { prisma } from "./db";
import { BASE, testJpeg } from "./reports";

const DAY_MS = 86_400_000;
export const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);

/** Closed square ring around a point, GeoJSON [lng, lat] order. */
export function square(lat: number, lng: number, half: number): GeoPolygon {
  const [w, e, s, n] = [lng - half, lng + half, lat - half, lat + half];
  return { type: "Polygon", coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] };
}

export async function createZone(name = "Central", boundary: GeoPolygon = square(BASE.lat, BASE.lng, 0.01)): Promise<string> {
  const id = randomUUID();
  await prisma.$executeRaw`
    INSERT INTO "Zone" (id, name, boundary, "createdAt", "updatedAt")
    VALUES (${id}, ${name}, ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(boundary)}::text), 4326), now(), now())`;
  return id;
}

export async function createPothole(o: Partial<Prisma.PotholeUncheckedCreateInput> = {}) {
  const now = new Date();
  return prisma.pothole.create({
    data: { lat: BASE.lat, lng: BASE.lng, firstReportedAt: now, lastReportedAt: now, reportCount: 1, ...o },
  });
}

/** A report with a real stored photo + thumbnail in `photoDir`. */
export async function createReportFor(
  potholeId: string | null,
  deviceId: string,
  photoDir: string,
  o: Partial<Prisma.ReportUncheckedCreateInput> = {},
) {
  const stored = await savePhoto(photoDir, await testJpeg());
  return prisma.report.create({
    data: {
      clientReportId: randomUUID(),
      deviceId,
      potholeId,
      capturedAt: new Date(),
      lat: BASE.lat,
      lng: BASE.lng,
      trigger: "ACCEL_SPIKE",
      severityScore: 2,
      severityLevel: "MEDIUM",
      ...stored,
      ...o,
    },
  });
}

export async function createNote(potholeId: string, authorId: string, o: Partial<Prisma.NoteUncheckedCreateInput> = {}) {
  return prisma.note.create({ data: { potholeId, authorId, text: "Note", ...o } });
}
