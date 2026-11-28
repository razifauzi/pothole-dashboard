# Plan 1 — Backend Foundation & Device Ingestion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A running Node/Express API that accepts ESP Mosaico pothole reports (photo + sensor JSON), validates and stores them, computes severity and priority, and groups duplicate reports into pothole tickets in Postgres/PostGIS.

**Architecture:** npm-workspaces monorepo. `shared/` holds Zod schemas used by server (and later web/simulator). `server/` is Express 5 + Prisma 6 on PostgreSQL 16 + PostGIS. Pure domain logic (severity, priority, geo) is unit-tested; HTTP + DB behaviour is integration-tested against a real PostGIS database in Docker. Grouping runs in a single transaction guarded by PostgreSQL advisory locks so concurrent reports can't create twin potholes.

**Tech Stack:** Node 22, TypeScript 5, Express 5, Prisma 6 (+ raw SQL for PostGIS), Zod 4, multer 2, sharp, express-rate-limit, helmet, pino, Vitest, Supertest, Docker (postgis/postgis:16-3.4).

**Spec:** `docs/superpowers/specs/2026-11-28-pothole-portal-design.md` (sections 3, 4.1–4.3, 5, 9, 10).

**Follow-up plans (not in this plan):** 2 AI verification · 3 Portal API (auth, tickets, transitions, admin CRUD, SSE) · 4 Simulator · 5 Web portal · 6 Dokploy deployment.

**Conventions**
- Run all commands from the repo root in **Git Bash** unless a step says `cd server`. (PowerShell's `>` writes UTF-16 and will corrupt the migration file in Task 7.)
- TypeScript uses `moduleResolution: "Bundler"`; imports have **no** file extensions. Code runs through `tsx` (runtime) and `vitest` (tests); `tsc` is used for type-checking only.
- Docker Desktop must be running.

---

## File Structure

```
package.json                     workspaces root, shared dev tools
tsconfig.base.json               shared TS options
.gitignore
docker-compose.dev.yml           local PostGIS on port 5433
docker/initdb/01-create-test-db.sql
README.md
shared/
  package.json
  tsconfig.json
  src/index.ts
  src/device-report.ts           Zod: DeviceReportData, HeartbeatData
  src/device-report.test.ts
server/
  package.json
  tsconfig.json
  vitest.config.ts
  .env.example
  prisma/schema.prisma
  prisma/migrations/migration_lock.toml
  prisma/migrations/20261128000000_init/migration.sql
  scripts/create-device.ts       CLI: register device, print key once
  src/index.ts                   process entry: listen + shutdown
  src/config/env.ts              env parsing
  src/config/scoring.ts          severity/priority/grouping constants
  src/domain/severity.ts (+ .test.ts)
  src/domain/priority.ts (+ .test.ts)
  src/domain/geo.ts      (+ .test.ts)
  src/lib/errors.ts              AppError, validationError, zodFields
  src/lib/logger.ts
  src/lib/device-key.ts  (+ .test.ts)
  src/storage/photos.ts  (+ .test.ts)
  src/ingest/grouping.ts         placeReport (transactional grouping)
  src/ingest/ingest-report.ts    dedupe → photo → severity → placeReport
  src/http/app.ts                createApp(deps)
  src/http/error-handler.ts
  src/http/device-auth.ts
  src/http/routes/health.ts
  src/http/routes/device.ts
  test/global-setup.ts           migrate test DB
  test/setup.ts                  reset DB before each test
  test/test-env.ts
  test/helpers/db.ts
  test/helpers/app.ts
  test/helpers/reports.ts
  test/integration/schema.test.ts
  test/integration/health.test.ts
  test/integration/device-auth.test.ts
  test/integration/report-validation.test.ts
  test/integration/report-ingest.test.ts
  test/integration/grouping.test.ts
  test/integration/zones.test.ts
```

---

### Task 1: Monorepo scaffold and local database

**Files:**
- Create: `package.json`, `tsconfig.base.json`, `.gitignore`, `docker-compose.dev.yml`, `docker/initdb/01-create-test-db.sql`

- [ ] **Step 1: Create root `package.json`**

```json
{
  "name": "pothole-dashboard",
  "private": true,
  "type": "module",
  "workspaces": ["shared", "server"],
  "engines": { "node": ">=22" },
  "scripts": {
    "db:up": "docker compose -f docker-compose.dev.yml up -d --wait",
    "db:down": "docker compose -f docker-compose.dev.yml down",
    "test": "npm run test --workspaces --if-present",
    "typecheck": "npm run typecheck --workspaces --if-present"
  }
}
```

- [ ] **Step 2: Create `tsconfig.base.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2022"],
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "isolatedModules": true
  }
}
```

- [ ] **Step 3: Create `.gitignore`**

```
node_modules/
dist/
.env
data/
coverage/
playwright-report/
test-results/
```

- [ ] **Step 4: Create `docker-compose.dev.yml`**

Note: mount the init SQL as a single file. Mounting the whole directory would hide the image's own PostGIS init script.

```yaml
services:
  db:
    image: postgis/postgis:16-3.4
    environment:
      POSTGRES_USER: pothole
      POSTGRES_PASSWORD: pothole
      POSTGRES_DB: pothole
    ports:
      - "5433:5432"
    volumes:
      - pgdata-dev:/var/lib/postgresql/data
      - ./docker/initdb/01-create-test-db.sql:/docker-entrypoint-initdb.d/01-create-test-db.sql:ro
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U pothole -d pothole"]
      interval: 5s
      retries: 20

volumes:
  pgdata-dev:
```

- [ ] **Step 5: Create `docker/initdb/01-create-test-db.sql`**

```sql
CREATE DATABASE pothole_test;
```

- [ ] **Step 6: Start the database and verify both databases exist**

Run: `npm run db:up && docker compose -f docker-compose.dev.yml exec db psql -U pothole -lqt | cut -d '|' -f1`
Expected: output includes `pothole` and `pothole_test`.

- [ ] **Step 7: Install shared dev tooling at the root**

Run: `npm install -D typescript@5 vitest`
Expected: `package-lock.json` and `node_modules/` created, no errors.

- [ ] **Step 8: Commit**

```bash
git add package.json package-lock.json tsconfig.base.json .gitignore docker-compose.dev.yml docker/
git commit -m "chore: scaffold monorepo and local PostGIS database"
```

---

### Task 2: Shared device report schema

**Files:**
- Create: `shared/package.json`, `shared/tsconfig.json`, `shared/src/index.ts`, `shared/src/device-report.ts`
- Test: `shared/src/device-report.test.ts`

- [ ] **Step 1: Create `shared/package.json`**

```json
{
  "name": "@pothole/shared",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": { ".": "./src/index.ts" },
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc -p ."
  }
}
```

- [ ] **Step 2: Create `shared/tsconfig.json`**

```json
{
  "extends": "../tsconfig.base.json",
  "include": ["src"]
}
```

- [ ] **Step 3: Install zod in shared**

Run: `npm install -w shared zod@4`
Expected: `shared/package.json` now lists `"zod": "^4..."` under dependencies.

- [ ] **Step 4: Write the failing test `shared/src/device-report.test.ts`**

```ts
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
```

- [ ] **Step 5: Run test to verify it fails**

Run: `npm test -w shared`
Expected: FAIL — cannot resolve `./device-report`.

- [ ] **Step 6: Implement `shared/src/device-report.ts`**

```ts
import { z } from "zod";

export const TriggerType = z.enum(["ACCEL_SPIKE", "MANUAL", "VISION"]);
export const MeasurementMethod = z.enum(["ULTRASONIC", "TOF", "VISION", "ACCEL_ESTIMATE", "MANUAL"]);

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
```

- [ ] **Step 7: Create `shared/src/index.ts`**

```ts
export * from "./device-report";
```

- [ ] **Step 8: Run tests and type-check**

Run: `npm test -w shared && npm run typecheck -w shared`
Expected: 7 tests PASS; tsc exits 0.

- [ ] **Step 9: Commit**

```bash
git add shared package.json package-lock.json
git commit -m "feat(shared): add device report and heartbeat schemas"
```

---

### Task 3: Server scaffold and scoring config

**Files:**
- Create: `server/package.json`, `server/tsconfig.json`, `server/vitest.config.ts`, `server/.env.example`, `server/src/config/scoring.ts`, `server/src/config/env.ts`

- [ ] **Step 1: Create `server/package.json`**

```json
{
  "name": "@pothole/server",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch --env-file=.env src/index.ts",
    "start": "prisma migrate deploy && tsx src/index.ts",
    "test": "vitest run",
    "typecheck": "tsc -p .",
    "device:create": "tsx --env-file=.env scripts/create-device.ts"
  },
  "dependencies": {
    "@pothole/shared": "*"
  }
}
```

- [ ] **Step 2: Install server runtime and dev dependencies**

Run:
```bash
npm install -w server zod@4 tsx pino
npm install -w server -D @types/node@22
```
Expected: no errors; `@pothole/shared` linked (check `ls node_modules/@pothole` shows `shared`).

- [ ] **Step 3: Create `server/tsconfig.json`**

```json
{
  "extends": "../tsconfig.base.json",
  "compilerOptions": { "types": ["node"] },
  "include": ["src", "test", "scripts", "vitest.config.ts"]
}
```

- [ ] **Step 4: Create `server/vitest.config.ts`** (DB setup is added in Task 7)

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    env: { LOG_LEVEL: "silent" },
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
```

- [ ] **Step 5: Create `server/.env.example` and copy it to `server/.env`**

```
DATABASE_URL=postgresql://pothole:pothole@localhost:5433/pothole
PORT=3000
PHOTO_DIR=./data/photos
LOG_LEVEL=info
DEVICE_RATE_LIMIT_PER_MIN=60
```

Run: `cp server/.env.example server/.env`

- [ ] **Step 6: Create `server/src/config/scoring.ts`**

```ts
export const scoring = {
  severity: {
    referenceSpeedKmh: 30,
    minFactor: 0.5,
    maxFactor: 2,
    thresholds: { medium: 1.5, high: 2.5, critical: 3.5 },
  },
  priority: {
    weights: { severity: 40, reports: 20, area: 15, age: 15, ai: 10 },
    reportsSaturation: 10,
    areaSaturationCm2: 2000,
    ageSaturationDays: 30,
  },
} as const;

export const grouping = {
  radiusM: 10,
  maxHeadingDiffDeg: 45,
  maxAccuracyM: 25,
  recurringWindowDays: 90,
  lockCellM: 20,
} as const;
```

- [ ] **Step 7: Create `server/src/config/env.ts`**

```ts
import { z } from "zod";

const Env = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().default(3000),
  PHOTO_DIR: z.string().default("./data/photos"),
  LOG_LEVEL: z.string().default("info"),
  DEVICE_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(60),
});

export type Env = z.infer<typeof Env>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return Env.parse(source);
}
```

- [ ] **Step 8: Type-check**

Run: `npm run typecheck -w server`
Expected: exits 0.

- [ ] **Step 9: Commit**

```bash
git add server package.json package-lock.json
git commit -m "chore(server): scaffold server workspace with scoring and env config"
```

---

### Task 4: Severity calculation

**Files:**
- Create: `server/src/domain/severity.ts`
- Test: `server/src/domain/severity.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import { computeSeverity, levelFor, maxSeverity, speedFactor } from "./severity";

