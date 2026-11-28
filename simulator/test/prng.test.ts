import { describe, it, expect } from 'vitest';
import { mulberry32, gaussianNoise, uuidv4FromPrng } from '../src/prng';

describe('mulberry32', () => {
  it('produces values in [0, 1)', () => {
    const rng = mulberry32(1);
    for (let i = 0; i < 1000; i++) {
      const v = rng();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('same seed produces the same sequence', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 20; i++) {
      expect(a()).toBe(b());
    }
  });

  it('different seeds produce different sequences', () => {
    const a = mulberry32(1);
    const b = mulberry32(2);
    const seqA = Array.from({ length: 10 }, () => a());
    const seqB = Array.from({ length: 10 }, () => b());
    expect(seqA).not.toEqual(seqB);
  });
});

describe('gaussianNoise', () => {
  it('has mean near 0 and std near sigma over many samples', () => {
    const rng = mulberry32(7);
    const sigma = 5;
    const samples = Array.from({ length: 2000 }, () => gaussianNoise(rng, sigma));
    const mean = samples.reduce((a, b) => a + b) / samples.length;
    const variance = samples.reduce((a, b) => a + b * b) / samples.length;
    expect(Math.abs(mean)).toBeLessThan(0.5);
    expect(Math.sqrt(variance)).toBeGreaterThan(sigma * 0.85);
    expect(Math.sqrt(variance)).toBeLessThan(sigma * 1.15);
  });
});

describe('uuidv4FromPrng', () => {
  it('returns a string matching UUID v4 format', () => {
    const rng = mulberry32(99);
    const id = uuidv4FromPrng(rng);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('is deterministic with same PRNG state', () => {
    const a = mulberry32(5);
    const b = mulberry32(5);
    expect(uuidv4FromPrng(a)).toBe(uuidv4FromPrng(b));
  });
});
