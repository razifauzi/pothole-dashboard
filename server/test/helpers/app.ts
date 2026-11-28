import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../../src/http/app";
import { prisma } from "./db";

export async function makeApp(opts: { deviceRateLimitPerMin?: number } = {}) {
  const photoDir = await mkdtemp(join(tmpdir(), "pothole-photos-"));
  const app = createApp({ prisma, photoDir, deviceRateLimitPerMin: opts.deviceRateLimitPerMin ?? 10_000 });
  return { app, photoDir };
}
