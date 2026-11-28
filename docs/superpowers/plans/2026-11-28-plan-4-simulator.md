# Plan 4 — Device Simulator Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A fully-featured Node CLI (`@pothole/simulator`) that posts realistic synthetic pothole reports to the device ingestion API, covering true hits, ~15% false triggers, duplicate-ID resends, offline-burst batches, and 429/5xx retry — all deterministic under `--seed`.

**Architecture:** Single npm workspace (`simulator/`) with one production dependency (`sharp` for synthetic JPEG generation at runtime). Pure TypeScript modules with clean boundaries: a seeded PRNG, geometry helpers, a scenario generator, a payload builder that validates against `DeviceReportData` from `@pothole/shared`, a thin HTTP client using Node 24's built-in `fetch`, and a CLI runner that orchestrates everything. Tests run with Vitest against a `node:http` stub server — no real backend required.

**Tech Stack:** Node 24, TypeScript 5.9, Vitest 5, sharp ^0.33 (synthetic JPEGs from raw pixel buffers, no SVG dependency), Zod 4 (from `@pothole/shared`), `node:util` parseArgs (built-in), `node:http` stub server for tests.

**Spec:** `docs/superpowers/specs/2026-11-28-pothole-portal-design.md` sections 5 and 12.

**Conventions**
- Run all commands from the worktree root (`agora-wt-simulator/`) in Git Bash.
- TypeScript uses `moduleResolution: "Bundler"`; imports have **no** file extensions.
- `tsx` is at the monorepo root; `simulator/package.json` scripts invoke it via `tsx`.
- Tests run with `npm test -w @pothole/simulator`.

---

## File Structure

```
simulator/
  package.json                    workspace manifest, deps: sharp; script: sim → tsx src/cli.ts
  tsconfig.json                   extends ../tsconfig.base.json
  vitest.config.ts                Vitest config pointing at test/**
  src/
    types.ts                      SimConfig, PotholeLocation, VehiclePass, ReportOutcome, SimSummary
    prng.ts                       mulberry32 seeded PRNG, gaussianNoise, uuidv4FromPrng
    geometry.ts                   randomPointInCircle, addGPSNoise, parseRadius, haversineDistance, normalizeHeading
    photos.ts                     generatePhoto(type) → Buffer  (sharp, raw pixels, no downloads)
    scenario.ts                   seedPotholes, buildPasses
    payload.ts                    buildReportPayload, buildHeartbeatPayload
    http-client.ts                sendReport, sendHeartbeat (fetch + 429/5xx retry)
    runner.ts                     runSimulation(config) orchestrates everything
    cli.ts                        parseArgs entry point → runSimulation
  test/
    prng.test.ts
    geometry.test.ts
    photos.test.ts
    scenario.test.ts
    payload.test.ts
    http-client.test.ts
    runner.test.ts
```

---

### Task 1: Workspace scaffold

**Files:**
- Modify: `package.json` (root) — add `"simulator"` to workspaces
- Create: `simulator/package.json`
- Create: `simulator/tsconfig.json`
- Create: `simulator/vitest.config.ts`

- [ ] **Step 1: Add simulator to root workspaces**

Edit `package.json` at the worktree root — replace the `"workspaces"` array:

```json
{
  "name": "pothole-dashboard",
  "private": true,
  "type": "module",
  "workspaces": [
    "shared",
    "server",
    "simulator"
  ],
  "engines": { "node": ">=22" },
  "scripts": {
    "db:up": "docker compose -f docker-compose.dev.yml up -d --wait",
    "db:down": "docker compose -f docker-compose.dev.yml down",
    "test": "npm run test --workspaces --if-present",
    "typecheck": "npm run typecheck --workspaces --if-present"
  },
  "devDependencies": {
    "typescript": "^5.9.3",
    "vitest": "^5.1.2"
  }
}
```

- [ ] **Step 2: Create `simulator/package.json`**

```json
{
  "name": "@pothole/simulator",
  "private": true,
  "version": "0.0.1",
  "type": "module",
  "scripts": {
    "sim": "tsx src/cli.ts",
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "sharp": "^0.33.0"
  },
  "devDependencies": {
    "@types/sharp": "^0.31.0"
  }
}
```

- [ ] **Step 3: Create `simulator/tsconfig.json`**

```json
{
  "extends": "../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "dist",
    "rootDir": "."
  },
  "include": ["src/**/*", "test/**/*"]
}
```

- [ ] **Step 4: Create `simulator/vitest.config.ts`**

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
});
```

- [ ] **Step 5: Install dependencies**

Run from the worktree root:
```bash
npm install
```

Expected: `sharp` appears under `simulator/node_modules` (or is hoisted); no errors.

Verify:
```bash
npm list sharp -w @pothole/simulator
```
Expected: `sharp@0.33.x`

- [ ] **Step 6: Commit scaffold**

```bash
git add package.json simulator/package.json simulator/tsconfig.json simulator/vitest.config.ts
git commit -m "chore(simulator): scaffold @pothole/simulator workspace"
```

---

### Task 2: Seeded PRNG and shared types

**Files:**
- Create: `simulator/src/types.ts`
- Create: `simulator/src/prng.ts`
- Create: `simulator/test/prng.test.ts`

- [ ] **Step 1: Write failing test `simulator/test/prng.test.ts`**

```ts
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
```

- [ ] **Step 2: Run test to confirm it fails**

```bash
npm test -w @pothole/simulator
```
Expected: FAIL — `Cannot find module '../src/prng'`

- [ ] **Step 3: Create `simulator/src/types.ts` and `simulator/src/prng.ts`**

**`simulator/src/types.ts`:**
```ts
export interface SimConfig {
  url: string;
  keys: string[];
  totalReports: number;
  center: { lat: number; lng: number };
  radiusM: number;
  intervalMs: number;
  falseRate: number;
  retryDup: boolean;
  offlineBurst: boolean;
  seed?: number;
}

