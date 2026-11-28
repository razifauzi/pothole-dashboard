import { z } from "zod";

export const TriggerType = z.enum(["ACCEL_SPIKE", "MANUAL", "VISION"]);
export const MeasurementMethod = z.enum(["ULTRASONIC", "TOF", "VISION", "ACCEL_ESTIMATE", "MANUAL"]);
export type TriggerType = z.infer<typeof TriggerType>;
export type MeasurementMethod = z.infer<typeof MeasurementMethod>;

export const DeviceReportData = z.object({
  clientReportId: z.uuid(),
  capturedAt: z.iso.datetime({ offset: true }).nullable().optional(),
  trigger: TriggerType.default("ACCEL_SPIKE"),
  gps: z.object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    accuracyM: z.number().nonnegative().optional(),
    headingDeg: z.number().min(0).lt(360).optional(),
    speedKmh: z.number().nonnegative().optional(),
  }),
  accel: z
    .object({
      peakG: z.number().nonnegative(),
      axis: z.enum(["X", "Y", "Z"]).optional(),
    })
    .optional(),
  measurement: z
    .object({
      lengthCm: z.number().positive().optional(),
      widthCm: z.number().positive().optional(),
      depthCm: z.number().positive().optional(),
      method: MeasurementMethod.optional(),
      confidence: z.number().min(0).max(1).optional(),
    })
    .optional(),
  firmwareVersion: z.string().max(32).optional(),
  batteryPct: z.number().min(0).max(100).optional(),
});
export type DeviceReportData = z.infer<typeof DeviceReportData>;

export const HeartbeatData = z.object({
  firmwareVersion: z.string().max(32).optional(),
  batteryPct: z.number().min(0).max(100).optional(),
  queuedReports: z.number().int().nonnegative().optional(),
});
export type HeartbeatData = z.infer<typeof HeartbeatData>;
