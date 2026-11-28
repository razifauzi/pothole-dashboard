import { describe, it, expect } from 'vitest';
import { seedPotholes, buildPasses } from '../src/scenario';
import { mulberry32 } from '../src/prng';
import { haversineDistance } from '../src/geometry';

const CENTER = { lat: 3.139, lng: 101.687 };
const RADIUS_M = 2000;

describe('seedPotholes', () => {
  it('generates the requested count', () => {
    const rng = mulberry32(1);
    const result = seedPotholes(CENTER, RADIUS_M, 10, rng);
    expect(result).toHaveLength(10);
  });

  it('all locations are within the radius', () => {
    const rng = mulberry32(2);
    const potholes = seedPotholes(CENTER, RADIUS_M, 20, rng);
    for (const p of potholes) {
      const d = haversineDistance(CENTER.lat, CENTER.lng, p.lat, p.lng);
      expect(d).toBeLessThanOrEqual(RADIUS_M * 1.001);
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
    const potholes = seedPotholes(CENTER, RADIUS_M, 10, rng());
    const passes = buildPasses(potholes, CENTER, RADIUS_M, ['k1', 'k2', 'k3'], 50, 0.15, rng());
    expect(passes).toHaveLength(50);
  });

  it('false trigger ratio is within ±7 pp of target (0.15)', () => {
    const potholes = seedPotholes(CENTER, RADIUS_M, 20, rng());
    const passes = buildPasses(potholes, CENTER, RADIUS_M, ['k1'], 200, 0.15, rng());
    const falseCount = passes.filter(p => p.photoType !== 'pothole').length;
    const ratio = falseCount / passes.length;
    expect(ratio).toBeGreaterThanOrEqual(0.08);
    expect(ratio).toBeLessThanOrEqual(0.22);
  });

  it('all device keys come from the provided list', () => {
    const potholes = seedPotholes({ lat: 3.0, lng: 101.0 }, 1000, 5, rng());
    const keys = ['alpha', 'beta'];
    const passes = buildPasses(potholes, { lat: 3.0, lng: 101.0 }, 1000, keys, 40, 0.1, rng());
    for (const p of passes) {
      expect(keys).toContain(p.deviceKey);
    }
  });

  it('speedKmh is in [15, 70]', () => {
    const potholes = seedPotholes({ lat: 3.0, lng: 101.0 }, 1000, 5, rng());
    const passes = buildPasses(potholes, { lat: 3.0, lng: 101.0 }, 1000, ['k1'], 50, 0, rng());
    for (const p of passes) {
      expect(p.speedKmh).toBeGreaterThanOrEqual(15);
      expect(p.speedKmh).toBeLessThanOrEqual(70);
    }
  });

  it('headingDeg for every pass is in [0, 360)', () => {
    const potholes = seedPotholes({ lat: 3.0, lng: 101.0 }, 1000, 3, rng());
    const passes = buildPasses(potholes, { lat: 3.0, lng: 101.0 }, 1000, ['k1'], 30, 0, rng());
    for (const p of passes) {
      expect(p.headingDeg).toBeGreaterThanOrEqual(0);
      expect(p.headingDeg).toBeLessThan(360);
    }
  });

  it('all clientReportIds are unique', () => {
    const potholes = seedPotholes({ lat: 3.0, lng: 101.0 }, 1000, 5, rng());
    const passes = buildPasses(potholes, { lat: 3.0, lng: 101.0 }, 1000, ['k1'], 50, 0, rng());
    const ids = new Set(passes.map(p => p.clientReportId));
    expect(ids.size).toBe(50);
  });

  it('every false-trigger pass GPS position is > 10 m from every true pothole location', () => {
    // Uses a large radius so false sites can be placed 30 m from all potholes without issue.
    const potholes = seedPotholes(CENTER, RADIUS_M, 10, rng());
    const passes = buildPasses(potholes, CENTER, RADIUS_M, ['k1'], 200, 0.3, rng());
    const falsePasses = passes.filter(p => p.photoType !== 'pothole');
    // With falseRate=0.3 and 200 passes we must have at least some false passes.
    expect(falsePasses.length).toBeGreaterThan(0);
    // Every false-trigger pass must be more than 10 m from every true pothole location.
    // (False sites are seeded 30 m away; GPS noise σ=3 m leaves ample margin.)
    for (const fp of falsePasses) {
      for (const ph of potholes) {
        const dist = haversineDistance(fp.lat, fp.lng, ph.lat, ph.lng);
        expect(dist).toBeGreaterThan(10);
      }
    }
  });
});
