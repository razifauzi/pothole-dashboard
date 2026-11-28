import type { PrismaClient } from "@prisma/client";
import { CreateDeviceRequest, UpdateDeviceRequest, type DeviceListResponse, type DeviceWithKey } from "@pothole/shared";
import { Router } from "express";
import { generateDeviceKey, hashDeviceKey } from "../../lib/device-key";
import { notFound } from "../../lib/errors";
import { toDevice } from "../../portal/serializers";
import type { AppDeps } from "../app";
import { requireAuth, requireRole } from "../user-auth";
import { parseId, parseOr400 } from "../validate";

const DAY_MS = 86_400_000;

function reports24h(prisma: PrismaClient, deviceId: string): Promise<number> {
  return prisma.report.count({ where: { deviceId, receivedAt: { gte: new Date(Date.now() - DAY_MS) } } });
}

async function assertExists(prisma: PrismaClient, id: string): Promise<void> {
  if (!(await prisma.device.findUnique({ where: { id }, select: { id: true } }))) throw notFound("Device");
}

export function devicesRouter(deps: AppDeps): Router {
  const router = Router();
  router.use(requireAuth(deps), requireRole("ADMIN"));

  router.get("/", async (_req, res) => {
    const now = new Date();
    const [devices, counts] = await Promise.all([
      deps.prisma.device.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
      deps.prisma.report.groupBy({
        by: ["deviceId"],
        where: { receivedAt: { gte: new Date(now.getTime() - DAY_MS) } },
        _count: { _all: true },
      }),
    ]);
    const byDevice = new Map(counts.map((c) => [c.deviceId, c._count._all]));
    res.json({ items: devices.map((d) => toDevice(d, byDevice.get(d.id) ?? 0, now)) } satisfies DeviceListResponse);
  });

  router.post("/", async (req, res) => {
    const { name } = parseOr400(CreateDeviceRequest, req.body);
    const apiKey = generateDeviceKey();
    const device = await deps.prisma.device.create({ data: { name, apiKeyHash: hashDeviceKey(apiKey) } });
    res.status(201).json({ device: toDevice(device, 0), apiKey } satisfies DeviceWithKey);
  });

  router.patch("/:id", async (req, res) => {
    const id = parseId(req.params.id, "Device");
    const body = parseOr400(UpdateDeviceRequest, req.body);
    await assertExists(deps.prisma, id);
    const device = await deps.prisma.device.update({ where: { id }, data: body });
    res.json(toDevice(device, await reports24h(deps.prisma, id)));
  });

  router.post("/:id/rotate-key", async (req, res) => {
    const id = parseId(req.params.id, "Device");
    await assertExists(deps.prisma, id);
    const apiKey = generateDeviceKey();
    const device = await deps.prisma.device.update({ where: { id }, data: { apiKeyHash: hashDeviceKey(apiKey) } });
    res.json({ device: toDevice(device, await reports24h(deps.prisma, id)), apiKey } satisfies DeviceWithKey);
  });

  return router;
}
