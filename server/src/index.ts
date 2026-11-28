import { PrismaClient } from "@prisma/client";
import { createAnalyzer, resolveAiConfig } from "./ai/registry";
import { startAiWorker } from "./ai/worker";
import { loadEnv } from "./config/env";
import { EventBus } from "./events/bus";
import { createApp } from "./http/app";
import { logger } from "./lib/logger";

const env = loadEnv();
const prisma = new PrismaClient();
const events = new EventBus();
const analyzer = createAnalyzer(resolveAiConfig(env));
const app = createApp({
  prisma,
  photoDir: env.PHOTO_DIR,
  deviceRateLimitPerMin: env.DEVICE_RATE_LIMIT_PER_MIN,
  jwtSecret: env.JWT_SECRET,
  cookieSecure: env.COOKIE_SECURE,
  loginRateLimitPerMin: env.LOGIN_RATE_LIMIT_PER_MIN,
  sseKeepaliveMs: env.SSE_KEEPALIVE_MS,
  timezone: env.TIMEZONE,
  events,
  webDistDir: env.WEB_DIST_DIR,
  trustProxy: env.TRUST_PROXY,
  ai: { provider: analyzer.provider, model: analyzer.model },
});
const worker = startAiWorker({
  prisma,
  analyzer,
  photoDir: env.PHOTO_DIR,
  onAnalyzed: (event) => {
    events.publish({ type: "ai.analyzed", data: { potholeId: event.potholeId, reportId: event.reportId, aiVerdict: event.aiVerdict } });
  },
});
logger.info({ provider: analyzer.provider, model: analyzer.model }, "AI worker started");

const server = app.listen(env.PORT, () => logger.info(`API listening on http://localhost:${env.PORT}`));

function shutdown() {
  // Force exit if open connections keep server.close() from finishing (Docker stop must not hang).
  setTimeout(() => process.exit(1), 10_000).unref();
  server.close(async () => {
    await worker.stop();
    await prisma.$disconnect();
    process.exit(0);
  });
  // SSE responses never end on their own; without this, close() would wait forever.
  server.closeAllConnections();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
