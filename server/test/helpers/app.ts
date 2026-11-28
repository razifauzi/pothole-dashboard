import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventBus } from "../../src/events/bus";
import { createApp } from "../../src/http/app";
import { generateDeviceKey, hashDeviceKey } from "../../src/lib/device-key";
import { prisma } from "./db";

export const TEST_JWT_SECRET = "test-secret-test-secret-test-secret-0123";

export interface MakeAppOptions {
  deviceRateLimitPerMin?: number;
  loginRateLimitPerMin?: number;
  sseKeepaliveMs?: number;
  cookieSecure?: boolean;
  webDistDir?: string;
  trustProxy?: boolean | number | string;
}

export const TEST_AI = { provider: "test", model: "test-model" };

export async function makeApp(opts: MakeAppOptions = {}) {
  const photoDir = await mkdtemp(join(tmpdir(), "pothole-photos-"));
  const events = new EventBus();
  const app = createApp({
    prisma,
    photoDir,
    deviceRateLimitPerMin: opts.deviceRateLimitPerMin ?? 10_000,
    jwtSecret: TEST_JWT_SECRET,
    cookieSecure: opts.cookieSecure ?? false,
    loginRateLimitPerMin: opts.loginRateLimitPerMin ?? 10_000,
    sseKeepaliveMs: opts.sseKeepaliveMs ?? 25_000,
    timezone: "Asia/Kuala_Lumpur",
    events,
    webDistDir: opts.webDistDir,
    trustProxy: opts.trustProxy,
    ai: TEST_AI,
  });
  return { app, photoDir, events };
}

export async function createTestDevice(overrides: { active?: boolean; name?: string } = {}) {
  const key = generateDeviceKey();
  const device = await prisma.device.create({
    data: { name: overrides.name ?? "Test Car", apiKeyHash: hashDeviceKey(key), active: overrides.active ?? true },
  });
  return { device, key };
}
