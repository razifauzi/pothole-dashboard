/** mulberry32 — fast 32-bit seeded PRNG. Returns values in [0, 1). */
export function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return function (): number {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Box-Muller Gaussian noise with mean 0 and standard deviation sigma. */
export function gaussianNoise(prng: () => number, sigma: number): number {
  const u1 = Math.max(prng(), 1e-10);
  const u2 = prng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2) * sigma;
}

/** Generate a UUID v4 string from a seeded PRNG (deterministic). */
export function uuidv4FromPrng(prng: () => number): string {
  const bytes = Array.from({ length: 16 }, () => Math.floor(prng() * 256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant RFC 4122
  const h = bytes.map(b => b.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