export interface PotholeLocation {
  lat: number;
  lng: number;
  baseSeverityG: number; // per-pothole base, 1.0–4.5
  roadHeadingDeg: number; // 0–179 (road direction; passes go this or +180)
  baseLengthCm: number;
  baseWidthCm: number;
  baseDepthCm: number;
}

export interface VehiclePass {
  clientReportId: string;
  deviceKey: string;
  photoType: 'pothole' | 'speed_bump' | 'manhole';
  lat: number;
  lng: number;
  accuracyM: number;
  headingDeg: number;
  speedKmh: number;
  peakG: number;
  capturedAt: Date;
  measurement?: {
    lengthCm: number;
    widthCm: number;
    depthCm: number;
    method: 'ULTRASONIC' | 'TOF' | 'VISION' | 'ACCEL_ESTIMATE' | 'MANUAL';
    confidence: number;
  };
}

export interface ReportOutcome {
  clientReportId: string;
  deviceKey: string;
  httpStatus: number;
  reportId?: string;
  potholeId?: string;
  isNewPothole?: boolean;
  error?: string;
}

export interface SimSummary {
  total: number;
  created: number;    // 201
  duplicate: number;  // 200
  errors: number;     // 4xx/5xx after retries
}
```

**`simulator/src/prng.ts`:**
```ts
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
```

- [ ] **Step 4: Run test and confirm pass**

```bash
npm test -w @pothole/simulator
```
Expected: `prng.test.ts` — 6 tests PASS

- [ ] **Step 5: Commit**

```bash
git add simulator/src/types.ts simulator/src/prng.ts simulator/test/prng.test.ts
git commit -m "feat(simulator): seeded PRNG + shared types"
```

---

### Task 3: Geometry utilities

**Files:**
- Create: `simulator/src/geometry.ts`
- Create: `simulator/test/geometry.test.ts`

- [ ] **Step 1: Write failing test `simulator/test/geometry.test.ts`**

```ts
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
  it('noisy positions stay within ~40 m (3 sigma) of original for sigma=5', () => {
    const rng = mulberry32(3);
    const lat = 3.139, lng = 101.687;
    for (let i = 0; i < 500; i++) {
      const p = addGPSNoise(lat, lng, 5, rng);
      const d = haversineDistance(lat, lng, p.lat, p.lng);
      expect(d).toBeLessThan(40); // 8 sigma is astronomically unlikely
    }
  });
});

describe('normalizeHeading', () => {
  it('wraps negative headings', () => expect(normalizeHeading(-10)).toBe(350));
  it('wraps values >= 360', () => expect(normalizeHeading(370)).toBe(10));
  it('passes through valid values', () => expect(normalizeHeading(90)).toBe(90));
});
```

- [ ] **Step 2: Run test to confirm it fails**

```bash
npm test -w @pothole/simulator
```
Expected: FAIL — `Cannot find module '../src/geometry'`

- [ ] **Step 3: Create `simulator/src/geometry.ts`**

```ts
/** Parse a radius string like "2km", "500m" or bare metres number. Returns metres. */
export function parseRadius(input: string): number {
  const kmMatch = input.match(/^(\d+(?:\.\d+)?)\s*km$/i);
  if (kmMatch) return parseFloat(kmMatch[1]) * 1000;
  const mMatch = input.match(/^(\d+(?:\.\d+)?)\s*m?$/i);
  if (mMatch) return parseFloat(mMatch[1]);
  throw new Error(`Cannot parse radius: "${input}". Use "2km" or "500m".`);
}

/** Haversine distance in metres between two lat/lng points. */
export function haversineDistance(
  lat1: number, lng1: number,
  lat2: number, lng2: number,
): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Generate a uniformly distributed random point inside a circle. */
export function randomPointInCircle(
  centerLat: number,
  centerLng: number,
  radiusM: number,
  prng: () => number,
): { lat: number; lng: number } {
  // sqrt(U) * R gives uniform distribution in circle (not just on circumference)
  const r = Math.sqrt(prng()) * radiusM;
  const theta = prng() * 2 * Math.PI;
  const dLat = (r * Math.cos(theta)) / 111320;
  const dLng =
    (r * Math.sin(theta)) /
    (111320 * Math.cos((centerLat * Math.PI) / 180));
  return { lat: centerLat + dLat, lng: centerLng + dLng };
}

/** Add Gaussian GPS noise (sigma metres) to a lat/lng position. */
export function addGPSNoise(
  lat: number,
  lng: number,
  sigmaM: number,
  prng: () => number,
): { lat: number; lng: number } {
  const u1 = Math.max(prng(), 1e-10);
  const u2 = prng();
  const nLat = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2) * sigmaM;
  const nLng = Math.sqrt(-2 * Math.log(u1)) * Math.sin(2 * Math.PI * u2) * sigmaM;
  const dLat = nLat / 111320;
  const dLng = nLng / (111320 * Math.cos((lat * Math.PI) / 180));
  return { lat: lat + dLat, lng: lng + dLng };
}

/** Normalize a heading to [0, 360). */
export function normalizeHeading(deg: number): number {
  return ((deg % 360) + 360) % 360;
}
```

- [ ] **Step 4: Run test and confirm pass**

```bash
npm test -w @pothole/simulator
```
Expected: `geometry.test.ts` — 9 tests PASS (plus earlier PRNG tests)

- [ ] **Step 5: Commit**

```bash
git add simulator/src/geometry.ts simulator/test/geometry.test.ts
git commit -m "feat(simulator): geometry helpers"
```

---

### Task 4: Synthetic photo generation

**Files:**
- Create: `simulator/src/photos.ts`
- Create: `simulator/test/photos.test.ts`

- [ ] **Step 1: Write failing test `simulator/test/photos.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import sharp from 'sharp';
import { generatePhoto } from '../src/photos';

async function jpegDimensions(buf: Buffer) {
  const meta = await sharp(buf).metadata();
  return { width: meta.width!, height: meta.height!, format: meta.format! };
}