describe("speedFactor", () => {
  it("is 1 when speed is unknown", () => {
    expect(speedFactor(undefined)).toBe(1);
    expect(speedFactor(null)).toBe(1);
  });
  it("normalises to the 30 km/h reference", () => {
    expect(speedFactor(30)).toBe(1);
    expect(speedFactor(60)).toBe(0.5);
    expect(speedFactor(20)).toBe(1.5);
  });
  it("clamps between 0.5 and 2", () => {
    expect(speedFactor(120)).toBe(0.5);
    expect(speedFactor(5)).toBe(2);
    expect(speedFactor(0)).toBe(2);
  });
});

describe("levelFor", () => {
  it("maps score boundaries to levels", () => {
    expect(levelFor(1.49)).toBe("LOW");
    expect(levelFor(1.5)).toBe("MEDIUM");
    expect(levelFor(2.5)).toBe("HIGH");
    expect(levelFor(3.5)).toBe("CRITICAL");
  });
});

describe("computeSeverity", () => {
  it("adjusts peak g by speed", () => {
    expect(computeSeverity(2.7, 30)).toEqual({ score: 2.7, level: "HIGH" });
    expect(computeSeverity(2.7, 60)).toEqual({ score: 1.35, level: "LOW" });
    expect(computeSeverity(2.7, 15)).toEqual({ score: 5.4, level: "CRITICAL" });
  });
  it("returns LOW with score 0 when peak g is missing", () => {
    expect(computeSeverity(undefined, 30)).toEqual({ score: 0, level: "LOW" });
  });
});

