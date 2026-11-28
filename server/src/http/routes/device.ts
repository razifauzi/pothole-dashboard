import type { Device } from "@prisma/client";
import { DeviceReportData, HeartbeatData } from "@pothole/shared";
import express, { Router } from "express";
import { rateLimit } from "express-rate-limit";
import multer from "multer";
import { ingestReport } from "../../ingest/ingest-report";
import { validationError, zodFields } from "../../lib/errors";
import type { AppDeps } from "../app";
import { deviceAuth } from "../device-auth";

function parseReportData(raw: unknown): DeviceReportData {
  if (typeof raw !== "string") throw validationError({ data: "data field is required" });
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw validationError({ data: "data must be valid JSON" });
  }
  const parsed = DeviceReportData.safeParse(json);
  if (!parsed.success) throw validationError(zodFields(parsed.error));
  return parsed.data;
}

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
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 1, parts: 2, fieldSize: 64 * 1024 } });

  router.post("/reports", auth, limiter, upload.single("photo"), async (req, res) => {
    const device = res.locals.device as Device;
    const data = parseReportData(req.body?.data);
    if (!req.file) throw validationError({ photo: "Photo is required" });

    const result = await ingestReport(deps.prisma, deps.photoDir, device.id, data, req.file.buffer, deps.ai);

    await deps.prisma.device.update({
      where: { id: device.id },
      data: { lastSeenAt: new Date(), firmwareVersion: data.firmwareVersion, batteryPct: data.batteryPct },
    });

    if (!result.duplicate && result.potholeId) {
      const pothole = await deps.prisma.pothole.findUniqueOrThrow({
        where: { id: result.potholeId },
        select: { severityLevel: true, assignedToId: true },
      });
      deps.events.publish(
        {
          type: "report.created",
          data: {
            reportId: result.reportId,
            potholeId: result.potholeId,
            isNewPothole: result.isNewPothole,
            severityLevel: pothole.severityLevel,
          },
        },
        pothole.assignedToId ? [pothole.assignedToId] : [],
      );
    }
    res.status(result.duplicate ? 200 : 201).json({
      reportId: result.reportId,
      potholeId: result.potholeId,
      isNewPothole: result.isNewPothole,
    });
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
