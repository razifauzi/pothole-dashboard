import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../../src/http/app";
import { generateDeviceKey, hashDeviceKey } from "../../src/lib/device-key";
import { prisma } from "./db";

export async function makeApp(opts: { deviceRateLimitPerMin?: number } = {}) {
  const photoDir = await mkdtemp(join(tmpdir(), "pothole-photos-"));
  const app = createApp({ prisma, photoDir, deviceRateLimitPerMin: opts.deviceRateLimitPerMin ?? 10_000 });
  return { app, photoDir };
}

export async function createTestDevice(overrides: { active?: boolean; name?: string } = {}) {
  const key = generateDeviceKey();
  const device = await prisma.device.create({
    data: { name: overrides.name ?? "Test Car", apiKeyHash: hashDeviceKey(key), active: overrides.active ?? true },
  });
  return { device, key };
}