describe("maxSeverity", () => {
  it("returns the more severe level", () => {
    expect(maxSeverity("LOW", "HIGH")).toBe("HIGH");
    expect(maxSeverity("CRITICAL", "MEDIUM")).toBe("CRITICAL");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w server -- src/domain/severity.test.ts`
Expected: FAIL — cannot resolve `./severity`.

- [ ] **Step 3: Implement `server/src/domain/severity.ts`**

```ts
import { scoring } from "../config/scoring";

export type SeverityLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

const RANK: Record<SeverityLevel, number> = { LOW: 0, MEDIUM: 1, HIGH: 2, CRITICAL: 3 };

const round2 = (n: number) => Math.round(n * 100) / 100;

export function speedFactor(speedKmh: number | null | undefined): number {
  if (speedKmh == null) return 1;
  const { referenceSpeedKmh, minFactor, maxFactor } = scoring.severity;
  const raw = referenceSpeedKmh / Math.max(speedKmh, 1);
  return Math.min(Math.max(raw, minFactor), maxFactor);
}

export function levelFor(score: number): SeverityLevel {
  const t = scoring.severity.thresholds;
  if (score < t.medium) return "LOW";
  if (score < t.high) return "MEDIUM";
  if (score < t.critical) return "HIGH";
  return "CRITICAL";
}

export function computeSeverity(
  peakG: number | null | undefined,
  speedKmh: number | null | undefined,
): { score: number; level: SeverityLevel } {
  if (peakG == null) return { score: 0, level: "LOW" };
  const score = round2(peakG * speedFactor(speedKmh));
  return { score, level: levelFor(score) };
}

export function maxSeverity(a: SeverityLevel, b: SeverityLevel): SeverityLevel {
  return RANK[a] >= RANK[b] ? a : b;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -w server -- src/domain/severity.test.ts`
Expected: PASS (7 tests).

- [ ] **Step 5: Commit**

```bash
git add server/src/domain/severity.ts server/src/domain/severity.test.ts
git commit -m "feat(server): add speed-normalised severity calculation"
```

---

### Task 5: Priority score

**Files:**
- Create: `server/src/domain/priority.ts`
- Test: `server/src/domain/priority.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import { computePriority } from "./priority";

const now = new Date("2026-11-28T00:00:00Z");
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);

describe("computePriority", () => {
  it("scores a fresh low-severity single report", () => {
    // 40*0.25 + 20*log2(2)/log2(11) + 0 + 0 + 10*0.5 = 10 + 5.78 + 5 = 20.8
    expect(
      computePriority({ severityLevel: "LOW", reportCount: 1, areaCm2: null, firstReportedAt: now, aiVerdict: "PENDING", now }),
    ).toBe(20.8);
  });

  it("reaches 100 when every factor is saturated", () => {
    expect(
      computePriority({
        severityLevel: "CRITICAL",
        reportCount: 10,
        areaCm2: 5000,
        firstReportedAt: daysAgo(45),
        aiVerdict: "CONFIRMED",
        now,
      }),
    ).toBe(100);
  });

  it("caps the report-count contribution at the saturation point", () => {
    const base = { severityLevel: "HIGH" as const, areaCm2: 100, firstReportedAt: now, aiVerdict: "PENDING" as const, now };
    expect(computePriority({ ...base, reportCount: 50 })).toBe(computePriority({ ...base, reportCount: 10 }));
  });

  it("ranks AI-confirmed 10 points above suspected false", () => {
    const base = { severityLevel: "MEDIUM" as const, reportCount: 3, areaCm2: 500, firstReportedAt: daysAgo(3), now };
    const confirmed = computePriority({ ...base, aiVerdict: "CONFIRMED" });
    const suspected = computePriority({ ...base, aiVerdict: "SUSPECTED_FALSE" });
    expect(Math.round((confirmed - suspected) * 10) / 10).toBe(10);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w server -- src/domain/priority.test.ts`
Expected: FAIL — cannot resolve `./priority`.

- [ ] **Step 3: Implement `server/src/domain/priority.ts`**

```ts
import { scoring } from "../config/scoring";
import type { SeverityLevel } from "./severity";

export type AiVerdict = "PENDING" | "CONFIRMED" | "SUSPECTED_FALSE" | "NEEDS_REVIEW" | "UNAVAILABLE";

export interface PriorityInput {
  severityLevel: SeverityLevel;
  reportCount: number;
  areaCm2: number | null;
  firstReportedAt: Date;
  aiVerdict: AiVerdict;
  now?: Date;
}

const SEVERITY_VALUE: Record<SeverityLevel, number> = { LOW: 0.25, MEDIUM: 0.5, HIGH: 0.75, CRITICAL: 1 };
const AI_VALUE: Record<AiVerdict, number> = {
  CONFIRMED: 1,
  SUSPECTED_FALSE: 0,
  PENDING: 0.5,
  NEEDS_REVIEW: 0.5,
  UNAVAILABLE: 0.5,
};

export function computePriority(input: PriorityInput): number {
  const p = scoring.priority;
  const w = p.weights;
  const now = input.now ?? new Date();

  const reports = Math.min(Math.log2(1 + input.reportCount) / Math.log2(1 + p.reportsSaturation), 1);
  const area = Math.min((input.areaCm2 ?? 0) / p.areaSaturationCm2, 1);
  const daysOpen = Math.max(0, (now.getTime() - input.firstReportedAt.getTime()) / 86_400_000);
  const age = Math.min(daysOpen / p.ageSaturationDays, 1);

  const score =
    w.severity * SEVERITY_VALUE[input.severityLevel] +
    w.reports * reports +
    w.area * area +
    w.age * age +
    w.ai * AI_VALUE[input.aiVerdict];

  return Math.round(score * 10) / 10;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -w server -- src/domain/priority.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add server/src/domain/priority.ts server/src/domain/priority.test.ts
git commit -m "feat(server): add pothole priority score"
```

---

### Task 6: Geo helpers (heading difference, lock cells)

**Files:**
- Create: `server/src/domain/geo.ts`
- Test: `server/src/domain/geo.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import { headingDiff, neighbourhoodCells, offsetMeters } from "./geo";

describe("headingDiff", () => {
  it("returns the smallest angle between headings", () => {
    expect(headingDiff(90, 100)).toBe(10);
    expect(headingDiff(350, 10)).toBe(20);
    expect(headingDiff(92, 272)).toBe(180);
    expect(headingDiff(0, 0)).toBe(0);
  });
});

describe("neighbourhoodCells", () => {
  it("returns 9 cells sorted lexicographically", () => {
    const cells = neighbourhoodCells(3.139, 101.6869, 20);
    expect(cells).toHaveLength(9);
    const sorted = [...cells].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    expect(cells).toEqual(sorted);
  });

  it("always shares at least one cell for points 10 m apart", () => {
    const key = (c: [number, number]) => `${c[0]}:${c[1]}`;
    for (let n = 0; n < 20; n += 1.7) {
      for (let e = 0; e < 20; e += 1.3) {
        const a = offsetMeters(3.139, 101.6869, n, e);
        for (const [dn, de] of [[10, 0], [0, 10], [7, 7], [-7, 7]]) {
          const b = offsetMeters(a.lat, a.lng, dn, de);
          const setA = new Set(neighbourhoodCells(a.lat, a.lng, 20).map(key));
          const shared = neighbourhoodCells(b.lat, b.lng, 20).some((c) => setA.has(key(c)));
          expect(shared).toBe(true);
        }
      }
    }
  });
});

describe("offsetMeters", () => {
  it("moves roughly the requested distance north", () => {
    const p = offsetMeters(3.139, 101.6869, 111.32, 0);
    expect(p.lat).toBeCloseTo(3.14, 5);
    expect(p.lng).toBe(101.6869);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w server -- src/domain/geo.test.ts`
Expected: FAIL — cannot resolve `./geo`.

- [ ] **Step 3: Implement `server/src/domain/geo.ts`**

```ts
const METERS_PER_DEGREE = 111_320;

export function headingDiff(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

export function offsetMeters(lat: number, lng: number, northM: number, eastM: number): { lat: number; lng: number } {
  return {
    lat: lat + northM / METERS_PER_DEGREE,
    lng: lng + eastM / (METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180)),
  };
}

function cellIndex(lat: number, lng: number, cellM: number): [number, number] {
  return [
    Math.floor((lat * METERS_PER_DEGREE) / cellM),
    Math.floor((lng * METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180)) / cellM),
  ];
}

/**
 * The 3x3 block of grid cells around a point, sorted lexicographically.
 * Two points closer than cellM always share at least one cell, so locking
 * every cell (in this sorted order) serialises nearby writers without deadlock.
 */
export function neighbourhoodCells(lat: number, lng: number, cellM: number): [number, number][] {
  const [a, b] = cellIndex(lat, lng, cellM);
  const cells: [number, number][] = [];
  for (let da = -1; da <= 1; da++) {
    for (let db = -1; db <= 1; db++) cells.push([a + da, b + db]);
  }
  return cells;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -w server -- src/domain/geo.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add server/src/domain/geo.ts server/src/domain/geo.test.ts
git commit -m "feat(server): add heading and lock-cell geo helpers"
```

---

### Task 7: Database schema, migration and test DB harness

**Files:**
- Create: `server/prisma/schema.prisma`, `server/prisma/migrations/migration_lock.toml`, `server/prisma/migrations/20261128000000_init/migration.sql` (generated), `server/test/test-env.ts`, `server/test/global-setup.ts`, `server/test/setup.ts`, `server/test/helpers/db.ts`
- Modify: `server/vitest.config.ts`, `server/package.json` (add postinstall)
- Test: `server/test/integration/schema.test.ts`

- [ ] **Step 1: Install Prisma 6**

Run:
```bash
npm install -w server @prisma/client@6
npm install -w server -D prisma@6
```

- [ ] **Step 2: Create `server/prisma/schema.prisma`**

```prisma
generator client {
  provider        = "prisma-client-js"
  previewFeatures = ["postgresqlExtensions"]
}

datasource db {
  provider   = "postgresql"
  url        = env("DATABASE_URL")
  extensions = [postgis]
}

enum Role {
  ADMIN
  CREW
}

enum PotholeStatus {
  NEW
  VERIFIED
  ASSIGNED
  IN_REPAIR
  FIXED
  REJECTED
}

enum RejectionReason {
  SPEED_BUMP
  MANHOLE
  DUPLICATE
  NOT_POTHOLE
  OTHER
}

enum SeverityLevel {
  LOW
  MEDIUM
  HIGH
  CRITICAL
}

enum AiVerdict {
  PENDING
  CONFIRMED
  SUSPECTED_FALSE
  NEEDS_REVIEW
  UNAVAILABLE
}

enum TriggerType {
  ACCEL_SPIKE
  MANUAL
  VISION
}

enum MeasurementMethod {
  ULTRASONIC
  TOF
  VISION
  ACCEL_ESTIMATE
  MANUAL
}

enum ActorType {
  USER
  DEVICE
  SYSTEM
  AI
}

enum AuditAction {
  CREATED
  REPORT_ADDED
  STATUS_CHANGED
  ASSIGNED
  UNASSIGNED
  NOTE_ADDED
  AI_ANALYZED
  REOPENED
}

model User {
  id                 String       @id @default(uuid())
  name               String
  email              String       @unique
  passwordHash       String
  role               Role
  zoneId             String?
  zone               Zone?        @relation(fields: [zoneId], references: [id])
  active             Boolean      @default(true)
  assignedPotholes   Pothole[]
  createdIgnoreZones IgnoreZone[]
  createdAt          DateTime     @default(now())
  updatedAt          DateTime     @updatedAt
}

model Zone {
  id        String                               @id @default(uuid())
  name      String
  boundary  Unsupported("geometry(Polygon,4326)")
  users     User[]
  potholes  Pothole[]
  createdAt DateTime                             @default(now())
  updatedAt DateTime                             @updatedAt
}

model IgnoreZone {
  id          String                               @id @default(uuid())
  label       String
  area        Unsupported("geometry(Polygon,4326)")
  createdById String?
  createdBy   User?                                @relation(fields: [createdById], references: [id])
  createdAt   DateTime                             @default(now())
  updatedAt   DateTime                             @updatedAt
}

model Device {
  id              String    @id @default(uuid())
  name            String
  apiKeyHash      String    @unique
  firmwareVersion String?
  lastSeenAt      DateTime?
  batteryPct      Float?
  active          Boolean   @default(true)
  reports         Report[]
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt
}

model Pothole {
  id                    String           @id @default(uuid())
  lat                   Float
  lng                   Float
  zoneId                String?
  zone                  Zone?            @relation(fields: [zoneId], references: [id])
  address               String?
  status                PotholeStatus    @default(NEW)
  rejectionReason       RejectionReason?
  severityLevel         SeverityLevel    @default(LOW)
  headingDeg            Float?
  lengthCm              Float?
  widthCm               Float?
  depthCm               Float?
  areaCm2               Float?
  measurementConfidence Float?
  reportCount           Int              @default(0)
  priorityScore         Float            @default(0)
  aiVerdict             AiVerdict        @default(PENDING)
  assignedToId          String?
  assignedTo            User?            @relation(fields: [assignedToId], references: [id])
  previousPotholeId     String?
  previousPothole       Pothole?         @relation("Recurrence", fields: [previousPotholeId], references: [id])
  recurrences           Pothole[]        @relation("Recurrence")
  isRecurring           Boolean          @default(false)
  firstReportedAt       DateTime
  lastReportedAt        DateTime
  verifiedAt            DateTime?
  assignedAt            DateTime?
  fixedAt               DateTime?
  reports               Report[]
  auditEvents           AuditEvent[]
  createdAt             DateTime         @default(now())
  updatedAt             DateTime         @updatedAt

  @@index([status])
  @@index([priorityScore])
}

model Report {
  id                    String             @id @default(uuid())
  clientReportId        String
  deviceId              String
  device                Device             @relation(fields: [deviceId], references: [id])
  potholeId             String?
  pothole               Pothole?           @relation(fields: [potholeId], references: [id])
  capturedAt            DateTime
  receivedAt            DateTime           @default(now())
  lat                   Float
  lng                   Float
  gpsAccuracyM          Float?
  headingDeg            Float?
  speedKmh              Float?
  lowConfidenceLocation Boolean            @default(false)
  trigger               TriggerType
  peakG                 Float?
  severityScore         Float
  severityLevel         SeverityLevel
  lengthCm              Float?
  widthCm               Float?
  depthCm               Float?
  areaCm2               Float?
  measurementMethod     MeasurementMethod?
  measurementConfidence Float?
  photoPath             String
  thumbPath             String
  suppressed            Boolean            @default(false)
  createdAt             DateTime           @default(now())

  @@unique([deviceId, clientReportId])
  @@index([potholeId])
}

model AuditEvent {
  id        String      @id @default(uuid())
  potholeId String
  pothole   Pothole     @relation(fields: [potholeId], references: [id], onDelete: Cascade)
  actorType ActorType
  actorId   String?
  action    AuditAction
  oldValue  Json?
  newValue  Json?
  createdAt DateTime    @default(now())

  @@index([potholeId, createdAt])
}
```

- [ ] **Step 3: Generate the initial migration SQL (no DB needed)**

Run (Git Bash):
```bash
cd server
mkdir -p prisma/migrations/20261128000000_init
npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script > prisma/migrations/20261128000000_init/migration.sql
printf '# Please do not edit this file manually\n# It should be added in your version-control system (e.g., Git)\nprovider = "postgresql"\n' > prisma/migrations/migration_lock.toml
head -n 5 prisma/migrations/20261128000000_init/migration.sql
cd ..
```
Expected: the head output contains `CREATE EXTENSION IF NOT EXISTS "postgis";`. **If it does not**, insert that line as the first line of `migration.sql`. Also run `grep -n "spatial_ref_sys" server/prisma/migrations/20261128000000_init/migration.sql` — expected: no output (if any `DROP TABLE "spatial_ref_sys"` appears, delete that statement).

- [ ] **Step 4: Generate the client and add a postinstall hook**

Add to `server/package.json` → `"scripts"`:
```json
"postinstall": "prisma generate",
"db:migrate": "prisma migrate deploy"
```
Run: `npm run postinstall -w server`
Expected: `✔ Generated Prisma Client`.

- [ ] **Step 5: Apply the migration to the dev database**

Run: `npm run db:migrate -w server`
Expected: `All migrations have been successfully applied.`

- [ ] **Step 6: Create `server/test/test-env.ts`**

```ts
export const TEST_DATABASE_URL = "postgresql://pothole:pothole@localhost:5433/pothole_test";
```

- [ ] **Step 7: Create `server/test/global-setup.ts`**

```ts
import { execSync } from "node:child_process";
import { TEST_DATABASE_URL } from "./test-env";

export default function setup() {
  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
  });
}
```

- [ ] **Step 8: Create `server/test/helpers/db.ts`**

```ts
import { PrismaClient } from "@prisma/client";

export const prisma = new PrismaClient();

export async function resetDb() {
  await prisma.$executeRawUnsafe(
    `TRUNCATE "AuditEvent", "Report", "Pothole", "Device", "IgnoreZone", "Zone", "User" CASCADE`,
  );
}
```

- [ ] **Step 9: Create `server/test/setup.ts`**

```ts
import { afterAll, beforeEach } from "vitest";
import { prisma, resetDb } from "./helpers/db";

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await prisma.$disconnect();
});
```

- [ ] **Step 10: Replace `server/vitest.config.ts`**

```ts
import { defineConfig } from "vitest/config";
import { TEST_DATABASE_URL } from "./test/test-env";

export default defineConfig({
  test: {
    env: { DATABASE_URL: TEST_DATABASE_URL, LOG_LEVEL: "silent" },
    globalSetup: ["./test/global-setup.ts"],
    setupFiles: ["./test/setup.ts"],
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
```

- [ ] **Step 11: Write the schema test `server/test/integration/schema.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { prisma } from "../helpers/db";

describe("database schema", () => {
  it("has PostGIS available", async () => {
    const rows = await prisma.$queryRaw<{ v: string }[]>`SELECT PostGIS_Version() AS v`;
    expect(rows[0].v).toMatch(/^3\./);
  });

  it("enforces unique clientReportId per device", async () => {
    const device = await prisma.device.create({ data: { name: "d", apiKeyHash: "h1" } });
    const data = {
      clientReportId: "same",
      deviceId: device.id,
      capturedAt: new Date(),
      lat: 3.1,
      lng: 101.6,
      trigger: "ACCEL_SPIKE" as const,
      severityScore: 1,
      severityLevel: "LOW" as const,
      photoPath: "a.jpg",
      thumbPath: "a_thumb.jpg",
    };
    await prisma.report.create({ data });
    await expect(prisma.report.create({ data })).rejects.toMatchObject({ code: "P2002" });
  });
});
```

- [ ] **Step 12: Run all server tests**

Run: `npm test -w server`
Expected: migration applies to `pothole_test`; schema tests + domain tests PASS.

- [ ] **Step 13: Commit**

```bash
git add server package.json package-lock.json
git commit -m "feat(server): add Prisma schema, PostGIS migration and test DB harness"
```

---

### Task 8: Errors, logger, device keys and photo storage

**Files:**
- Create: `server/src/lib/errors.ts`, `server/src/lib/logger.ts`, `server/src/lib/device-key.ts`, `server/src/storage/photos.ts`
- Test: `server/src/lib/device-key.test.ts`, `server/src/storage/photos.test.ts`

- [ ] **Step 1: Install sharp**

Run: `npm install -w server sharp`

- [ ] **Step 2: Create `server/src/lib/errors.ts`**

```ts
import type { z } from "zod";

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
  }
}

export function validationError(fields: Record<string, string>, message = "Invalid request"): AppError {
  return new AppError(400, "VALIDATION_ERROR", message, fields);
}

export function zodFields(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    fields[key] ??= issue.message;
  }
  return fields;
}
```

- [ ] **Step 3: Create `server/src/lib/logger.ts`**

```ts
import pino from "pino";

export const logger = pino({ level: process.env.LOG_LEVEL ?? "info" });
```

- [ ] **Step 4: Write the failing device-key test `server/src/lib/device-key.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { generateDeviceKey, hashDeviceKey } from "./device-key";

describe("device keys", () => {
  it("generates unique 32-byte base64url keys", () => {
    const a = generateDeviceKey();
    const b = generateDeviceKey();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
  });

  it("hashes deterministically to 64 hex chars", () => {
    expect(hashDeviceKey("abc")).toBe(hashDeviceKey("abc"));
    expect(hashDeviceKey("abc")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashDeviceKey("abc")).not.toBe(hashDeviceKey("abd"));
  });
});
```

- [ ] **Step 5: Write the failing photo test `server/src/storage/photos.test.ts`**

```ts
import { mkdtemp, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { AppError } from "../lib/errors";
import { deletePhoto, savePhoto } from "./photos";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "photos-test-"));
});

const solid = () => sharp({ create: { width: 800, height: 600, channels: 3, background: { r: 90, g: 90, b: 90 } } });

describe("savePhoto", () => {
  it("writes a re-encoded photo and a thumbnail", async () => {
    const stored = await savePhoto(dir, await solid().jpeg().toBuffer());
    expect(stored.photoPath).toMatch(/^[0-9a-f]{2}\/[0-9a-f-]{36}\.jpg$/);
    const thumbMeta = await sharp(join(dir, stored.thumbPath)).metadata();
    expect(thumbMeta.width).toBeLessThanOrEqual(320);
    expect((await stat(join(dir, stored.photoPath))).size).toBeGreaterThan(0);
  });

  it("accepts PNG input and stores JPEG", async () => {
    const stored = await savePhoto(dir, await solid().png().toBuffer());
    expect((await sharp(join(dir, stored.photoPath)).metadata()).format).toBe("jpeg");
  });

  it("strips EXIF metadata", async () => {
    const input = await solid().jpeg().withMetadata({ exif: { IFD0: { Copyright: "secret" } } }).toBuffer();
    expect((await sharp(input).metadata()).exif).toBeDefined();
    const stored = await savePhoto(dir, input);
    expect((await sharp(join(dir, stored.photoPath)).metadata()).exif).toBeUndefined();
  });

  it("rejects non-image bytes with a 400 AppError", async () => {
    await expect(savePhoto(dir, Buffer.from("hello world"))).rejects.toMatchObject({
      status: 400,
      fields: { photo: expect.any(String) },
    });
  });

  it("rejects a corrupt JPEG with a 400 AppError", async () => {
    const corrupt = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 7)]);
    await expect(savePhoto(dir, corrupt)).rejects.toBeInstanceOf(AppError);
  });
});

describe("deletePhoto", () => {
  it("removes both files and tolerates missing files", async () => {
    const stored = await savePhoto(dir, await solid().jpeg().toBuffer());
    await deletePhoto(dir, stored);
    await expect(stat(join(dir, stored.photoPath))).rejects.toThrow();
    await expect(deletePhoto(dir, stored)).resolves.toBeUndefined();
  });
});
```

- [ ] **Step 6: Run tests to verify they fail**

Run: `npm test -w server -- src/lib src/storage`
Expected: FAIL — cannot resolve `./device-key` / `./photos`.

- [ ] **Step 7: Implement `server/src/lib/device-key.ts`**

```ts
import { createHash, randomBytes } from "node:crypto";

export function generateDeviceKey(): string {
  return randomBytes(32).toString("base64url");
}

/** Keys are looked up by hash, so the plaintext key is never stored or compared directly. */
export function hashDeviceKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}
```

- [ ] **Step 8: Implement `server/src/storage/photos.ts`**

```ts
import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { AppError } from "../lib/errors";

export interface StoredPhoto {
  photoPath: string;
  thumbPath: string;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function isSupportedImage(buf: Buffer): boolean {
  const jpeg = buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const png = buf.length > 8 && buf.subarray(0, 8).equals(PNG_SIGNATURE);
  return jpeg || png;
}

function invalidPhoto(): AppError {
  return new AppError(400, "VALIDATION_ERROR", "Invalid photo", {
    photo: "Photo must be a valid JPEG or PNG image",
  });
}

/** Re-encodes to JPEG (which drops EXIF/GPS metadata), applies orientation, and writes a thumbnail. */
export async function savePhoto(dir: string, buf: Buffer): Promise<StoredPhoto> {
  if (!isSupportedImage(buf)) throw invalidPhoto();

  const id = randomUUID();
  const sub = id.slice(0, 2);
  await mkdir(join(dir, sub), { recursive: true });
  const stored: StoredPhoto = { photoPath: `${sub}/${id}.jpg`, thumbPath: `${sub}/${id}_thumb.jpg` };

  try {
    await sharp(buf).rotate().jpeg({ quality: 85 }).toFile(join(dir, stored.photoPath));
    await sharp(buf).rotate().resize(320, 320, { fit: "inside" }).jpeg({ quality: 75 }).toFile(join(dir, stored.thumbPath));
  } catch {
    await deletePhoto(dir, stored);
    throw invalidPhoto();
  }
  return stored;
}

export async function deletePhoto(dir: string, stored: StoredPhoto): Promise<void> {
  await Promise.all([
    rm(join(dir, stored.photoPath), { force: true }),
    rm(join(dir, stored.thumbPath), { force: true }),
  ]);
}
```

- [ ] **Step 9: Run tests to verify they pass**

Run: `npm test -w server -- src/lib src/storage`
Expected: PASS (8 tests).

- [ ] **Step 10: Commit**

```bash
git add server package.json package-lock.json
git commit -m "feat(server): add errors, logger, device keys and photo storage"
```

---

### Task 9: Express app, error handler and health check

**Files:**
- Create: `server/src/http/app.ts`, `server/src/http/error-handler.ts`, `server/src/http/routes/health.ts`, `server/test/helpers/app.ts`
- Test: `server/test/integration/health.test.ts`

- [ ] **Step 1: Install HTTP dependencies**

Run:
```bash
npm install -w server express@5 helmet multer@2 express-rate-limit
npm install -w server -D @types/express@5 @types/multer supertest @types/supertest
```

- [ ] **Step 2: Create `server/test/helpers/app.ts`**

```ts
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../../src/http/app";
import { prisma } from "./db";

export async function makeApp(opts: { deviceRateLimitPerMin?: number } = {}) {
  const photoDir = await mkdtemp(join(tmpdir(), "pothole-photos-"));
  const app = createApp({ prisma, photoDir, deviceRateLimitPerMin: opts.deviceRateLimitPerMin ?? 10_000 });
  return { app, photoDir };
}
```

- [ ] **Step 3: Write the failing test `server/test/integration/health.test.ts`**

```ts
import request from "supertest";
import { describe, expect, it } from "vitest";
import { makeApp } from "../helpers/app";

describe("GET /api/health", () => {
  it("reports ok when the database is reachable", async () => {
    const { app } = await makeApp();
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", db: "ok" });
  });

  it("returns JSON 404 for unknown API routes", async () => {
    const { app } = await makeApp();
    const res = await request(app).get("/api/nope");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });
});
```

- [ ] **Step 4: Run test to verify it fails**

Run: `npm test -w server -- test/integration/health.test.ts`
Expected: FAIL — cannot resolve `../../src/http/app`.

- [ ] **Step 5: Implement `server/src/http/error-handler.ts`**

```ts
import type { ErrorRequestHandler } from "express";
import multer from "multer";
import { AppError } from "../lib/errors";
import { logger } from "../lib/logger";

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, fields: err.fields } });
    return;
  }
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      res.status(413).json({ error: { code: "PAYLOAD_TOO_LARGE", message: "Photo exceeds 2 MB" } });
      return;
    }
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: err.message } });
    return;
  }
  if (err?.type === "entity.parse.failed") {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Malformed JSON body" } });
    return;
  }
  logger.error({ err }, "unhandled error");
  res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Internal server error" } });
};
```

- [ ] **Step 6: Implement `server/src/http/routes/health.ts`**

```ts
import { Router } from "express";
import type { AppDeps } from "../app";

