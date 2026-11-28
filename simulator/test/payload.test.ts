import { describe, it, expect } from 'vitest';
import { DeviceReportData, HeartbeatData } from '@pothole/shared';
import { buildReportPayload, buildHeartbeatPayload } from '../src/payload';
import { seedPotholes, buildPasses } from '../src/scenario';
import { mulberry32 } from '../src/prng';

const CENTER = { lat: 3.139, lng: 101.687 };
const RADIUS_M = 2000;

function makePasses(seed: number, count: number) {
  const rng = mulberry32(seed);
  const potholes = seedPotholes(CENTER, RADIUS_M, 10, rng);
  return buildPasses(potholes, CENTER, RADIUS_M, ['k1', 'k2'], count, 0.15, rng);
}

describe('buildReportPayload', () => {
  it('passes DeviceReportData.parse without throwing for 100 generated passes', () => {
    const passes = makePasses(42, 100);
    for (const pass of passes) {
      expect(() => DeviceReportData.parse(buildReportPayload(pass))).not.toThrow();
    }
  });

  it('clientReportId matches the VehiclePass', () => {
    const [pass] = makePasses(1, 1);
    const payload = buildReportPayload(pass);
    expect(payload.clientReportId).toBe(pass.clientReportId);
  });

  it('capturedAt is an ISO string', () => {
    const [pass] = makePasses(2, 1);
    const payload = buildReportPayload(pass);
    if (payload.capturedAt) {
      expect(() => new Date(payload.capturedAt!)).not.toThrow();
      expect(payload.capturedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    }
  });

  it('measurement is included when pass has one', () => {
    const rng = mulberry32(99);
    const potholes = seedPotholes({ lat: 3.0, lng: 101.0 }, 500, 5, rng);
    // Build enough passes to get at least one with a measurement
    const passes = buildPasses(potholes, { lat: 3.0, lng: 101.0 }, 500, ['k1'], 100, 0, rng);
    const withMeasurement = passes.filter(p => p.measurement != null);
    expect(withMeasurement.length).toBeGreaterThan(0);
    for (const p of withMeasurement) {
      const payload = buildReportPayload(p);
      expect(payload.measurement).toBeDefined();
      expect(payload.measurement!.lengthCm).toBeGreaterThan(0);
    }
  });
});

describe('buildHeartbeatPayload', () => {
  it('passes HeartbeatData.parse', () => {
    const payload = buildHeartbeatPayload({ firmwareVersion: '1.0.0', batteryPct: 85, queuedReports: 3 });
    expect(() => HeartbeatData.parse(payload)).not.toThrow();
  });

  it('allows all fields to be omitted', () => {
    expect(() => HeartbeatData.parse(buildHeartbeatPayload({}))).not.toThrow();
  });
});
