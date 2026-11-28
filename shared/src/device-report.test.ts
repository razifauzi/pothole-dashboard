import { describe, expect, it } from "vitest";
import { DeviceReportData, HeartbeatData } from "./device-report";

const full = {
  clientReportId: "3f1c7a2e-8b4d-4c1a-9e2f-1a2b3c4d5e6f",
  capturedAt: "2026-11-28T03:12:45Z",
  trigger: "ACCEL_SPIKE",
  gps: { lat: 3.139, lng: 101.6869, accuracyM: 4.5, headingDeg: 92, speedKmh: 38 },
  accel: { peakG: 2.7, axis: "Z" },
  measurement: { lengthCm: 45, widthCm: 30, depthCm: 6, method: "ULTRASONIC", confidence: 0.8 },
  firmwareVersion: "1.0.3",
  batteryPct: 87,
};

function issuePaths(input: unknown): string[] {
  const r = DeviceReportData.safeParse(input);
  return r.success ? [] : r.error.issues.map((i) => i.path.join("."));
}

describe("DeviceReportData", () => {
  it("accepts a full report", () => {
    expect(DeviceReportData.safeParse(full).success).toBe(true);
  });

  it("accepts a minimal report and defaults trigger to ACCEL_SPIKE", () => {
    const r = DeviceReportData.parse({ clientReportId: full.clientReportId, gps: { lat: 3.1, lng: 101.6 } });
    expect(r.trigger).toBe("ACCEL_SPIKE");
  });

  it("accepts null capturedAt and timestamps with an offset", () => {
    expect(DeviceReportData.safeParse({ ...full, capturedAt: null }).success).toBe(true);
    expect(DeviceReportData.safeParse({ ...full, capturedAt: "2026-11-28T11:12:45+08:00" }).success).toBe(true);
  });

  it("rejects out-of-range latitude with a gps.lat path", () => {
    expect(issuePaths({ ...full, gps: { ...full.gps, lat: 91 } })).toContain("gps.lat");
  });

  it("rejects a non-uuid clientReportId", () => {
    expect(issuePaths({ ...full, clientReportId: "abc" })).toContain("clientReportId");
  });

  it("rejects heading of 360 and confidence above 1", () => {
    expect(issuePaths({ ...full, gps: { ...full.gps, headingDeg: 360 } })).toContain("gps.headingDeg");
    expect(issuePaths({ ...full, measurement: { ...full.measurement, confidence: 1.5 } })).toContain(
      "measurement.confidence",
    );
  });
});

describe("HeartbeatData", () => {
  it("accepts an empty body and rejects negative queue size", () => {
    expect(HeartbeatData.safeParse({}).success).toBe(true);
    expect(HeartbeatData.safeParse({ queuedReports: -1 }).success).toBe(false);
  });
});