export function healthRouter(deps: AppDeps): Router {
  const router = Router();
  router.get("/health", async (_req, res) => {
    try {
      await deps.prisma.$queryRaw`SELECT 1`;
      res.json({ status: "ok", db: "ok" });
    } catch {
      res.status(503).json({ status: "error", db: "down" });
    }
  });
  return router;
}
```

- [ ] **Step 7: Implement `server/src/http/app.ts`**

```ts
import type { PrismaClient } from "@prisma/client";
import express from "express";
import helmet from "helmet";
import { errorHandler } from "./error-handler";
import { healthRouter } from "./routes/health";

export interface AppDeps {
  prisma: PrismaClient;
  photoDir: string;
  deviceRateLimitPerMin: number;
}

export function createApp(deps: AppDeps) {
  const app = express();
  app.set("trust proxy", 1);
  app.use(helmet());

  app.use("/api", healthRouter(deps));

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Route not found" } });
  });
  app.use(errorHandler);
  return app;
}
```

- [ ] **Step 8: Run test to verify it passes**

Run: `npm test -w server -- test/integration/health.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 9: Commit**

```bash
git add server package.json package-lock.json
git commit -m "feat(server): add Express app, error handler and health check"
```

---

### Task 10: Device authentication, heartbeat and rate limiting

**Files:**
- Create: `server/src/http/device-auth.ts`, `server/src/http/routes/device.ts`
- Modify: `server/src/http/app.ts`, `server/test/helpers/app.ts` (add `createTestDevice`)
- Test: `server/test/integration/device-auth.test.ts`

- [ ] **Step 1: Add `createTestDevice` to `server/test/helpers/app.ts`** (append)

```ts
import { generateDeviceKey, hashDeviceKey } from "../../src/lib/device-key";

export async function createTestDevice(overrides: { active?: boolean; name?: string } = {}) {
  const key = generateDeviceKey();
  const device = await prisma.device.create({
    data: { name: overrides.name ?? "Test Car", apiKeyHash: hashDeviceKey(key), active: overrides.active ?? true },
  });
  return { device, key };
}
```

(Move the new `import` line to the top of the file next to the other imports.)

- [ ] **Step 2: Write the failing test `server/test/integration/device-auth.test.ts`**

```ts
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createTestDevice, makeApp } from "../helpers/app";
import { prisma } from "../helpers/db";

describe("device authentication", () => {
  it("rejects requests without a key", async () => {
    const { app } = await makeApp();
    const res = await request(app).post("/api/v1/device/heartbeat").send({});
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
  });

  it("rejects an unknown key", async () => {
    const { app } = await makeApp();
    const res = await request(app).post("/api/v1/device/heartbeat").set("X-Device-Key", "wrong").send({});
    expect(res.status).toBe(401);
  });

  it("rejects an inactive device", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice({ active: false });
    const res = await request(app).post("/api/v1/device/heartbeat").set("X-Device-Key", key).send({});
    expect(res.status).toBe(401);
  });
});

describe("POST /api/v1/device/heartbeat", () => {
  it("updates lastSeenAt, firmware and battery", async () => {
    const { app } = await makeApp();
    const { device, key } = await createTestDevice();
    const res = await request(app)
      .post("/api/v1/device/heartbeat")
      .set("X-Device-Key", key)
      .send({ firmwareVersion: "1.2.0", batteryPct: 55, queuedReports: 3 });
    expect(res.status).toBe(204);
    const updated = await prisma.device.findUniqueOrThrow({ where: { id: device.id } });
    expect(updated.lastSeenAt).not.toBeNull();
    expect(updated.firmwareVersion).toBe("1.2.0");
    expect(updated.batteryPct).toBe(55);
  });

  it("rejects an invalid body", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice();
    const res = await request(app).post("/api/v1/device/heartbeat").set("X-Device-Key", key).send({ batteryPct: 150 });
    expect(res.status).toBe(400);
    expect(res.body.error.fields.batteryPct).toBeDefined();
  });
});

describe("device rate limiting", () => {
  it("returns 429 after the per-device limit", async () => {
    const { app } = await makeApp({ deviceRateLimitPerMin: 2 });
    const { key } = await createTestDevice();
    const send = () => request(app).post("/api/v1/device/heartbeat").set("X-Device-Key", key).send({});
    expect((await send()).status).toBe(204);
    expect((await send()).status).toBe(204);
    const third = await send();
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe("RATE_LIMITED");
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npm test -w server -- test/integration/device-auth.test.ts`
Expected: FAIL — 404 responses (route not mounted).