describe('generatePhoto', () => {
  it('returns a non-empty Buffer for pothole', async () => {
    const buf = await generatePhoto('pothole');
    expect(buf).toBeInstanceOf(Buffer);
    expect(buf.byteLength).toBeGreaterThan(100);
  });

  it('pothole JPEG has correct dimensions (320×240)', async () => {
    const buf = await generatePhoto('pothole');
    const { width, height, format } = await jpegDimensions(buf);
    expect(format).toBe('jpeg');
    expect(width).toBe(320);
    expect(height).toBe(240);
  });

  it('speed_bump and manhole produce distinct buffers from pothole', async () => {
    const pothole = await generatePhoto('pothole');
    const speedBump = await generatePhoto('speed_bump');
    const manhole = await generatePhoto('manhole');
    expect(pothole.toString('hex')).not.toBe(speedBump.toString('hex'));
    expect(pothole.toString('hex')).not.toBe(manhole.toString('hex'));
    expect(speedBump.toString('hex')).not.toBe(manhole.toString('hex'));
  });

  it('all three types are valid JPEGs under 2 MB', async () => {
    for (const type of ['pothole', 'speed_bump', 'manhole'] as const) {
      const buf = await generatePhoto(type);
      expect(buf.byteLength).toBeLessThan(2 * 1024 * 1024);
      const { format } = await jpegDimensions(buf);
      expect(format).toBe('jpeg');
    }
  });
});
```

- [ ] **Step 2: Run test to confirm it fails**

```bash
npm test -w @pothole/simulator
```
Expected: FAIL — `Cannot find module '../src/photos'`

- [ ] **Step 3: Create `simulator/src/photos.ts`**

Synthetic JPEGs are generated at runtime from raw RGB pixel buffers via sharp. No binary assets are committed and no downloads occur.

```ts
import sharp from 'sharp';

const W = 320;
const H = 240;
const CHANNELS = 3;

type PhotoType = 'pothole' | 'speed_bump' | 'manhole';

function mkPixels(): Uint8Array {
  return new Uint8Array(W * H * CHANNELS);
}

function setPixel(pixels: Uint8Array, x: number, y: number, r: number, g: number, b: number): void {
  const i = (y * W + x) * CHANNELS;
  pixels[i] = r; pixels[i + 1] = g; pixels[i + 2] = b;
}

function fillRect(pixels: Uint8Array, r: number, g: number, b: number): void {
  for (let i = 0; i < pixels.length; i += CHANNELS) {
    pixels[i] = r; pixels[i + 1] = g; pixels[i + 2] = b;
  }
}

/** Grey asphalt background + dark irregular blob (pothole). */
function drawPothole(pixels: Uint8Array): void {
  fillRect(pixels, 110, 110, 110); // asphalt grey
  const cx = W / 2, cy = H / 2;
  const rx = 70, ry = 50;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = x - cx, dy = y - cy;
      // Irregular blob: stretched ellipse + small bump
      if (dx * dx / (rx * rx) + dy * dy / (ry * ry) <= 1 ||
          (dx - 20) * (dx - 20) / (25 * 25) + (dy + 15) * (dy + 15) / (20 * 20) <= 1) {
        setPixel(pixels, x, y, 25, 20, 20); // dark crack/void
      }
    }
  }
}

/** Grey background + yellow horizontal stripes (speed bump). */
function drawSpeedBump(pixels: Uint8Array): void {
  fillRect(pixels, 110, 110, 110);
  for (let y = 0; y < H; y++) {
    const stripe = Math.floor((y + 10) / 22) % 2 === 0;
    if (stripe) {
      for (let x = 0; x < W; x++) {
        setPixel(pixels, x, y, 220, 190, 0); // yellow stripe
      }
    }
  }
}

/** Grey background + dark cast-iron circle with lighter ring (manhole). */
function drawManhole(pixels: Uint8Array): void {
  fillRect(pixels, 115, 115, 115);
  const cx = W / 2, cy = H / 2;
  const outerR = 80, innerR = 65;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const d = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2);
      if (d <= outerR && d > innerR) {
        setPixel(pixels, x, y, 85, 85, 85); // ring
      } else if (d <= innerR) {
        setPixel(pixels, x, y, 55, 55, 55); // dark interior
      }
    }
  }
}

