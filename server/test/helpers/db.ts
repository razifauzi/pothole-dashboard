import { PrismaClient } from "@prisma/client";
import { TEST_DATABASE_URL } from "../test-env";

export const prisma = new PrismaClient({ datasourceUrl: TEST_DATABASE_URL });

export async function resetDb() {
  await prisma.$executeRawUnsafe(
    `TRUNCATE "AiAnalysis", "AuditEvent", "Report", "Pothole", "Device", "IgnoreZone", "Zone", "User" CASCADE`,
  );
}
