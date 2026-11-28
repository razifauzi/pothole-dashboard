import { PrismaClient } from "@prisma/client";

export const prisma = new PrismaClient();

export async function resetDb() {
  await prisma.$executeRawUnsafe(
    `TRUNCATE "AuditEvent", "Report", "Pothole", "Device", "IgnoreZone", "Zone", "User" CASCADE`,
  );
}