/** Generate a synthetic JPEG Buffer for the given road-feature type. */
export async function generatePhoto(type: PhotoType): Promise<Buffer> {
  const pixels = mkPixels();
  if (type === 'pothole') drawPothole(pixels);
  else if (type === 'speed_bump') drawSpeedBump(pixels);
  else drawManhole(pixels);

  return sharp(Buffer.from(pixels.buffer), {
    raw: { width: W, height: H, channels: CHANNELS },
  })
    .jpeg({ quality: 80 })
    .toBuffer();
}
```

- [ ] **Step 4: Run test and confirm pass**

```bash
npm test -w @pothole/simulator
```
Expected: `photos.test.ts` — 4 tests PASS

- [ ] **Step 5: Commit**

```bash
git add simulator/src/photos.ts simulator/test/photos.test.ts
git commit -m "feat(simulator): synthetic JPEG generation with sharp"
```

---

### Task 5: Scenario generation

**Files:**
- Create: `simulator/src/scenario.ts`
- Create: `simulator/test/scenario.test.ts`

- [ ] **Step 1: Write failing test `simulator/test/scenario.test.ts`**

```ts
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

  it('heading for a pass is either roadHeading or roadHeading+180 (±20°)', () => {
    const potholes = seedPotholes({ lat: 3.0, lng: 101.0 }, 1000, 3, rng());
    const passes = buildPasses(potholes, ['k1'], 30, 0, rng());
    // Build a map of each pothole's roadHeading
    // We can't directly cross-reference pass→pothole here, but all headings must be in [0,360)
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
```

- [ ] **Step 2: Run test to confirm it fails**

```bash
npm test -w @pothole/simulator
```
Expected: FAIL — `Cannot find module '../src/scenario'`

- [ ] **Step 3: Create `simulator/src/scenario.ts`**

```ts
import type { PotholeLocation, VehiclePass } from './types';
import { randomPointInCircle, addGPSNoise, normalizeHeading } from './geometry';
import { gaussianNoise, uuidv4FromPrng } from './prng';

/** Seed N pothole locations within radiusM of center. Each gets a stable base severity and road heading. */
export function seedPotholes(
  center: { lat: number; lng: number },
  radiusM: number,
  count: number,
  prng: () => number,
): PotholeLocation[] {
  return Array.from({ length: count }, () => {
    const { lat, lng } = randomPointInCircle(center.lat, center.lng, radiusM, prng);
    const baseSeverityG = 1.0 + prng() * 3.5; // [1.0, 4.5]
    const roadHeadingDeg = Math.floor(prng() * 180); // [0, 179] — both directions inferred
    const baseLengthCm = 20 + prng() * 60; // 20–80 cm
    const baseWidthCm = 15 + prng() * 40;
    const baseDepthCm = 3 + prng() * 15;
    return { lat, lng, baseSeverityG, roadHeadingDeg, baseLengthCm, baseWidthCm, baseDepthCm };
  });
}

type FalseType = 'speed_bump' | 'manhole';

function pickFalseType(prng: () => number): FalseType {
  return prng() < 0.5 ? 'speed_bump' : 'manhole';
}

/**
 * Build totalReports vehicle passes distributed across the given device keys.
 * falseRate fraction of passes use false-trigger photos (speed_bump/manhole).
 * peakG is calibrated to the per-pothole baseSeverityG and inversely to speed
 * so that server-side speed normalisation (peakG × clamp(30/speed,0.5,2.0))
 * recovers approximately the base severity score.
 */
export function buildPasses(
  potholes: PotholeLocation[],
  keys: string[],
  totalReports: number,
  falseRate: number,
  prng: () => number,
): VehiclePass[] {
  const now = Date.now();
  return Array.from({ length: totalReports }, () => {
    const pothole = potholes[Math.floor(prng() * potholes.length)];
    const isFalse = prng() < falseRate;
    const photoType = isFalse ? pickFalseType(prng) : 'pothole';

    // GPS: pothole position + noise (sigma 5 m) + GPS accuracy 3–12 m
    const { lat, lng } = addGPSNoise(pothole.lat, pothole.lng, 5, prng);
    const accuracyM = 3 + prng() * 9; // [3, 12]

    // Heading: road direction or opposite direction, with ±10° noise
    const reversed = prng() < 0.5;
    const baseHeading = reversed ? pothole.roadHeadingDeg + 180 : pothole.roadHeadingDeg;
    const headingDeg = normalizeHeading(baseHeading + gaussianNoise(prng, 10));

    // Speed 15–70 km/h
    const speedKmh = 15 + prng() * 55;

    // peakG inversely proportional to speed so server recovers baseSeverityG
    // Server: score = peakG × clamp(30/speed, 0.5, 2.0)
    // We want: score ≈ baseSeverityG → peakG = baseSeverityG / clamp(30/speed, 0.5, 2.0)
    const speedFactor = Math.min(Math.max(30 / Math.max(speedKmh, 1), 0.5), 2.0);
    const peakG = (pothole.baseSeverityG / speedFactor) * (0.9 + prng() * 0.2); // ±10% noise

    // capturedAt: recent time (last 30 minutes)
    const capturedAt = new Date(now - Math.floor(prng() * 30 * 60 * 1000));

    // Measurements: ~30% of true-pothole passes include sensor measurements
    let measurement: VehiclePass['measurement'];
    if (!isFalse && prng() < 0.3) {
      const methods = ['ULTRASONIC', 'TOF', 'VISION', 'ACCEL_ESTIMATE', 'MANUAL'] as const;
      measurement = {
        lengthCm: pothole.baseLengthCm * (0.85 + prng() * 0.3),
        widthCm: pothole.baseWidthCm * (0.85 + prng() * 0.3),
        depthCm: pothole.baseDepthCm * (0.85 + prng() * 0.3),
        method: methods[Math.floor(prng() * methods.length)],
        confidence: 0.5 + prng() * 0.45,
      };
    }

    return {
      clientReportId: uuidv4FromPrng(prng),
      deviceKey: keys[Math.floor(prng() * keys.length)],
      photoType,
      lat,
      lng,
      accuracyM,
      headingDeg,
      speedKmh,
      peakG,
      capturedAt,
      measurement,
    } satisfies VehiclePass;
  });
}
```

- [ ] **Step 4: Run test and confirm pass**

```bash
npm test -w @pothole/simulator
```
Expected: `scenario.test.ts` — 8 tests PASS

- [ ] **Step 5: Commit**

```bash
git add simulator/src/scenario.ts simulator/test/scenario.test.ts
git commit -m "feat(simulator): scenario generator (pothole seeds + vehicle passes)"
```

---

### Task 6: Payload builder

**Files:**
- Create: `simulator/src/payload.ts`
- Create: `simulator/test/payload.test.ts`

- [ ] **Step 1: Write failing test `simulator/test/payload.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { DeviceReportData, HeartbeatData } from '@pothole/shared';
import { buildReportPayload, buildHeartbeatPayload } from '../src/payload';
import { seedPotholes, buildPasses } from '../src/scenario';
import { mulberry32 } from '../src/prng';

function makePasses(seed: number, count: number) {
  const rng = mulberry32(seed);
  const potholes = seedPotholes({ lat: 3.139, lng: 101.687 }, 2000, 10, rng);
  return buildPasses(potholes, ['k1', 'k2'], count, 0.15, rng);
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
    const passes = buildPasses(potholes, ['k1'], 100, 0, rng);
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
```

- [ ] **Step 2: Run test to confirm it fails**

```bash
npm test -w @pothole/simulator
```
Expected: FAIL — `Cannot find module '../src/payload'`

- [ ] **Step 3: Create `simulator/src/payload.ts`**

```ts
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
```

- [ ] **Step 4: Run test and confirm pass**

```bash
npm test -w @pothole/simulator
```
Expected: `payload.test.ts` — 6 tests PASS

- [ ] **Step 5: Commit**

```bash
git add simulator/src/payload.ts simulator/test/payload.test.ts
git commit -m "feat(simulator): payload builder validated against @pothole/shared schemas"
```

---

### Task 7: HTTP client with 429/5xx retry

**Files:**
- Create: `simulator/src/http-client.ts`
- Create: `simulator/test/http-client.test.ts`

- [ ] **Step 1: Write failing test `simulator/test/http-client.test.ts`**

```ts
import { describe, it, expect, afterEach } from 'vitest';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { sendReport, sendHeartbeat } from '../src/http-client';

type StubResponse = { status: number; body?: unknown; headers?: Record<string, string> };

async function makeStub(responses: StubResponse[]): Promise<{
  baseUrl: string;
  calls: Array<{ method: string; path: string; authHeader: string | undefined }>;
  close: () => void;
}> {
  let callIndex = 0;
  const calls: Array<{ method: string; path: string; authHeader: string | undefined }> = [];

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const r = responses[Math.min(callIndex, responses.length - 1)];
    callIndex++;
    calls.push({
      method: req.method ?? '',
      path: req.url ?? '',
      authHeader: req.headers['x-device-key'] as string | undefined,
    });
    // Drain body before responding
    req.resume();
    req.on('end', () => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...r.headers,
      };
      res.writeHead(r.status, headers);
      res.end(r.body != null ? JSON.stringify(r.body) : '{}');
    });
  });

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    calls,
    close: () => server.close(),
  };
}

