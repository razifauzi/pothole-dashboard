import { describe, it, expect } from 'vitest';
import {
  randomPointInCircle,
  addGPSNoise,
  parseRadius,
  haversineDistance,
  normalizeHeading,
} from '../src/geometry';
import { mulberry32 } from '../src/prng';

describe('parseRadius', () => {
  it('parses kilometres', () => expect(parseRadius('2km')).toBe(2000));
  it('parses metres', () => expect(parseRadius('500m')).toBe(500));
  it('parses bare number as metres', () => expect(parseRadius('1500')).toBe(1500));
  it('throws on invalid input', () => expect(() => parseRadius('abc')).toThrow());
});

describe('haversineDistance', () => {
  it('returns 0 for the same point', () => {
    expect(haversineDistance(3.139, 101.687, 3.139, 101.687)).toBe(0);
  });
  it('returns ~111320 m for 1 degree latitude difference', () => {
    const d = haversineDistance(0, 0, 1, 0);
    expect(d).toBeGreaterThan(110000);
    expect(d).toBeLessThan(112000);
  });
});

describe('randomPointInCircle', () => {
  it('all 200 generated points are within the radius', () => {
    const rng = mulberry32(1);
    const centerLat = 3.139, centerLng = 101.687, radiusM = 2000;
    for (let i = 0; i < 200; i++) {
      const p = randomPointInCircle(centerLat, centerLng, radiusM, rng);
      const d = haversineDistance(centerLat, centerLng, p.lat, p.lng);
      expect(d).toBeLessThanOrEqual(radiusM * 1.001);
    }
  });
  it('is deterministic with same PRNG state', () => {
    const a = mulberry32(99), b = mulberry32(99);
    const pa = randomPointInCircle(3.0, 101.0, 500, a);
    const pb = randomPointInCircle(3.0, 101.0, 500, b);
    expect(pa.lat).toBe(pb.lat);
    expect(pa.lng).toBe(pb.lng);
  });
});

describe('addGPSNoise', () => {
  it('noisy positions stay within ~25 m (8 sigma) of original for sigma=3', () => {
    const rng = mulberry32(3);
    const lat = 3.139, lng = 101.687;
    for (let i = 0; i < 500; i++) {
      const p = addGPSNoise(lat, lng, 3, rng);
      const d = haversineDistance(lat, lng, p.lat, p.lng);
      expect(d).toBeLessThan(25); // 8 sigma is astronomically unlikely
    }
  });
});

describe('normalizeHeading', () => {
  it('wraps negative headings', () => expect(normalizeHeading(-10)).toBe(350));
  it('wraps values >= 360', () => expect(normalizeHeading(370)).toBe(10));
  it('passes through valid values', () => expect(normalizeHeading(90)).toBe(90));
});