- [ ] **Step 4: Implement `server/src/http/device-auth.ts`**

```ts
import type { PrismaClient } from "@prisma/client";
import type { RequestHandler } from "express";
import { hashDeviceKey } from "../lib/device-key";
import { AppError } from "../lib/errors";

export function deviceAuth(prisma: PrismaClient): RequestHandler {
  return async (req, res, next) => {
    const key = req.get("x-device-key");
    const device = key ? await prisma.device.findUnique({ where: { apiKeyHash: hashDeviceKey(key) } }) : null;
    if (!device || !device.active) {
      throw new AppError(401, "UNAUTHORIZED", "Invalid or inactive device key");
    }
    res.locals.device = device;
    next();
  };
}
```

- [ ] **Step 5: Implement `server/src/http/routes/device.ts`** (heartbeat only; reports added in Task 11)

```ts
import type { Device } from "@prisma/client";
import { HeartbeatData } from "@pothole/shared";
import express, { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { validationError, zodFields } from "../../lib/errors";
import type { AppDeps } from "../app";
import { deviceAuth } from "../device-auth";

export function deviceRouter(deps: AppDeps): Router {
  const router = Router();
  const auth = deviceAuth(deps.prisma);
  const limiter = rateLimit({
    windowMs: 60_000,
    limit: deps.deviceRateLimitPerMin,
    keyGenerator: (_req, res) => (res.locals.device as Device).id,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({ error: { code: "RATE_LIMITED", message: "Too many requests" } });
    },
  });

  router.post("/heartbeat", auth, limiter, express.json({ limit: "10kb" }), async (req, res) => {
    const device = res.locals.device as Device;
    const parsed = HeartbeatData.safeParse(req.body ?? {});
    if (!parsed.success) throw validationError(zodFields(parsed.error));
    await deps.prisma.device.update({
      where: { id: device.id },
      data: {
        lastSeenAt: new Date(),
        firmwareVersion: parsed.data.firmwareVersion,
        batteryPct: parsed.data.batteryPct,
      },
    });
    res.status(204).end();
  });

  return router;
}
```

- [ ] **Step 6: Mount the router in `server/src/http/app.ts`**

Add the import:
```ts
import { deviceRouter } from "./routes/device";
```
and directly below `app.use("/api", healthRouter(deps));` add:
```ts
  app.use("/api/v1/device", deviceRouter(deps));
```

- [ ] **Step 7: Run test to verify it passes**

Run: `npm test -w server -- test/integration/device-auth.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 8: Commit**

```bash
git add server
git commit -m "feat(server): add device auth, heartbeat and per-device rate limit"
```

---

### Task 11: Report ingestion endpoint (validation, storage, dedupe)

In this task every non-duplicate report creates a new pothole. Grouping is added in Task 12.

**Files:**
- Create: `server/src/ingest/grouping.ts`, `server/src/ingest/ingest-report.ts`, `server/test/helpers/reports.ts`
- Modify: `server/src/http/routes/device.ts`
- Test: `server/test/integration/report-validation.test.ts`, `server/test/integration/report-ingest.test.ts`

- [ ] **Step 1: Create `server/test/helpers/reports.ts`**

```ts
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import request from "supertest";
import type { Express } from "express";

export const BASE = { lat: 3.139, lng: 101.6869 };

export interface ReportOverrides {
  clientReportId?: string;
  capturedAt?: string | null;
  gps?: Record<string, number>;
  accel?: Record<string, number | string>;
  measurement?: Record<string, number | string>;
  firmwareVersion?: string;
  batteryPct?: number;
}

export function reportData(o: ReportOverrides = {}) {
  return {
    clientReportId: o.clientReportId ?? randomUUID(),
    capturedAt: o.capturedAt === undefined ? new Date().toISOString() : o.capturedAt,
    trigger: "ACCEL_SPIKE",
    gps: { ...BASE, accuracyM: 4, headingDeg: 90, speedKmh: 30, ...o.gps },
    accel: o.accel ?? { peakG: 2.0 },
    ...(o.measurement ? { measurement: o.measurement } : {}),
    ...(o.firmwareVersion ? { firmwareVersion: o.firmwareVersion } : {}),
    ...(o.batteryPct !== undefined ? { batteryPct: o.batteryPct } : {}),
  };
}

let cachedJpeg: Buffer | undefined;
export async function testJpeg(): Promise<Buffer> {
  cachedJpeg ??= await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 80, g: 80, b: 80 } } })
    .jpeg()
    .toBuffer();
  return cachedJpeg;
}

export async function postReport(app: Express, key: string, data: unknown, photo?: Buffer | null) {
  const req = request(app).post("/api/v1/device/reports").set("X-Device-Key", key);
  if (data !== undefined) req.field("data", typeof data === "string" ? data : JSON.stringify(data));
  const file = photo === undefined ? await testJpeg() : photo;
  if (file) req.attach("photo", file, { filename: "p.jpg", contentType: "image/jpeg" });
  return req;
}
```

- [ ] **Step 2: Write the failing validation test `server/test/integration/report-validation.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { createTestDevice, makeApp } from "../helpers/app";
import { prisma } from "../helpers/db";
import { postReport, reportData } from "../helpers/reports";

describe("POST /api/v1/device/reports validation", () => {
  it("requires a photo", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice();
    const res = await postReport(app, key, reportData(), null);
    expect(res.status).toBe(400);
    expect(res.body.error.fields.photo).toBeDefined();
  });

  it("requires the data field", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice();
    const res = await postReport(app, key, undefined);
    expect(res.status).toBe(400);
    expect(res.body.error.fields.data).toBeDefined();
  });

  it("rejects data that is not JSON", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice();
    const res = await postReport(app, key, "{not json");
    expect(res.status).toBe(400);
    expect(res.body.error.fields.data).toMatch(/JSON/);
  });

  it("reports nested field errors by path", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice();
    const res = await postReport(app, key, reportData({ gps: { lat: 91 } }));
    expect(res.status).toBe(400);
    expect(res.body.error.fields["gps.lat"]).toBeDefined();
  });

  it("rejects a photo that is not an image", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice();
    const res = await postReport(app, key, reportData(), Buffer.from("definitely not a jpeg"));
    expect(res.status).toBe(400);
    expect(res.body.error.fields.photo).toBeDefined();
  });

  it("returns 413 for photos over 2 MB", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice();
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(2 * 1024 * 1024 + 1024)]);
    const res = await postReport(app, key, reportData(), big);
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("writes nothing when validation fails", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice();
    await postReport(app, key, reportData({ gps: { lat: 91 } }));
    expect(await prisma.report.count()).toBe(0);
    expect(await prisma.pothole.count()).toBe(0);
  });
});
```

- [ ] **Step 3: Write the failing ingest test `server/test/integration/report-ingest.test.ts`**

```ts
import { readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createTestDevice, makeApp } from "../helpers/app";
import { prisma } from "../helpers/db";
import { postReport, reportData } from "../helpers/reports";

async function countJpegs(dir: string) {
  const entries = await readdir(dir, { recursive: true });
  return entries.filter((e) => String(e).endsWith(".jpg")).length;
}

describe("POST /api/v1/device/reports ingestion", () => {
  it("creates a report and a new pothole", async () => {
    const { app, photoDir } = await makeApp();
    const { device, key } = await createTestDevice();
    const data = reportData({
      accel: { peakG: 2.7 },
      gps: { speedKmh: 30 },
      measurement: { lengthCm: 40, widthCm: 25, depthCm: 5, method: "ULTRASONIC", confidence: 0.8 },
      firmwareVersion: "1.0.3",
      batteryPct: 87,
    });

    const res = await postReport(app, key, data);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ reportId: expect.any(String), potholeId: expect.any(String), isNewPothole: true });

    const report = await prisma.report.findUniqueOrThrow({ where: { id: res.body.reportId } });
    expect(report.severityScore).toBe(2.7);
    expect(report.severityLevel).toBe("HIGH");
    expect(report.areaCm2).toBe(1000);
    expect(existsSync(join(photoDir, report.photoPath))).toBe(true);
    expect(existsSync(join(photoDir, report.thumbPath))).toBe(true);

    const pothole = await prisma.pothole.findUniqueOrThrow({ where: { id: res.body.potholeId } });
    expect(pothole.status).toBe("NEW");
    expect(pothole.reportCount).toBe(1);
    expect(pothole.severityLevel).toBe("HIGH");
    expect(pothole.areaCm2).toBe(1000);
    expect(pothole.priorityScore).toBeGreaterThan(0);

    const audit = await prisma.auditEvent.findMany({ where: { potholeId: pothole.id } });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: "CREATED", actorType: "DEVICE", actorId: device.id });

    const updated = await prisma.device.findUniqueOrThrow({ where: { id: device.id } });
    expect(updated.lastSeenAt).not.toBeNull();
    expect(updated.firmwareVersion).toBe("1.0.3");
    expect(updated.batteryPct).toBe(87);
  });

  it("uses receive time when capturedAt is null", async () => {
    const { app } = await makeApp();
    const { key } = await createTestDevice();
    const res = await postReport(app, key, reportData({ capturedAt: null }));
    const report = await prisma.report.findUniqueOrThrow({ where: { id: res.body.reportId } });
    expect(Math.abs(report.capturedAt.getTime() - report.receivedAt.getTime())).toBeLessThan(5_000);
  });

  it("returns 200 with the same ids for a duplicate clientReportId and stores nothing new", async () => {
    const { app, photoDir } = await makeApp();
    const { key } = await createTestDevice();
    const data = reportData();

    const first = await postReport(app, key, data);
    const second = await postReport(app, key, data);

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body).toEqual({ reportId: first.body.reportId, potholeId: first.body.potholeId, isNewPothole: false });
    expect(await prisma.report.count()).toBe(1);
    expect(await countJpegs(photoDir)).toBe(2);
  });

  it("treats the same clientReportId from different devices as different reports", async () => {
    const { app } = await makeApp();
    const a = await createTestDevice({ name: "A" });
    const b = await createTestDevice({ name: "B" });
    const data = reportData();
    expect((await postReport(app, a.key, data)).status).toBe(201);
    expect((await postReport(app, b.key, data)).status).toBe(201);
  });
});
```

- [ ] **Step 4: Run tests to verify they fail**

Run: `npm test -w server -- test/integration/report-validation.test.ts test/integration/report-ingest.test.ts`
Expected: FAIL — 404 for `/api/v1/device/reports`.

- [ ] **Step 5: Create `server/src/ingest/grouping.ts`** (create-only version; replaced in Task 12)

```ts
import type { MeasurementMethod, Prisma, SeverityLevel, TriggerType } from "@prisma/client";
import { computePriority } from "../domain/priority";