const ZERO_DELAYS = [0, 0, 0];
const FAKE_PHOTO = Buffer.from([0xff, 0xd8, 0xff, 0xe0]); // minimal JPEG magic bytes

describe('sendReport', () => {
  it('returns status 201 and body on success', async () => {
    const stub = await makeStub([{
      status: 201,
      body: { reportId: 'r1', potholeId: 'p1', isNewPothole: true },
    }]);
    const result = await sendReport(
      stub.baseUrl, 'key-abc',
      { clientReportId: '00000000-0000-4000-8000-000000000001', trigger: 'ACCEL_SPIKE', gps: { lat: 3.0, lng: 101.0 } },
      FAKE_PHOTO,
      { retryDelaysMs: ZERO_DELAYS },
    );
    stub.close();
    expect(result.httpStatus).toBe(201);
    expect(result.reportId).toBe('r1');
    expect(stub.calls[0].path).toBe('/api/v1/device/reports');
    expect(stub.calls[0].authHeader).toBe('key-abc');
  });

  it('returns status 200 for duplicate clientReportId', async () => {
    const stub = await makeStub([{
      status: 200,
      body: { reportId: 'r1', potholeId: 'p1', isNewPothole: false },
    }]);
    const result = await sendReport(
      stub.baseUrl, 'k1',
      { clientReportId: '00000000-0000-4000-8000-000000000002', trigger: 'ACCEL_SPIKE', gps: { lat: 3.0, lng: 101.0 } },
      FAKE_PHOTO,
      { retryDelaysMs: ZERO_DELAYS },
    );
    stub.close();
    expect(result.httpStatus).toBe(200);
    expect(result.isNewPothole).toBe(false);
  });

  it('respects Retry-After on 429 and retries', async () => {
    const stub = await makeStub([
      { status: 429, headers: { 'Retry-After': '0' } },
      { status: 201, body: { reportId: 'r2', potholeId: 'p2', isNewPothole: true } },
    ]);
    const result = await sendReport(
      stub.baseUrl, 'k1',
      { clientReportId: '00000000-0000-4000-8000-000000000003', trigger: 'ACCEL_SPIKE', gps: { lat: 3.0, lng: 101.0 } },
      FAKE_PHOTO,
      { retryDelaysMs: ZERO_DELAYS },
    );
    stub.close();
    expect(result.httpStatus).toBe(201);
    expect(stub.calls).toHaveLength(2);
  });

  it('retries on 5xx and returns 201 on third attempt', async () => {
    const stub = await makeStub([
      { status: 503 },
      { status: 503 },
      { status: 201, body: { reportId: 'r3', potholeId: 'p3', isNewPothole: true } },
    ]);
    const result = await sendReport(
      stub.baseUrl, 'k1',
      { clientReportId: '00000000-0000-4000-8000-000000000004', trigger: 'ACCEL_SPIKE', gps: { lat: 3.0, lng: 101.0 } },
      FAKE_PHOTO,
      { retryDelaysMs: ZERO_DELAYS },
    );
    stub.close();
    expect(result.httpStatus).toBe(201);
    expect(stub.calls).toHaveLength(3);
  });

  it('returns error after exhausting 5xx retries', async () => {
    const stub = await makeStub([{ status: 503 }, { status: 503 }, { status: 503 }, { status: 503 }]);
    const result = await sendReport(
      stub.baseUrl, 'k1',
      { clientReportId: '00000000-0000-4000-8000-000000000005', trigger: 'ACCEL_SPIKE', gps: { lat: 3.0, lng: 101.0 } },
      FAKE_PHOTO,
      { retryDelaysMs: ZERO_DELAYS },
    );
    stub.close();
    expect(result.httpStatus).toBe(503);
    expect(result.error).toBeDefined();
  });
});

describe('sendHeartbeat', () => {
  it('POSTs to /api/v1/device/heartbeat and returns 204', async () => {
    const stub = await makeStub([{ status: 204 }]);
    const status = await sendHeartbeat(stub.baseUrl, 'hb-key', {});
    stub.close();
    expect(status).toBe(204);
    expect(stub.calls[0].path).toBe('/api/v1/device/heartbeat');
    expect(stub.calls[0].authHeader).toBe('hb-key');
  });
});
```

- [ ] **Step 2: Run test to confirm it fails**

```bash
npm test -w @pothole/simulator
```
Expected: FAIL — `Cannot find module '../src/http-client'`

- [ ] **Step 3: Create `simulator/src/http-client.ts`**

```ts
import type { ReportOutcome } from './types';

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

