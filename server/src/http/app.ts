import type { PrismaClient } from "@prisma/client";
import express from "express";
import helmet from "helmet";
import { errorHandler } from "./error-handler";
import { deviceRouter } from "./routes/device";
import { healthRouter } from "./routes/health";

export interface AppDeps {
  prisma: PrismaClient;
  photoDir: string;
  deviceRateLimitPerMin: number;
  /** Express "trust proxy" setting; defaults to 1 hop (Traefik). */
  trustProxy?: boolean | number | string;
}

export function createApp(deps: AppDeps) {
  const app = express();
  app.set("trust proxy", deps.trustProxy ?? 1);
  app.use(helmet());

  app.use("/api", healthRouter(deps));
  app.use("/api/v1/device", deviceRouter(deps));

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Route not found" } });
  });
  app.use(errorHandler);
  return app;
}
