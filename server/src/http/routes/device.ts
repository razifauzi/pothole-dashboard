import type { Device } from "@prisma/client";
import { HeartbeatData } from "@pothole/shared";
import express, { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { validationError, zodFields } from "../../lib/errors";
import type { AppDeps } from "../app";
import { deviceAuth } from "../device-auth";

export function deviceRouter(deps: AppDeps): Router {
  const router = Router();
  const auth = deviceAuth(deps.prisma);
  const limiter = rateLimit({
    windowMs: 60_000,
    limit: deps.deviceRateLimitPerMin,
    keyGenerator: (_req, res) => (res.locals.device as Device).id,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({ error: { code: "RATE_LIMITED", message: "Too many requests" } });
    },
  });

  router.post("/heartbeat", auth, limiter, express.json({ limit: "10kb" }), async (req, res) => {
    const device = res.locals.device as Device;
    const parsed = HeartbeatData.safeParse(req.body ?? {});
    if (!parsed.success) throw validationError(zodFields(parsed.error));
    await deps.prisma.device.update({
      where: { id: device.id },
      data: {
        lastSeenAt: new Date(),
        firmwareVersion: parsed.data.firmwareVersion,
        batteryPct: parsed.data.batteryPct,
      },
    });
    res.status(204).end();
  });

  return router;
}