type Tx = Prisma.TransactionClient;

export interface ReportInput {
  clientReportId: string;
  deviceId: string;
  capturedAt: Date;
  lat: number;
  lng: number;
  gpsAccuracyM: number | null;
  headingDeg: number | null;
  speedKmh: number | null;
  lowConfidenceLocation: boolean;
  trigger: TriggerType;
  peakG: number | null;
  severityScore: number;
  severityLevel: SeverityLevel;
  lengthCm: number | null;
  widthCm: number | null;
  depthCm: number | null;
  areaCm2: number | null;
  measurementMethod: MeasurementMethod | null;
  measurementConfidence: number | null;
  photoPath: string;
  thumbPath: string;
}

export interface PlaceResult {
  reportId: string;
  potholeId: string | null;
  isNewPothole: boolean;
}

/** Confidence used to compare measurements; null when the report carries no measurement. */
function measurementScore(r: ReportInput): number | null {
  const has = r.lengthCm != null || r.widthCm != null || r.depthCm != null;
  return has ? (r.measurementConfidence ?? 0) : null;
}

export async function placeReport(tx: Tx, r: ReportInput): Promise<PlaceResult> {
  const score = measurementScore(r);
  const pothole = await tx.pothole.create({
    data: {
      lat: r.lat,
      lng: r.lng,
      headingDeg: r.headingDeg,
      severityLevel: r.severityLevel,
      ...(score !== null
        ? { lengthCm: r.lengthCm, widthCm: r.widthCm, depthCm: r.depthCm, areaCm2: r.areaCm2, measurementConfidence: score }
        : {}),
      reportCount: 1,
      firstReportedAt: r.capturedAt,
      lastReportedAt: r.capturedAt,
      priorityScore: computePriority({
        severityLevel: r.severityLevel,
        reportCount: 1,
        areaCm2: score !== null ? r.areaCm2 : null,
        firstReportedAt: r.capturedAt,
        aiVerdict: "PENDING",
      }),
    },
  });
  const report = await tx.report.create({ data: { ...r, potholeId: pothole.id }, select: { id: true } });
  await tx.auditEvent.create({
    data: {
      potholeId: pothole.id,
      actorType: "DEVICE",
      actorId: r.deviceId,
      action: "CREATED",
      newValue: { reportId: report.id, reportCount: pothole.reportCount },
    },
  });
  return { reportId: report.id, potholeId: pothole.id, isNewPothole: true };
}
```

- [ ] **Step 6: Create `server/src/ingest/ingest-report.ts`**

```ts
import { Prisma, type PrismaClient } from "@prisma/client";
import type { DeviceReportData } from "@pothole/shared";
import { grouping } from "../config/scoring";
import { computeSeverity } from "../domain/severity";
import { deletePhoto, savePhoto, type StoredPhoto } from "../storage/photos";
import { placeReport, type ReportInput } from "./grouping";

export interface IngestResult {
  reportId: string;
  potholeId: string | null;
  isNewPothole: boolean;
  duplicate: boolean;
}

async function findExisting(prisma: PrismaClient, deviceId: string, clientReportId: string): Promise<IngestResult | null> {
  const r = await prisma.report.findUnique({
    where: { deviceId_clientReportId: { deviceId, clientReportId } },
    select: { id: true, potholeId: true },
  });
  return r ? { reportId: r.id, potholeId: r.potholeId, isNewPothole: false, duplicate: true } : null;
}

function toReportInput(deviceId: string, data: DeviceReportData, stored: StoredPhoto): ReportInput {
  const severity = computeSeverity(data.accel?.peakG, data.gps.speedKmh);
  const m = data.measurement;
  return {
    clientReportId: data.clientReportId,
    deviceId,
    capturedAt: data.capturedAt ? new Date(data.capturedAt) : new Date(),
    lat: data.gps.lat,
    lng: data.gps.lng,
    gpsAccuracyM: data.gps.accuracyM ?? null,
    headingDeg: data.gps.headingDeg ?? null,
    speedKmh: data.gps.speedKmh ?? null,
    lowConfidenceLocation: (data.gps.accuracyM ?? 0) > grouping.maxAccuracyM,
    trigger: data.trigger,
    peakG: data.accel?.peakG ?? null,
    severityScore: severity.score,
    severityLevel: severity.level,
    lengthCm: m?.lengthCm ?? null,
    widthCm: m?.widthCm ?? null,
    depthCm: m?.depthCm ?? null,
    areaCm2: m && m.lengthCm != null && m.widthCm != null ? m.lengthCm * m.widthCm : null,
    measurementMethod: m?.method ?? null,
    measurementConfidence: m?.confidence ?? null,
    photoPath: stored.photoPath,
    thumbPath: stored.thumbPath,
  };
}

export async function ingestReport(
  prisma: PrismaClient,
  photoDir: string,
  deviceId: string,
  data: DeviceReportData,
  photo: Buffer,
): Promise<IngestResult> {
  const existing = await findExisting(prisma, deviceId, data.clientReportId);
  if (existing) return existing;

  const stored = await savePhoto(photoDir, photo);
  const input = toReportInput(deviceId, data, stored);

  try {
    const placed = await prisma.$transaction((tx) => placeReport(tx, input), { maxWait: 10_000, timeout: 15_000 });
    return { ...placed, duplicate: false };
  } catch (err) {
    await deletePhoto(photoDir, stored);
    // Two identical retries raced past findExisting: the loser returns the winner's result.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const raced = await findExisting(prisma, deviceId, data.clientReportId);
      if (raced) return raced;
    }
    throw err;
  }
}
```

- [ ] **Step 7: Replace `server/src/http/routes/device.ts`** with the version that adds `/reports`

```ts
import type { Device } from "@prisma/client";
import { DeviceReportData, HeartbeatData } from "@pothole/shared";
import express, { Router } from "express";
import { rateLimit } from "express-rate-limit";
import multer from "multer";
import { ingestReport } from "../../ingest/ingest-report";
import { validationError, zodFields } from "../../lib/errors";
import type { AppDeps } from "../app";
import { deviceAuth } from "../device-auth";

function parseReportData(raw: unknown): DeviceReportData {
  if (typeof raw !== "string") throw validationError({ data: "data field is required" });
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw validationError({ data: "data must be valid JSON" });
  }
  const parsed = DeviceReportData.safeParse(json);
  if (!parsed.success) throw validationError(zodFields(parsed.error));
  return parsed.data;
}

export function deviceRouter(deps: AppDeps): Router {
  const router = Router();
  const auth = deviceAuth(deps.prisma);
  const limiter = rateLimit({
    windowMs: 60_000,
    limit: deps.deviceRateLimitPerMin,
    keyGenerator: (_req, res) => (res.locals.device as Device).id,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({ error: { code: "RATE_LIMITED", message: "Too many requests" } });
    },
  });
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } });

  router.post("/reports", auth, limiter, upload.single("photo"), async (req, res) => {
    const device = res.locals.device as Device;
    const data = parseReportData(req.body?.data);
    if (!req.file) throw validationError({ photo: "Photo is required" });

    const result = await ingestReport(deps.prisma, deps.photoDir, device.id, data, req.file.buffer);

    await deps.prisma.device.update({
      where: { id: device.id },
      data: { lastSeenAt: new Date(), firmwareVersion: data.firmwareVersion, batteryPct: data.batteryPct },
    });

    res.status(result.duplicate ? 200 : 201).json({
      reportId: result.reportId,
      potholeId: result.potholeId,
      isNewPothole: result.isNewPothole,
    });
  });

  router.post("/heartbeat", auth, limiter, express.json({ limit: "10kb" }), async (req, res) => {
    const device = res.locals.device as Device;
    const parsed = HeartbeatData.safeParse(req.body ?? {});
    if (!parsed.success) throw validationError(zodFields(parsed.error));
    await deps.prisma.device.update({
      where: { id: device.id },
      data: {
        lastSeenAt: new Date(),
        firmwareVersion: parsed.data.firmwareVersion,
        batteryPct: parsed.data.batteryPct,
      },
    });
    res.status(204).end();
  });

  return router;
}
```

- [ ] **Step 8: Run tests to verify they pass**

Run: `npm test -w server -- test/integration/report-validation.test.ts test/integration/report-ingest.test.ts`
Expected: PASS (11 tests).

- [ ] **Step 9: Run the full suite and type-check**

Run: `npm test -w server && npm run typecheck -w server`
Expected: all PASS; tsc exits 0.

- [ ] **Step 10: Commit**

```bash
git add server
git commit -m "feat(server): add device report ingestion with validation and dedupe"
```

---

### Task 12: Grouping reports into potholes (with concurrency safety)

**Files:**
- Modify (replace): `server/src/ingest/grouping.ts`
- Test: `server/test/integration/grouping.test.ts`

- [ ] **Step 1: Write the failing test `server/test/integration/grouping.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { offsetMeters } from "../../src/domain/geo";
import { createTestDevice, makeApp } from "../helpers/app";
import { prisma } from "../helpers/db";
import { BASE, postReport, reportData } from "../helpers/reports";

const at = (northM: number, eastM = 0) => offsetMeters(BASE.lat, BASE.lng, northM, eastM);

async function setup() {
  const { app } = await makeApp();
  const { key } = await createTestDevice();
  return { app, key };
}

