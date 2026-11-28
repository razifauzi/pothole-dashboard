import { PrismaClient } from "@prisma/client";
import { loadEnv } from "./config/env";
import { createApp } from "./http/app";
import { logger } from "./lib/logger";

const env = loadEnv();
const prisma = new PrismaClient();
const app = createApp({
  prisma,
  photoDir: env.PHOTO_DIR,
  deviceRateLimitPerMin: env.DEVICE_RATE_LIMIT_PER_MIN,
  trustProxy: env.TRUST_PROXY,
});

const server = app.listen(env.PORT, () => logger.info(`API listening on http://localhost:${env.PORT}`));

function shutdown() {
  // Force exit if open connections keep server.close() from finishing (Docker stop must not hang).
  setTimeout(() => process.exit(1), 10_000).unref();
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