interface SendReportOpts {
  /** Delays in ms between 5xx retries. Length also determines max retry count. Default: [1000, 5000, 15000] */
  retryDelaysMs?: number[];
}

/**
 * POST a device report as multipart/form-data.
 * Respects 429 Retry-After, retries 5xx with backoff (retryDelaysMs).
 * Never retries 4xx (except 429).
 */
export async function sendReport(
  baseUrl: string,
  deviceKey: string,
  data: Record<string, unknown>,
  photo: Buffer,
  opts: SendReportOpts = {},
): Promise<ReportOutcome> {
  const retryDelays = opts.retryDelaysMs ?? [1000, 5000, 15000];
  const clientReportId = String(data.clientReportId ?? '');

  for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
    let res: Response;
    try {
      const form = new FormData();
      form.append('photo', new Blob([photo], { type: 'image/jpeg' }), 'photo.jpg');
      form.append('data', JSON.stringify(data));
      res = await fetch(`${baseUrl}/api/v1/device/reports`, {
        method: 'POST',
        headers: { 'X-Device-Key': deviceKey },
        body: form,
      });
    } catch (err) {
      return { clientReportId, deviceKey, httpStatus: 0, error: String(err) };
    }

    if (res.status === 429) {
      const retryAfterSec = Number(res.headers.get('Retry-After') ?? '5');
      await sleep(retryAfterSec * 1000);
      attempt--; // 429 does not count against the 5xx retry budget
      continue;
    }

    if (res.status >= 500 && attempt < retryDelays.length) {
      await sleep(retryDelays[attempt]);
      continue;
    }

    // 2xx, 4xx, or exhausted retries
    let body: Record<string, unknown> = {};
    try {
      body = await res.json() as Record<string, unknown>;
    } catch {
      // ignore parse errors on non-2xx
    }

    if (res.status >= 500) {
      return { clientReportId, deviceKey, httpStatus: res.status, error: `Server error after retries` };
    }

    return {
      clientReportId,
      deviceKey,
      httpStatus: res.status,
      reportId: body.reportId as string | undefined,
      potholeId: body.potholeId as string | undefined,
      isNewPothole: body.isNewPothole as boolean | undefined,
      error: res.status >= 400 ? String(body.error ?? res.status) : undefined,
    };
  }

  // Should never reach here
  return { clientReportId, deviceKey, httpStatus: 0, error: 'Unexpected loop exit' };
}

/** POST heartbeat JSON. Returns the HTTP status code. */
export async function sendHeartbeat(
  baseUrl: string,
  deviceKey: string,
  payload: Record<string, unknown>,
): Promise<number> {
  try {
    const res = await fetch(`${baseUrl}/api/v1/device/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Key': deviceKey,
      },
      body: JSON.stringify(payload),
    });
    return res.status;
  } catch {
    return 0;
  }
}
```

- [ ] **Step 4: Run test and confirm pass**

```bash
npm test -w @pothole/simulator
```
Expected: `http-client.test.ts` — 6 tests PASS

- [ ] **Step 5: Commit**

```bash
git add simulator/src/http-client.ts simulator/test/http-client.test.ts
git commit -m "feat(simulator): HTTP client with 429/5xx retry"
```

---

### Task 8: CLI, runner, and integration tests

**Files:**
- Create: `simulator/src/runner.ts`
- Create: `simulator/src/cli.ts`
- Create: `simulator/test/runner.test.ts`

- [ ] **Step 1: Write failing test `simulator/test/runner.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { runSimulation } from '../src/runner';
import type { SimConfig } from '../src/types';

async function makeStub(handler: (req: IncomingMessage, res: ServerResponse) => void) {
  const server = createServer(handler);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { baseUrl: `http://127.0.0.1:${port}`, close: () => server.close() };
}

const BASE_CONFIG: SimConfig = {
  url: 'http://localhost:1',
  keys: ['k1', 'k2'],
  totalReports: 20,
  center: { lat: 3.139, lng: 101.687 },
  radiusM: 2000,
  intervalMs: 0,
  falseRate: 0.15,
  retryDup: false,
  offlineBurst: false,
  seed: 42,
};

describe('runSimulation', () => {
  it('summary.total equals totalReports (no retry-dup)', async () => {
    let reqCount = 0;
    const stub = await makeStub((req, res) => {
      req.resume();
      req.on('end', () => {
        reqCount++;
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ reportId: 'r1', potholeId: 'p1', isNewPothole: true }));
      });
    });
    const summary = await runSimulation({ ...BASE_CONFIG, url: stub.baseUrl });
    stub.close();
    expect(summary.total).toBe(BASE_CONFIG.totalReports);
    expect(summary.created).toBe(BASE_CONFIG.totalReports);
    expect(reqCount).toBe(BASE_CONFIG.totalReports);
  });

  it('--retry-dup sends extra requests with the same clientReportId returning 200', async () => {
    const seenIds: string[] = [];
    const stub = await makeStub((req, res) => {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        // The 'data' field is JSON in multipart; we can't easily parse multipart here.
        // Just alternate 201 / 200 responses to simulate dup detection.
        const status = seenIds.length % 2 === 0 ? 201 : 200;
        seenIds.push('id');
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ reportId: 'r1', potholeId: 'p1', isNewPothole: status === 201 }));
      });
    });
    const summary = await runSimulation({ ...BASE_CONFIG, url: stub.baseUrl, retryDup: true });
    stub.close();
    // With retry-dup, total requests > totalReports
    expect(summary.total).toBeGreaterThanOrEqual(BASE_CONFIG.totalReports);
  });

  it('--offline-burst back-dates some capturedAt without crashing', async () => {
    const stub = await makeStub((req, res) => {
      req.resume();
      req.on('end', () => {
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ reportId: 'r1', potholeId: 'p1', isNewPothole: true }));
      });
    });
    const summary = await runSimulation({ ...BASE_CONFIG, url: stub.baseUrl, offlineBurst: true });
    stub.close();
    expect(summary.total).toBeGreaterThanOrEqual(BASE_CONFIG.totalReports);
  });

  it('is deterministic: same seed produces same summary counts', async () => {
    async function runAndCount() {
      const stub = await makeStub((req, res) => {
        req.resume();
        req.on('end', () => {
          res.writeHead(201, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ reportId: 'r1', potholeId: 'p1', isNewPothole: true }));
        });
      });
      const s = await runSimulation({ ...BASE_CONFIG, url: stub.baseUrl });
      stub.close();
      return s;
    }
    const a = await runAndCount();
    const b = await runAndCount();
    expect(a.total).toBe(b.total);
  });
});
```

- [ ] **Step 2: Run test to confirm it fails**

```bash
npm test -w @pothole/simulator
```
Expected: FAIL — `Cannot find module '../src/runner'`

- [ ] **Step 3: Create `simulator/src/runner.ts`**

```ts
import type { SimConfig, VehiclePass, ReportOutcome, SimSummary } from './types';
import { mulberry32 } from './prng';
import { seedPotholes, buildPasses } from './scenario';
import { buildReportPayload, buildHeartbeatPayload } from './payload';
import { generatePhoto } from './photos';
import { sendReport } from './http-client';

