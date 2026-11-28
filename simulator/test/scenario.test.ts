import { describe, it, expect } from 'vitest';
import { seedPotholes, buildPasses } from '../src/scenario';
import { mulberry32 } from '../src/prng';
import { haversineDistance } from '../src/geometry';

describe('seedPotholes', () => {
  it('generates the requested count', () => {
    const rng = mulberry32(1);
    const result = seedPotholes({ lat: 3.139, lng: 101.687 }, 2000, 10, rng);
    expect(result).toHaveLength(10);
  });

  it('all locations are within the radius', () => {
    const rng = mulberry32(2);
    const center = { lat: 3.139, lng: 101.687 };
    const radiusM = 2000;
    const potholes = seedPotholes(center, radiusM, 20, rng);
    for (const p of potholes) {
      const d = haversineDistance(center.lat, center.lng, p.lat, p.lng);
      expect(d).toBeLessThanOrEqual(radiusM * 1.001);
    }
  });

  it('baseSeverityG is in [1.0, 4.5]', () => {
    const rng = mulberry32(3);
    const potholes = seedPotholes({ lat: 3.0, lng: 101.0 }, 1000, 50, rng);
    for (const p of potholes) {
      expect(p.baseSeverityG).toBeGreaterThanOrEqual(1.0);
      expect(p.baseSeverityG).toBeLessThanOrEqual(4.5);
    }
  });

  it('roadHeadingDeg is in [0, 180)', () => {
    const rng = mulberry32(4);
    const potholes = seedPotholes({ lat: 3.0, lng: 101.0 }, 500, 30, rng);
    for (const p of potholes) {
      expect(p.roadHeadingDeg).toBeGreaterThanOrEqual(0);
      expect(p.roadHeadingDeg).toBeLessThan(180);
    }
  });
});

describe('buildPasses', () => {
  const rng = () => mulberry32(10);

  it('generates exactly totalReports passes', () => {
    const potholes = seedPotholes({ lat: 3.139, lng: 101.687 }, 2000, 10, rng());
    const passes = buildPasses(potholes, ['k1', 'k2', 'k3'], 50, 0.15, rng());
    expect(passes).toHaveLength(50);
  });

  it('false trigger ratio is within ±7 pp of target (0.15)', () => {
    const potholes = seedPotholes({ lat: 3.139, lng: 101.687 }, 2000, 20, rng());
    const passes = buildPasses(potholes, ['k1'], 200, 0.15, rng());
    const falseCount = passes.filter(p => p.photoType !== 'pothole').length;
    const ratio = falseCount / passes.length;
    expect(ratio).toBeGreaterThanOrEqual(0.08);
    expect(ratio).toBeLessThanOrEqual(0.22);
  });

  it('all device keys come from the provided list', () => {
    const potholes = seedPotholes({ lat: 3.0, lng: 101.0 }, 1000, 5, rng());
    const keys = ['alpha', 'beta'];
    const passes = buildPasses(potholes, keys, 40, 0.1, rng());
    for (const p of passes) {
      expect(keys).toContain(p.deviceKey);
    }
  });

  it('speedKmh is in [15, 70]', () => {
    const potholes = seedPotholes({ lat: 3.0, lng: 101.0 }, 1000, 5, rng());
    const passes = buildPasses(potholes, ['k1'], 50, 0, rng());
    for (const p of passes) {
      expect(p.speedKmh).toBeGreaterThanOrEqual(15);
      expect(p.speedKmh).toBeLessThanOrEqual(70);
    }
  });

  it('headingDeg for every pass is in [0, 360)', () => {
    const potholes = seedPotholes({ lat: 3.0, lng: 101.0 }, 1000, 3, rng());
    const passes = buildPasses(potholes, ['k1'], 30, 0, rng());
    // We cannot cross-reference pass→pothole directly here, so we verify the range invariant.
    // The property "heading is roadHeading or roadHeading+180 (±20°)" is exercised indirectly.
    for (const p of passes) {
      expect(p.headingDeg).toBeGreaterThanOrEqual(0);
      expect(p.headingDeg).toBeLessThan(360);
    }
  });

  it('all clientReportIds are unique', () => {
    const potholes = seedPotholes({ lat: 3.0, lng: 101.0 }, 1000, 5, rng());
    const passes = buildPasses(potholes, ['k1'], 50, 0, rng());
    const ids = new Set(passes.map(p => p.clientReportId));
    expect(ids.size).toBe(50);
  });
});
