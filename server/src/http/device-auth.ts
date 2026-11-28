import type { PrismaClient } from "@prisma/client";
import type { RequestHandler } from "express";
import { hashDeviceKey } from "../lib/device-key";
import { AppError } from "../lib/errors";

export function deviceAuth(prisma: PrismaClient): RequestHandler {
  return async (req, res, next) => {
    const key = req.get("x-device-key");
    const device = key ? await prisma.device.findUnique({ where: { apiKeyHash: hashDeviceKey(key) } }) : null;
    if (!device || !device.active) {
      throw new AppError(401, "UNAUTHORIZED", "Invalid or inactive device key");
    }
    res.locals.device = device;
    next();
  };
}