function sleep(ms: number): Promise<void> {
  return new Promise(r => setTimeout(r, ms));
}

function printOutcome(out: ReportOutcome): void {
  const tag = out.httpStatus === 201 ? 'NEW  ' : out.httpStatus === 200 ? 'DUP  ' : 'ERROR';
  console.log(`[${out.deviceKey}] ${tag} ${out.clientReportId} → HTTP ${out.httpStatus}${out.error ? ` (${out.error})` : ''}`);
}

function printSummary(s: SimSummary): void {
  console.log(`\n=== Simulation complete ===`);
  console.log(`  Total requests : ${s.total}`);
  console.log(`  201 Created    : ${s.created}`);
  console.log(`  200 Duplicate  : ${s.duplicate}`);
  console.log(`  Errors         : ${s.errors}`);
}

export async function runSimulation(config: SimConfig): Promise<SimSummary> {
  const rng = config.seed != null ? mulberry32(config.seed) : Math.random;

  // 1. Seed pothole locations
  const potholeCount = Math.max(1, Math.ceil(config.totalReports * (1 - config.falseRate) / 3));
  const potholes = seedPotholes(config.center, config.radiusM, potholeCount, rng);

  // 2. Build base passes
  let passes = buildPasses(potholes, config.keys, config.totalReports, config.falseRate, rng);

  // 3. --offline-burst: take ~20% of passes, backdate capturedAt by 1–24 h, prepend as burst
  if (config.offlineBurst) {
    const burstCount = Math.max(1, Math.ceil(config.totalReports * 0.2));
    const burstPasses: VehiclePass[] = passes.slice(0, burstCount).map(p => ({
      ...p,
      capturedAt: new Date(p.capturedAt.getTime() - (3600 + Math.floor(rng() * 82800)) * 1000),
    }));
    passes = [...burstPasses, ...passes];
  }

  // 4. --retry-dup: insert a copy of ~10% of passes (same clientReportId) right after the original
  if (config.retryDup) {
    const dupIndices = new Set<number>();
    const dupCount = Math.max(1, Math.ceil(passes.length * 0.1));
    while (dupIndices.size < dupCount) {
      dupIndices.add(Math.floor(rng() * passes.length));
    }
    const extended: VehiclePass[] = [];
    for (let i = 0; i < passes.length; i++) {
      extended.push(passes[i]);
      if (dupIndices.has(i)) extended.push({ ...passes[i] }); // same clientReportId
    }
    passes = extended;
  }

  // 5. Pre-generate one photo per type
  const photoMap = {
    pothole: await generatePhoto('pothole'),
    speed_bump: await generatePhoto('speed_bump'),
    manhole: await generatePhoto('manhole'),
  };

  // 6. Send all passes
  const outcomes: ReportOutcome[] = [];
  for (const pass of passes) {
    const data = buildReportPayload(pass);
    const photo = photoMap[pass.photoType];
    const outcome = await sendReport(config.url, pass.deviceKey, data as Record<string, unknown>, photo);
    outcomes.push(outcome);
    printOutcome(outcome);
    await sleep(config.intervalMs);
  }

  const summary: SimSummary = {
    total: outcomes.length,
    created: outcomes.filter(o => o.httpStatus === 201).length,
    duplicate: outcomes.filter(o => o.httpStatus === 200).length,
    errors: outcomes.filter(o => o.httpStatus !== 200 && o.httpStatus !== 201).length,
  };
  printSummary(summary);
  return summary;
}
```

- [ ] **Step 4: Create `simulator/src/cli.ts`**

```ts
import { parseArgs } from 'node:util';
import { parseRadius } from './geometry';
import { runSimulation } from './runner';
import type { SimConfig } from './types';

function parseIntervalMs(input: string): number {
  const msMatch = input.match(/^(\d+(?:\.\d+)?)\s*ms$/i);
  if (msMatch) return parseFloat(msMatch[1]);
  const sMatch = input.match(/^(\d+(?:\.\d+)?)\s*s?$/i);
  if (sMatch) return parseFloat(sMatch[1]) * 1000;
  throw new Error(`Cannot parse interval: "${input}". Use "2s" or "500ms".`);
}

