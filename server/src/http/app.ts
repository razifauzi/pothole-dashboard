import { existsSync } from "node:fs";
import { join } from "node:path";
import type { PrismaClient } from "@prisma/client";
import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import type { AiTarget } from "../ai/sampling";
import type { EventBus } from "../events/bus";
import { errorHandler } from "./error-handler";
import { authRouter } from "./routes/auth";
import { deviceRouter } from "./routes/device";
import { devicesRouter } from "./routes/devices";
import { eventsRouter } from "./routes/events";
import { healthRouter } from "./routes/health";
import { photosRouter } from "./routes/photos";
import { potholesRouter } from "./routes/potholes";
import { statsRouter } from "./routes/stats";
import { usersRouter } from "./routes/users";
import { ignoreZonesRouter, zonesRouter } from "./routes/zones";
import { spaRouter } from "./spa";

export interface AppDeps {
  prisma: PrismaClient;
  photoDir: string;
  deviceRateLimitPerMin: number;
  /** HS256 secret for session JWTs (at least 32 characters). */
  jwtSecret: string;
  /** Secure flag on the session cookie; false only for local plain-http development. */
  cookieSecure: boolean;
  loginRateLimitPerMin: number;
  /** SSE keepalive interval; must stay well under Cloudflare's ~100 s idle cut-off. */
  sseKeepaliveMs: number;
  /** IANA time zone used for "today" on the dashboard. */
  timezone: string;
  events: EventBus;
  /** Built web SPA directory to serve (production). Undefined = API only. */
  webDistDir?: string;
  /** Express "trust proxy" setting; defaults to 1 hop (Traefik). */
  trustProxy?: boolean | number | string;
  /** Provider/model recorded on queued AI analyses. */
  ai: AiTarget;
}

export function createApp(deps: AppDeps) {
  const app = express();
  app.set("trust proxy", deps.trustProxy ?? 1);
  app.use(
    helmet({
      // OSM tile servers block requests without a Referer ("Access blocked" tiles); send the origin only.
      referrerPolicy: { policy: "strict-origin-when-cross-origin" },
      contentSecurityPolicy: {
        directives: {
          // CARTO basemap tiles (OSM data) and blob: previews of photos picked for upload.
          "img-src": ["'self'", "data:", "blob:", "https://*.basemaps.cartocdn.com"],
        },
      },
    }),
  );
  app.use(cookieParser());

  app.use("/api", healthRouter(deps));
  app.use("/api/v1/device", deviceRouter(deps));
  app.use("/api/v1", express.json({ limit: "100kb" }));
  app.use("/api/v1/auth", authRouter(deps));

  app.use("/api/v1/potholes", potholesRouter(deps));
  app.use("/api/v1/photos", photosRouter(deps));
  app.use("/api/v1/stats", statsRouter(deps));
  app.use("/api/v1/devices", devicesRouter(deps));
  app.use("/api/v1/zones", zonesRouter(deps));
  app.use("/api/v1/ignore-zones", ignoreZonesRouter(deps));
  app.use("/api/v1/users", usersRouter(deps));
  app.use("/api/v1/events", eventsRouter(deps));

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Route not found" } });
  });
  // Only once the web app is built into WEB_DIST_DIR; otherwise non-API routes stay plain 404s.
  if (deps.webDistDir && existsSync(join(deps.webDistDir, "index.html"))) app.use(spaRouter(deps.webDistDir));
  app.use(errorHandler);
  return app;
}