describe("grouping", () => {
  it("merges a report 5 m away travelling the same direction", async () => {
    const { app, key } = await setup();
    const a = await postReport(app, key, reportData({ gps: { ...at(0), headingDeg: 90 } }));
    const b = await postReport(app, key, reportData({ gps: { ...at(5), headingDeg: 100 } }));
    expect(b.status).toBe(201);
    expect(b.body.isNewPothole).toBe(false);
    expect(b.body.potholeId).toBe(a.body.potholeId);
    const p = await prisma.pothole.findUniqueOrThrow({ where: { id: a.body.potholeId } });
    expect(p.reportCount).toBe(2);
    expect(await prisma.auditEvent.count({ where: { potholeId: p.id, action: "REPORT_ADDED" } })).toBe(1);
  });

  it("keeps the most severe level", async () => {
    const { app, key } = await setup();
    const a = await postReport(app, key, reportData({ accel: { peakG: 1.0 } }));
    await postReport(app, key, reportData({ gps: at(3), accel: { peakG: 4.0 } }));
    await postReport(app, key, reportData({ gps: at(2), accel: { peakG: 1.2 } }));
    const p = await prisma.pothole.findUniqueOrThrow({ where: { id: a.body.potholeId } });
    expect(p.severityLevel).toBe("CRITICAL");
  });

  it("does not merge a report from the opposite direction", async () => {
    const { app, key } = await setup();
    const a = await postReport(app, key, reportData({ gps: { ...at(0), headingDeg: 92 } }));
    const b = await postReport(app, key, reportData({ gps: { ...at(5), headingDeg: 272 } }));
    expect(b.body.isNewPothole).toBe(true);
    expect(b.body.potholeId).not.toBe(a.body.potholeId);
  });

  it("does not merge a report 30 m away", async () => {
    const { app, key } = await setup();
    await postReport(app, key, reportData());
    const b = await postReport(app, key, reportData({ gps: at(30) }));
    expect(b.body.isNewPothole).toBe(true);
    expect(await prisma.pothole.count()).toBe(2);
  });

  it("merges when the new report has no heading", async () => {
    const { app, key } = await setup();
    const a = await postReport(app, key, reportData());
    const data = reportData({ gps: at(4) });
    delete (data.gps as Record<string, unknown>).headingDeg;
    const b = await postReport(app, key, data);
    expect(b.body.potholeId).toBe(a.body.potholeId);
  });

  it("never merges a low-accuracy report and flags it", async () => {
    const { app, key } = await setup();
    await postReport(app, key, reportData());
    const b = await postReport(app, key, reportData({ gps: { ...at(1), accuracyM: 40 } }));
    expect(b.body.isNewPothole).toBe(true);
    const report = await prisma.report.findUniqueOrThrow({ where: { id: b.body.reportId } });
    expect(report.lowConfidenceLocation).toBe(true);
  });

  it("does not merge into a rejected pothole", async () => {
    const { app, key } = await setup();
    const a = await postReport(app, key, reportData());
    await prisma.pothole.update({ where: { id: a.body.potholeId }, data: { status: "REJECTED" } });
    const b = await postReport(app, key, reportData({ gps: at(1) }));
    expect(b.body.isNewPothole).toBe(true);
  });

  it("adopts measurements only from more confident reports", async () => {
    const { app, key } = await setup();
    const a = await postReport(app, key, reportData({ measurement: { lengthCm: 40, widthCm: 20, confidence: 0.5 } }));
    await postReport(app, key, reportData({ gps: at(2), measurement: { lengthCm: 50, widthCm: 30, confidence: 0.9 } }));
    await postReport(app, key, reportData({ gps: at(3), measurement: { lengthCm: 90, widthCm: 90, confidence: 0.3 } }));
    const p = await prisma.pothole.findUniqueOrThrow({ where: { id: a.body.potholeId } });
    expect(p.areaCm2).toBe(1500);
    expect(p.measurementConfidence).toBe(0.9);
  });

  it("widens first/last reported times for backdated reports", async () => {
    const { app, key } = await setup();
    const now = Date.now();
    const a = await postReport(app, key, reportData({ capturedAt: new Date(now).toISOString() }));
    await postReport(app, key, reportData({ gps: at(2), capturedAt: new Date(now - 3_600_000).toISOString() }));
    const p = await prisma.pothole.findUniqueOrThrow({ where: { id: a.body.potholeId } });
    expect(p.firstReportedAt.getTime()).toBe(now - 3_600_000);
    expect(p.lastReportedAt.getTime()).toBe(now);
  });

  it("creates exactly one pothole for concurrent reports at the same spot", async () => {
    const { app, key } = await setup();
    const results = await Promise.all(
      [0, 1, 2, 3, 4].map((i) => postReport(app, key, reportData({ gps: at(i * 0.5) }))),
    );
    expect(results.every((r) => r.status === 201)).toBe(true);
    expect(await prisma.pothole.count()).toBe(1);
    const p = await prisma.pothole.findFirstOrThrow();
    expect(p.reportCount).toBe(5);
    expect(results.filter((r) => r.body.isNewPothole)).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w server -- test/integration/grouping.test.ts`
Expected: FAIL — merge tests see `isNewPothole: true` and 2+ potholes.

- [ ] **Step 3: Replace `server/src/ingest/grouping.ts`**

```ts
import type { MeasurementMethod, Pothole, Prisma, SeverityLevel, TriggerType } from "@prisma/client";
import { grouping } from "../config/scoring";
import { headingDiff, neighbourhoodCells } from "../domain/geo";
import { computePriority } from "../domain/priority";
import { maxSeverity } from "../domain/severity";

type Tx = Prisma.TransactionClient;

export interface ReportInput {
  clientReportId: string;
  deviceId: string;
  capturedAt: Date;
  lat: number;
  lng: number;
  gpsAccuracyM: number | null;
  headingDeg: number | null;
  speedKmh: number | null;
  lowConfidenceLocation: boolean;
  trigger: TriggerType;
  peakG: number | null;
  severityScore: number;
  severityLevel: SeverityLevel;
  lengthCm: number | null;
  widthCm: number | null;
  depthCm: number | null;
  areaCm2: number | null;
  measurementMethod: MeasurementMethod | null;
  measurementConfidence: number | null;
  photoPath: string;
  thumbPath: string;
}

export interface PlaceResult {
  reportId: string;
  potholeId: string | null;
  isNewPothole: boolean;
}

/** Confidence used to compare measurements; null when the report carries no measurement. */
function measurementScore(r: ReportInput): number | null {
  const has = r.lengthCm != null || r.widthCm != null || r.depthCm != null;
  return has ? (r.measurementConfidence ?? 0) : null;
}

/** Serialises writers near this point for the rest of the transaction. */
async function lockNeighbourhood(tx: Tx, r: ReportInput): Promise<void> {
  for (const [a, b] of neighbourhoodCells(r.lat, r.lng, grouping.lockCellM)) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${a}::int, ${b}::int)`;
  }
}

async function findMatchingPotholeId(tx: Tx, r: ReportInput): Promise<string | null> {
  const candidates = await tx.$queryRaw<{ id: string; headingDeg: number | null }[]>`
    SELECT id, "headingDeg"
    FROM "Pothole"
    WHERE status NOT IN ('FIXED', 'REJECTED')
      AND ST_DWithin(
        ST_MakePoint(lng, lat)::geography,
        ST_MakePoint(${r.lng}::float8, ${r.lat}::float8)::geography,
        ${grouping.radiusM}::float8)
    ORDER BY ST_Distance(
      ST_MakePoint(lng, lat)::geography,
      ST_MakePoint(${r.lng}::float8, ${r.lat}::float8)::geography)`;
  const match = candidates.find(
    (p) =>
      p.headingDeg == null ||
      r.headingDeg == null ||
      headingDiff(p.headingDeg, r.headingDeg) <= grouping.maxHeadingDiffDeg,
  );
  return match?.id ?? null;
}

async function createPothole(tx: Tx, r: ReportInput): Promise<Pothole> {
  const score = measurementScore(r);
  return tx.pothole.create({
    data: {
      lat: r.lat,
      lng: r.lng,
      headingDeg: r.headingDeg,
      severityLevel: r.severityLevel,
      ...(score !== null
        ? { lengthCm: r.lengthCm, widthCm: r.widthCm, depthCm: r.depthCm, areaCm2: r.areaCm2, measurementConfidence: score }
        : {}),
      reportCount: 1,
      firstReportedAt: r.capturedAt,
      lastReportedAt: r.capturedAt,
      priorityScore: computePriority({
        severityLevel: r.severityLevel,
        reportCount: 1,
        areaCm2: score !== null ? r.areaCm2 : null,
        firstReportedAt: r.capturedAt,
        aiVerdict: "PENDING",
      }),
    },
  });
}

async function mergeIntoPothole(tx: Tx, potholeId: string, r: ReportInput): Promise<Pothole> {
  const p = await tx.pothole.findUniqueOrThrow({ where: { id: potholeId } });
  const score = measurementScore(r);
  const adopt = score !== null && (p.measurementConfidence == null || score > p.measurementConfidence);

  const reportCount = p.reportCount + 1;
  const severityLevel = maxSeverity(p.severityLevel, r.severityLevel);
  const firstReportedAt = r.capturedAt < p.firstReportedAt ? r.capturedAt : p.firstReportedAt;
  const lastReportedAt = r.capturedAt > p.lastReportedAt ? r.capturedAt : p.lastReportedAt;
  const areaCm2 = adopt ? r.areaCm2 : p.areaCm2;

  return tx.pothole.update({
    where: { id: potholeId },
    data: {
      reportCount,
      severityLevel,
      firstReportedAt,
      lastReportedAt,
      headingDeg: r.headingDeg ?? p.headingDeg,
      ...(adopt
        ? { lengthCm: r.lengthCm, widthCm: r.widthCm, depthCm: r.depthCm, areaCm2: r.areaCm2, measurementConfidence: score }
        : {}),
      priorityScore: computePriority({ severityLevel, reportCount, areaCm2, firstReportedAt, aiVerdict: p.aiVerdict }),
    },
  });
}

export async function placeReport(tx: Tx, r: ReportInput): Promise<PlaceResult> {
  await lockNeighbourhood(tx, r);
  const matchId = r.lowConfidenceLocation ? null : await findMatchingPotholeId(tx, r);
  const isNewPothole = matchId === null;
  const pothole = matchId === null ? await createPothole(tx, r) : await mergeIntoPothole(tx, matchId, r);

  const report = await tx.report.create({ data: { ...r, potholeId: pothole.id }, select: { id: true } });
  await tx.auditEvent.create({
    data: {
      potholeId: pothole.id,
      actorType: "DEVICE",
      actorId: r.deviceId,
      action: isNewPothole ? "CREATED" : "REPORT_ADDED",
      newValue: { reportId: report.id, reportCount: pothole.reportCount },
    },
  });
  return { reportId: report.id, potholeId: pothole.id, isNewPothole };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -w server -- test/integration/grouping.test.ts`
Expected: PASS (10 tests). Then run the concurrency test 5 times in a row — it must pass every time:
`for i in 1 2 3 4 5; do npm test -w server -- test/integration/grouping.test.ts -t concurrent || break; done`

- [ ] **Step 5: Run the full suite**

Run: `npm test -w server`
Expected: all PASS.

- [ ] **Step 6: Commit**

```bash
git add server
git commit -m "feat(server): group nearby same-direction reports into one pothole"
```

---

### Task 13: Zones, ignore zones and recurring potholes

**Files:**
- Modify: `server/src/ingest/grouping.ts`
- Test: `server/test/integration/zones.test.ts`

- [ ] **Step 1: Write the failing test `server/test/integration/zones.test.ts`**

```ts
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createTestDevice, makeApp } from "../helpers/app";
import { prisma } from "../helpers/db";
import { BASE, postReport, reportData } from "../helpers/reports";

function squareWkt(lat: number, lng: number, half: number) {
  const [w, e, s, n] = [lng - half, lng + half, lat - half, lat + half];
  return `POLYGON((${w} ${s}, ${e} ${s}, ${e} ${n}, ${w} ${n}, ${w} ${s}))`;
}

async function insertZone(name: string, wkt: string) {
  const id = randomUUID();
  await prisma.$executeRaw`
    INSERT INTO "Zone" (id, name, boundary, "createdAt", "updatedAt")
    VALUES (${id}, ${name}, ST_GeomFromText(${wkt}, 4326), now(), now())`;
  return id;
}

async function insertIgnoreZone(label: string, wkt: string) {
  await prisma.$executeRaw`
    INSERT INTO "IgnoreZone" (id, label, area, "createdAt", "updatedAt")
    VALUES (${randomUUID()}, ${label}, ST_GeomFromText(${wkt}, 4326), now(), now())`;
}

async function fixedPothole(daysAgo: number) {
  const fixedAt = new Date(Date.now() - daysAgo * 86_400_000);
  return prisma.pothole.create({
    data: { ...BASE, status: "FIXED", fixedAt, firstReportedAt: fixedAt, lastReportedAt: fixedAt, reportCount: 1 },
  });
}

async function setup() {
  const { app } = await makeApp();
  const { key } = await createTestDevice();
  return { app, key };
}

describe("zones", () => {
  it("assigns the zone containing the pothole", async () => {
    const { app, key } = await setup();
    const zoneId = await insertZone("Central", squareWkt(BASE.lat, BASE.lng, 0.01));
    const res = await postReport(app, key, reportData());
    const p = await prisma.pothole.findUniqueOrThrow({ where: { id: res.body.potholeId } });
    expect(p.zoneId).toBe(zoneId);
  });

  it("leaves zone empty when outside every zone", async () => {
    const { app, key } = await setup();
    await insertZone("Far away", squareWkt(5, 100, 0.01));
    const res = await postReport(app, key, reportData());
    const p = await prisma.pothole.findUniqueOrThrow({ where: { id: res.body.potholeId } });
    expect(p.zoneId).toBeNull();
  });
});

describe("ignore zones", () => {
  it("stores the report as suppressed without creating a pothole", async () => {
    const { app, key } = await setup();
    await insertIgnoreZone("Speed bump", squareWkt(BASE.lat, BASE.lng, 0.0001));
    const res = await postReport(app, key, reportData());
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ potholeId: null, isNewPothole: false });
    const report = await prisma.report.findUniqueOrThrow({ where: { id: res.body.reportId } });
    expect(report.suppressed).toBe(true);
    expect(await prisma.pothole.count()).toBe(0);
  });
});

describe("recurring potholes", () => {
  it("links to a pothole fixed within 90 days", async () => {
    const { app, key } = await setup();
    const old = await fixedPothole(30);
    const res = await postReport(app, key, reportData());
    expect(res.body.isNewPothole).toBe(true);
    const p = await prisma.pothole.findUniqueOrThrow({ where: { id: res.body.potholeId } });
    expect(p.isRecurring).toBe(true);
    expect(p.previousPotholeId).toBe(old.id);
  });

  it("does not link to a pothole fixed more than 90 days ago", async () => {
    const { app, key } = await setup();
    await fixedPothole(120);
    const res = await postReport(app, key, reportData());
    const p = await prisma.pothole.findUniqueOrThrow({ where: { id: res.body.potholeId } });
    expect(p.isRecurring).toBe(false);
    expect(p.previousPotholeId).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w server -- test/integration/zones.test.ts`
Expected: FAIL — `zoneId` null, suppression and recurrence not implemented.

- [ ] **Step 3: Add the three spatial lookups to `server/src/ingest/grouping.ts`**

Insert directly above `async function createPothole`:

```ts
async function insideIgnoreZone(tx: Tx, r: ReportInput): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "IgnoreZone"
    WHERE ST_Contains(area, ST_SetSRID(ST_MakePoint(${r.lng}::float8, ${r.lat}::float8), 4326))
    LIMIT 1`;
  return rows.length > 0;
}

async function findZoneId(tx: Tx, r: ReportInput): Promise<string | null> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Zone"
    WHERE ST_Contains(boundary, ST_SetSRID(ST_MakePoint(${r.lng}::float8, ${r.lat}::float8), 4326))
    LIMIT 1`;
  return rows[0]?.id ?? null;
}

async function findRecentlyFixedId(tx: Tx, r: ReportInput): Promise<string | null> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Pothole"
    WHERE status = 'FIXED'
      AND "fixedAt" >= now() - make_interval(days => ${grouping.recurringWindowDays}::int)
      AND ST_DWithin(
        ST_MakePoint(lng, lat)::geography,
        ST_MakePoint(${r.lng}::float8, ${r.lat}::float8)::geography,
        ${grouping.radiusM}::float8)
    ORDER BY "fixedAt" DESC
    LIMIT 1`;
  return rows[0]?.id ?? null;
}
```

- [ ] **Step 4: Use them in `createPothole`**

In `createPothole`, replace:
```ts
  const score = measurementScore(r);
  return tx.pothole.create({
    data: {
      lat: r.lat,
      lng: r.lng,
      headingDeg: r.headingDeg,
```
with:
```ts
  const score = measurementScore(r);
  const zoneId = await findZoneId(tx, r);
  const previousPotholeId = await findRecentlyFixedId(tx, r);
  return tx.pothole.create({
    data: {
      lat: r.lat,
      lng: r.lng,
      zoneId,
      previousPotholeId,
      isRecurring: previousPotholeId !== null,
      headingDeg: r.headingDeg,
```

- [ ] **Step 5: Suppress reports in ignore zones in `placeReport`**

In `placeReport`, replace:
```ts
export async function placeReport(tx: Tx, r: ReportInput): Promise<PlaceResult> {
  await lockNeighbourhood(tx, r);
```
with:
```ts
export async function placeReport(tx: Tx, r: ReportInput): Promise<PlaceResult> {
  if (await insideIgnoreZone(tx, r)) {
    const report = await tx.report.create({ data: { ...r, suppressed: true }, select: { id: true } });
    return { reportId: report.id, potholeId: null, isNewPothole: false };
  }
  await lockNeighbourhood(tx, r);
```

- [ ] **Step 6: Run test to verify it passes**

Run: `npm test -w server -- test/integration/zones.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 7: Run the full suite and type-check**

Run: `npm test && npm run typecheck`
Expected: all shared + server tests PASS; tsc exits 0 for both workspaces.

- [ ] **Step 8: Commit**

```bash
git add server
git commit -m "feat(server): assign zones, suppress ignore zones, link recurring potholes"
```

---

### Task 14: Server entry point, device registration CLI and README

**Files:**
- Create: `server/src/index.ts`, `server/scripts/create-device.ts`, `README.md`

- [ ] **Step 1: Create `server/src/index.ts`**

```ts
import { PrismaClient } from "@prisma/client";
import { loadEnv } from "./config/env";
import { createApp } from "./http/app";
import { logger } from "./lib/logger";

const env = loadEnv();
const prisma = new PrismaClient();
const app = createApp({ prisma, photoDir: env.PHOTO_DIR, deviceRateLimitPerMin: env.DEVICE_RATE_LIMIT_PER_MIN });

const server = app.listen(env.PORT, () => logger.info(`API listening on http://localhost:${env.PORT}`));

function shutdown() {
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
```

- [ ] **Step 2: Create `server/scripts/create-device.ts`**

```ts
import { parseArgs } from "node:util";
import { PrismaClient } from "@prisma/client";
import { generateDeviceKey, hashDeviceKey } from "../src/lib/device-key";

const { values } = parseArgs({ options: { name: { type: "string" } } });
if (!values.name) {
  console.error('Usage: npm run device:create -w server -- --name "Car 1"');
  process.exit(1);
}

const prisma = new PrismaClient();
const key = generateDeviceKey();
const device = await prisma.device.create({ data: { name: values.name, apiKeyHash: hashDeviceKey(key) } });
console.log(`Device created: ${device.id} (${device.name})`);
console.log(`API key (shown once, store it on the device): ${key}`);
await prisma.$disconnect();
```

- [ ] **Step 3: Smoke-test the running server end to end**

Run (Git Bash, three commands; leave the server running in a second terminal for the curl calls):
```bash
npm run db:migrate -w server
npm run device:create -w server -- --name "Smoke Car"
npm run dev -w server
```
In another terminal (replace `<KEY>` with the printed key; any JPEG works as `photo.jpg`):
```bash
curl -s localhost:3000/api/health
curl -s -X POST localhost:3000/api/v1/device/reports \
  -H "X-Device-Key: <KEY>" \
  -F 'data={"clientReportId":"3f1c7a2e-8b4d-4c1a-9e2f-1a2b3c4d5e6f","gps":{"lat":3.139,"lng":101.6869,"speedKmh":30},"accel":{"peakG":2.7}}' \
  -F "photo=@photo.jpg;type=image/jpeg"
```
Expected: `{"status":"ok","db":"ok"}` then `{"reportId":"…","potholeId":"…","isNewPothole":true}`. Repeat the second curl → same ids with `"isNewPothole":false`. Stop the server with Ctrl+C.

- [ ] **Step 4: Create `README.md`**

````markdown
# Pothole Dashboard

Portal for road authorities to receive pothole reports from ESP Mosaico devices.
Design: `docs/superpowers/specs/2026-11-28-pothole-portal-design.md`

## Requirements
- Node 22+, Docker Desktop, Git Bash (on Windows)

## Local setup
```bash
npm install
npm run db:up                         # PostGIS on localhost:5433 (dev + test databases)
cp server/.env.example server/.env
npm run db:migrate -w server
npm run device:create -w server -- --name "Car 1"   # prints the device API key once
npm run dev -w server                 # API on http://localhost:3000
```

## Tests
```bash
npm test          # unit + integration (needs `npm run db:up`)
npm run typecheck
```

## Device API (for firmware)
`POST /api/v1/device/reports` — multipart with `photo` (JPEG/PNG ≤ 2 MB) and `data` (JSON), header `X-Device-Key`.
`POST /api/v1/device/heartbeat` — JSON `{ firmwareVersion?, batteryPct?, queuedReports? }`.
Full contract, response codes and retry rules: spec section 5.

Key rules for firmware:
- Generate a UUID `clientReportId` per report and **reuse it on every retry**.
- 201/200 = done. 400/413 = drop. 429 = wait `Retry-After`. 5xx/network = keep queued and retry with backoff.
- Queue reports offline and send them in order once WiFi returns; send `capturedAt` (NTP time) if available.
````

- [ ] **Step 5: Final verification**

Run: `npm test && npm run typecheck`
Expected: all tests PASS; tsc exits 0.

- [ ] **Step 6: Commit and push**

```bash
git add README.md server
git commit -m "feat(server): add server entry, device registration CLI and README"
git push -u origin main
```
Expected: push succeeds; `main` exists on `github.com/razifauzi/pothole-dashboard`.

---

## Spec Coverage (Plan 1)

| Spec section | Task(s) |
|---|---|
| 3 Data model (User, Zone, IgnoreZone, Device, Pothole, Report, AuditEvent) | 7 |
| 3 Data model (AiAnalysis, Note) | Plan 2, Plan 3 |
| 4.1 Severity | 4, 11 |
| 4.2 Grouping (radius, heading, accuracy, recurring, locks, zones) | 6, 12, 13 |
| 4.3 Priority | 5, 12 |
| 4.4 AI verdict / 4.5 transitions | Plan 2 / Plan 3 |
| 5 Device API (reports, heartbeat, codes, dedupe, rate limit) | 10, 11 |
| 9 Error handling (format, Zod, no orphan rows, health) | 8, 9, 11 |
| 10 Security (hashed device keys, EXIF strip, magic bytes, helmet, size limits, trust proxy) | 8, 9, 10, 11 |
| 11 Testing (unit + integration for ingestion) | 2, 4–13 |