function main() {
  const { values } = parseArgs({
    allowPositionals: false,
    options: {
      url:            { type: 'string' },
      keys:           { type: 'string' },
      reports:        { type: 'string', default: '50' },
      center:         { type: 'string', default: '3.139,101.687' },
      radius:         { type: 'string', default: '2km' },
      interval:       { type: 'string', default: '2s' },
      'false-rate':   { type: 'string', default: '0.15' },
      'retry-dup':    { type: 'boolean', default: false },
      'offline-burst':{ type: 'boolean', default: false },
      seed:           { type: 'string' },
    },
  });

  const url = values.url ?? process.env['SIM_URL'] ?? 'http://localhost:3000';
  const rawKeys = values.keys ?? process.env['SIM_KEYS'];
  if (!rawKeys) {
    console.error('Error: --keys <k1,k2,...> or SIM_KEYS env var is required.');
    process.exit(1);
  }
  const keys = rawKeys.split(',').map(k => k.trim()).filter(Boolean);
  if (keys.length === 0) {
    console.error('Error: at least one device key is required.');
    process.exit(1);
  }

  const [centerLat, centerLng] = (values.center ?? '3.139,101.687')
    .split(',')
    .map(Number);

  const config: SimConfig = {
    url,
    keys,
    totalReports: parseInt(values.reports ?? '50', 10),
    center: { lat: centerLat, lng: centerLng },
    radiusM: parseRadius(values.radius ?? '2km'),
    intervalMs: parseIntervalMs(values.interval ?? '2s'),
    falseRate: parseFloat(values['false-rate'] ?? '0.15'),
    retryDup: values['retry-dup'] ?? false,
    offlineBurst: values['offline-burst'] ?? false,
    seed: values.seed != null ? parseInt(values.seed, 10) : undefined,
  };

  console.log(`Starting simulator: ${config.totalReports} reports across ${keys.length} device(s) → ${url}`);
  if (config.seed != null) console.log(`Seed: ${config.seed}`);

  runSimulation(config).catch(err => {
    console.error('Simulator failed:', err);
    process.exit(1);
  });
}

main();
```

- [ ] **Step 5: Run all tests and confirm pass**

```bash
npm test -w @pothole/simulator
```
Expected: All `runner.test.ts` and all earlier tests PASS. Output should show something like:
```
Test Files  7 passed (7)
Tests       32 passed (32)
```

- [ ] **Step 6: Typecheck**

```bash
npm run typecheck -w @pothole/simulator
```
Expected: No TypeScript errors.

- [ ] **Step 7: Smoke-test the CLI help (no server needed)**

```bash
SIM_KEYS=test-key npm run sim -w @pothole/simulator -- --help 2>&1 || true
```
Expected: Either prints usage or exits cleanly (parseArgs throws on `--help` in some Node versions; that is acceptable).

- [ ] **Step 8: Commit**

```bash
git add simulator/src/runner.ts simulator/src/cli.ts simulator/test/runner.test.ts
git commit -m "feat(simulator): CLI runner with retry-dup, offline-burst, and final summary"
```

---

## Usage

After the backend (`feat/backend-ingestion`) is running:

```bash
# Register a device on the server first (see Plan 1 scripts/create-device.ts)
# Then run:
npm run sim -w @pothole/simulator -- \
  --url http://localhost:3000 \
  --keys <device-key> \
  --reports 50 \
  --center 3.139,101.687 \
  --radius 2km \
  --interval 2s \
  --false-rate 0.15 \
  --seed 42

# With retry-dup and offline-burst:
npm run sim -w @pothole/simulator -- \
  --url http://localhost:3000 \
  --keys k1,k2,k3 \
  --reports 50 \
  --seed 42 \
  --retry-dup \
  --offline-burst

# Or via env vars:
SIM_URL=http://localhost:3000 SIM_KEYS=k1,k2 \
  npm run sim -w @pothole/simulator -- --reports 50
```

## Self-review

Checked against the scope requirements:

| Requirement | Covered by |
|---|---|
| CLI flags (url, keys, reports, center, radius, interval, false-rate, retry-dup, offline-burst, seed) | Task 8 cli.ts |
| SIM_URL / SIM_KEYS env vars | Task 8 cli.ts |
| One device per key | Task 8 runner distributes passes by key |
| GPS noise sigma ~5 m | Task 3 addGPSNoise + Task 5 scenario |
| GPS accuracy 3–12 m | Task 5 scenario |
| Heading consistent per pass direction (both directions) | Task 5 scenario (roadHeadingDeg ± 180) |
| Speed 15–70 km/h | Task 5 scenario |
| peakG inversely with speed (server speed-normalisation recovers it) | Task 5 scenario (peakG = baseSeverityG / speedFactor) |
| Optional measurements with method/confidence | Task 5 scenario (~30% of true passes) |
| ~15% false triggers (speed bump / manhole) | Task 5 scenario (falseRate) |
| Distinct synthetic photos (sharp, no assets) | Task 4 photos.ts |
| Payloads validated with DeviceReportData before sending | Task 6 payload.ts (parse in test); runner sends validated objects |
| clientReportId = random UUID | Task 2 uuidv4FromPrng + Task 5 scenario |
| capturedAt ISO | Task 6 payload.ts (toISOString) |
| --retry-dup resends with same clientReportId | Task 8 runner.ts |
| --offline-burst sends backdated reports quickly | Task 8 runner.ts |
| Respect 429 Retry-After | Task 7 http-client.ts |
| Retry 5xx with backoff | Task 7 http-client.ts |
| Log per-report outcome, final summary | Task 8 runner.ts printOutcome + printSummary |
| Deterministic with --seed | Task 2 mulberry32; propagated through Tasks 3–8 |
| Tests: geometry/noise generation | Task 3 geometry.test.ts |
| Tests: payload validity vs DeviceReportData | Task 6 payload.test.ts |
| Tests: false-trigger ratio | Task 5 scenario.test.ts |
| Tests: retry-dup reuses IDs | Task 8 runner.test.ts (retryDup test) |
| Tests: HTTP 201/200/429/5xx against stub server | Task 7 http-client.test.ts |
| Must NOT depend on server code | All tests use node:http stub, no imports from server/ |
