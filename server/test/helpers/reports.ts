import { randomUUID } from "node:crypto";
import sharp from "sharp";
import request from "supertest";
import type { Express } from "express";

export const BASE = { lat: 3.139, lng: 101.6869 };

export interface ReportOverrides {
  clientReportId?: string;
  capturedAt?: string | null;
  gps?: Record<string, number>;
  accel?: Record<string, number | string>;
  measurement?: Record<string, number | string>;
  firmwareVersion?: string;
  batteryPct?: number;
}

export function reportData(o: ReportOverrides = {}) {
  return {
    clientReportId: o.clientReportId ?? randomUUID(),
    capturedAt: o.capturedAt === undefined ? new Date().toISOString() : o.capturedAt,
    trigger: "ACCEL_SPIKE",
    gps: { ...BASE, accuracyM: 4, headingDeg: 90, speedKmh: 30, ...o.gps },
    accel: o.accel ?? { peakG: 2.0 },
    ...(o.measurement ? { measurement: o.measurement } : {}),
    ...(o.firmwareVersion ? { firmwareVersion: o.firmwareVersion } : {}),
    ...(o.batteryPct !== undefined ? { batteryPct: o.batteryPct } : {}),
  };
}

let cachedJpeg: Buffer | undefined;
export async function testJpeg(): Promise<Buffer> {
  cachedJpeg ??= await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 80, g: 80, b: 80 } } })
    .jpeg()
    .toBuffer();
  return cachedJpeg;
}

export async function postReport(app: Express, key: string, data: unknown, photo?: Buffer | null) {
  const req = request(app).post("/api/v1/device/reports").set("X-Device-Key", key);
  if (data !== undefined) req.field("data", typeof data === "string" ? data : JSON.stringify(data));
  const file = photo === undefined ? await testJpeg() : photo;
  if (file) req.attach("photo", file, { filename: "p.jpg", contentType: "image/jpeg" });
  return req;
}
