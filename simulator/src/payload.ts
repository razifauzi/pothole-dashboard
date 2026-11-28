import type { DeviceReportData, HeartbeatData } from '@pothole/shared';
import type { VehiclePass } from './types';

/** Build a DeviceReportData payload from a VehiclePass (pre-validated structure). */
export function buildReportPayload(pass: VehiclePass): DeviceReportData {
  return {
    clientReportId: pass.clientReportId,
    capturedAt: pass.capturedAt.toISOString(),
    trigger: 'ACCEL_SPIKE',
    gps: {
      lat: pass.lat,
      lng: pass.lng,
      accuracyM: pass.accuracyM,
      headingDeg: pass.headingDeg,
      speedKmh: pass.speedKmh,
    },
    accel: {
      peakG: pass.peakG,
      axis: 'Z',
    },
    ...(pass.measurement
      ? {
          measurement: {
            lengthCm: pass.measurement.lengthCm,
            widthCm: pass.measurement.widthCm,
            depthCm: pass.measurement.depthCm,
            method: pass.measurement.method,
            confidence: pass.measurement.confidence,
          },
        }
      : {}),
    firmwareVersion: '1.0.0-sim',
    batteryPct: 100,
  };
}

/** Build a HeartbeatData payload. */
export function buildHeartbeatPayload(
  opts: { firmwareVersion?: string; batteryPct?: number; queuedReports?: number } = {},
): HeartbeatData {
  return {
    firmwareVersion: opts.firmwareVersion,
    batteryPct: opts.batteryPct,
    queuedReports: opts.queuedReports,
  };
}
