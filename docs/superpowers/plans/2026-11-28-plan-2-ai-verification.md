# Plan 2 — AI Photo Verification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every sampled pothole report gets its photo checked by a cheap vision model in the background; the result sets the pothole's `aiVerdict` and feeds the priority score, without ever blocking ingestion or changing ticket status.

**Architecture:** Ingestion inserts an `AiAnalysis` row (status `PENDING`) inside the same transaction as `placeReport` when the sampling rule matches. An in-process worker started from `server/src/index.ts` claims due rows with `FOR UPDATE SKIP LOCKED` (as a short lease, so no transaction stays open during the API call), downscales the photo to ≤512 px JPEG, calls a provider-agnostic `VisionAnalyzer` (OpenAI / Anthropic / Noop adapters behind a registry), validates the JSON with the shared Zod `AiResult` schema, then — under the pothole row lock — stores the result, recomputes `aiVerdict` (spec 4.4) and `priorityScore` (`computePriority`), and writes an `AI_ANALYZED` audit event. Failures back off 1 min → 5 min and become `FAILED` after 3 attempts; permanent errors (AI disabled, HTTP 400/401/403/404/422) fail immediately. An optional `onAnalyzed` callback is the hook Plan 3 wires to SSE.

**Tech Stack:** Node 22, TypeScript 5.9, Express 5, Prisma 6 + PostgreSQL 18/PostGIS, Zod 4, sharp, `openai` 7.x (Responses API: `input_image` with `detail: "low"`, `text.format` JSON schema, `reasoning.effort`), `@anthropic-ai/sdk` 1.x (base64 `image` block, `output_config.format` JSON schema, `output_config.effort`), Vitest 5, Supertest.

**Spec:** `docs/superpowers/specs/2026-11-28-pothole-portal-design.md` (sections 3 `AiAnalysis`, 4.1 missing-peakG rule, 4.4, 7, 9 "AI failures degrade to UNAVAILABLE").

**Builds on:** Plan 1 (`docs/superpowers/plans/2026-11-28-plan-1-backend-ingestion.md`), branch `feat/backend-ingestion`.

**Follow-up plans (not in this plan):** 3 Portal API (auth, tickets, transitions, admin CRUD, SSE — wires `onAnalyzed` to the `ai.analyzed` event) · 4 Simulator · 5 Web portal · 6 Dokploy deployment.

**Conventions**
- Start a new branch `feat/ai-verification` from `feat/backend-ingestion` (use superpowers:using-git-worktrees if working in a separate worktree).
- Run all commands from the repo root in **Git Bash** unless a step says `cd server`. (PowerShell's `>` writes UTF-16 and would corrupt the migration file in Task 3.)
- Workspace flags use the package **name**: `-w @pothole/server`, `-w @pothole/shared`.
- TypeScript uses `moduleResolution: "Bundler"`; imports have **no** file extensions. Runtime is `tsx`; tests are Vitest; `tsc` is type-check only.
- Docker Desktop must be running and `npm run db:up` done (PostGIS 18 on `localhost:5433`, databases `pothole` and `pothole_test`).
- `server/.env` is git-ignored and holds secrets: never print, `cat`, or commit it. Edit it only by hand.
- **No test ever calls a real AI API.** Adapters get mocked SDK clients; the worker gets a fake analyzer.

**Cost-first defaults (user requirement)**
| Lever | Value |
|---|---|
| Provider / model | `AI_PROVIDER=openai`, `AI_MODEL` default `gpt-5.4-nano` (anthropic default `claude-haiku-5-5`) |
| Image | Downscaled to ≤512 px JPEG q80 before sending; OpenAI `detail: "low"` |
| Reasoning | OpenAI `reasoning.effort` = `AI_REASONING_EFFORT` (default `none`, the only "off" value gpt-5.4-nano accepts); Anthropic `thinking: disabled` + `effort: "low"` |
| Output | Strict JSON schema, `max_output_tokens` / `max_tokens` = 400, one-sentence description |
| Prompt | Classification only; explicitly forbids estimating dimensions |
| Sampling | First report of a pothole, every 5th report, and the next report after a `POOR`/`UNUSABLE` photo (only if nothing is already pending) |
| Retries | SDK `maxRetries: 1`; worker max 3 attempts; permanent errors never retried |
| Privacy | OpenAI `store: false` |

---

## File Structure

```
shared/
  src/ai-result.ts                Zod AiResult (validated model output) — NEW
  src/ai-result.test.ts           — NEW
  src/index.ts                    + export ai-result — MODIFY
server/
  package.json                    + openai, @anthropic-ai/sdk deps, ai:try script — MODIFY
  .env.example                    + AI_* vars — MODIFY
  prisma/schema.prisma            + AiStatus/DamageType/PhotoQuality enums, AiAnalysis model — MODIFY
  prisma/migrations/20261128020000_ai_analysis/migration.sql — NEW (generated)
  scripts/ai-try.ts               manual one-shot analyzer run (prints result + tokens) — NEW
  src/index.ts                    build analyzer, start/stop worker — MODIFY
  src/config/env.ts               + AI_PROVIDER, AI_MODEL, AI_API_KEY, AI_TIMEOUT_MS, AI_REASONING_EFFORT — MODIFY
  src/config/env.test.ts          — NEW
  src/config/ai.ts                thresholds, sampling, worker timings, default models — NEW
  src/domain/ai-verdict.ts        aggregateVerdict (spec 4.4, pure) — NEW
  src/domain/ai-verdict.test.ts   — NEW
  src/ai/analyzer.ts              VisionAnalyzer interface, error classes, parseAiResult — NEW
  src/ai/analyzer.test.ts         — NEW
  src/ai/json-schema.ts           JSON schema sent to providers (derived from AiResult enums) — NEW
  src/ai/json-schema.test.ts      — NEW
  src/ai/image.ts                 prepareImage: ≤512 px JPEG — NEW
  src/ai/image.test.ts            — NEW
  src/ai/prompt.ts                SYSTEM_PROMPT + describeContext — NEW
  src/ai/prompt.test.ts           — NEW
  src/ai/openai-analyzer.ts       OpenAIAnalyzer (Responses API) — NEW
  src/ai/openai-analyzer.test.ts  — NEW (mocked client)
  src/ai/anthropic-analyzer.ts    AnthropicAnalyzer (Messages API) — NEW
  src/ai/anthropic-analyzer.test.ts — NEW (mocked client)
  src/ai/noop-analyzer.ts         NoopAnalyzer (AI_PROVIDER=none) — NEW
  src/ai/registry.ts              resolveAiConfig + createAnalyzer — NEW
  src/ai/registry.test.ts         — NEW
  src/ai/sampling.ts              shouldAnalyze (pure) + enqueueIfSampled (tx) — NEW
  src/ai/sampling.test.ts         — NEW
  src/ai/worker.ts                runAiWorkerOnce + startAiWorker — NEW
  src/ingest/ingest-report.ts     enqueue inside the placeReport transaction — MODIFY
  src/http/app.ts                 AppDeps.ai — MODIFY
  src/http/routes/device.ts       pass deps.ai to ingestReport — MODIFY
  test/helpers/db.ts              truncate AiAnalysis — MODIFY
  test/helpers/app.ts             makeApp passes a test AI target — MODIFY
  test/helpers/ai.ts              fake analyzers + helpers — NEW
  test/integration/schema.test.ts + AiAnalysis uniqueness test — MODIFY
  test/integration/ai-enqueue.test.ts  sampling through the real ingest endpoint — NEW
  test/integration/ai-worker.test.ts   worker success/retry/backoff/failed/noop — NEW
README.md                         AI section + privacy note — MODIFY
```

**Interfaces fixed by this plan (later tasks and Plan 3 rely on these names):**
- `@pothole/shared`: `AiResult` (Zod schema + type).
- `server/src/ai/analyzer.ts`: `SensorContext`, `AnalyzeInput`, `AiUsage`, `AnalyzeOutput`, `VisionAnalyzer`, `PermanentAiError`, `InvalidAiOutputError`, `isPermanentAiError`, `parseAiResult`.
- `server/src/ai/registry.ts`: `AiConfig`, `resolveAiConfig(env)`, `createAnalyzer(config)`.
- `server/src/ai/worker.ts`: `AiWorkerDeps`, `AiAnalyzedEvent`, `runAiWorkerOnce(deps)`, `startAiWorker(deps, opts)` → `{ stop(): Promise<void> }`.
- `server/src/http/app.ts`: `AppDeps.ai: { provider: string; model: string }`.

> Note for whoever merges with `feat/web-portal`: that branch adds `shared/src/portal-api.ts`, which exports `DamageType`, `PhotoQuality`, `SeverityLevel`. To avoid duplicate `export *` names, `shared/src/ai-result.ts` exports **only** `AiResult`. Both branches append one line to `shared/src/index.ts`; keep both lines.

---

### Task 1: Shared `AiResult` schema

**Files:**
- Create: `shared/src/ai-result.ts`, `shared/src/ai-result.test.ts`
- Modify: `shared/src/index.ts`

- [ ] **Step 1: Write the failing test `shared/src/ai-result.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { AiResult } from "./ai-result";

const valid = {
  isPothole: true,
  confidence: 0.92,
  damageType: "POTHOLE",
  visualSeverity: "HIGH",
  photoQuality: "GOOD",
  description: "Deep pothole in the left wheel track.",
};

describe("AiResult", () => {
  it("accepts a valid result", () => {
    expect(AiResult.parse(valid)).toEqual(valid);
  });

  it("rejects confidence outside 0..1", () => {
    expect(AiResult.safeParse({ ...valid, confidence: 1.5 }).success).toBe(false);
    expect(AiResult.safeParse({ ...valid, confidence: -0.1 }).success).toBe(false);
  });

  it("rejects unknown enum values", () => {
    expect(AiResult.safeParse({ ...valid, damageType: "CRATER" }).success).toBe(false);
    expect(AiResult.safeParse({ ...valid, photoQuality: "OK" }).success).toBe(false);
    expect(AiResult.safeParse({ ...valid, visualSeverity: "EXTREME" }).success).toBe(false);
  });

  it("rejects missing fields and extra fields", () => {
    const { description: _d, ...missing } = valid;
    expect(AiResult.safeParse(missing).success).toBe(false);
    expect(AiResult.safeParse({ ...valid, lengthCm: 40 }).success).toBe(false);
  });

  it("rejects an over-long description", () => {
    expect(AiResult.safeParse({ ...valid, description: "x".repeat(1001) }).success).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @pothole/shared -- ai-result`
Expected: FAIL — `Failed to resolve import "./ai-result"`.

- [ ] **Step 3: Create `shared/src/ai-result.ts`**

```ts
import { z } from "zod";

/**
 * What a vision model must return for one report photo (spec section 7).
 * Anything that does not parse is treated as a failed analysis, never guessed.
 * Only `AiResult` is exported: shared/src/portal-api.ts (web branch) owns the enum names.
 */
export const AiResult = z.strictObject({
  isPothole: z.boolean(),
  confidence: z.number().min(0).max(1),
  damageType: z.enum(["POTHOLE", "CRACK", "DEPRESSION", "PATCH_FAILURE", "SPEED_BUMP", "MANHOLE", "OTHER", "NONE"]),
  visualSeverity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
  photoQuality: z.enum(["GOOD", "POOR", "UNUSABLE"]),
  description: z.string().max(1000),
});
export type AiResult = z.infer<typeof AiResult>;
```

- [ ] **Step 4: Export it from `shared/src/index.ts`**

Replace the file with:
```ts
export * from "./device-report";
export * from "./ai-result";
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm test -w @pothole/shared`
Expected: PASS (device-report tests + 5 ai-result tests).

- [ ] **Step 6: Commit**

```bash
git add shared/src/ai-result.ts shared/src/ai-result.test.ts shared/src/index.ts
git commit -m "feat(shared): add AiResult schema for vision model output"
```

---

### Task 2: AI configuration and environment

**Files:**
- Create: `server/src/config/ai.ts`, `server/src/config/env.test.ts`
- Modify: `server/src/config/env.ts`, `server/.env.example`

- [ ] **Step 1: Write the failing test `server/src/config/env.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { loadEnv } from "./env";

const base = { DATABASE_URL: "postgresql://x" };

describe("loadEnv AI settings", () => {
  it("defaults to AI disabled", () => {
    const env = loadEnv(base);
    expect(env.AI_PROVIDER).toBe("none");
    expect(env.AI_MODEL).toBeUndefined();
    expect(env.AI_API_KEY).toBeUndefined();
    expect(env.AI_TIMEOUT_MS).toBe(30_000);
    expect(env.AI_REASONING_EFFORT).toBe("none");
  });

  it("treats empty AI_MODEL / AI_API_KEY as unset", () => {
    const env = loadEnv({ ...base, AI_MODEL: "", AI_API_KEY: "" });
    expect(env.AI_MODEL).toBeUndefined();
    expect(env.AI_API_KEY).toBeUndefined();
  });

  it("requires AI_API_KEY when a provider is enabled", () => {
    expect(() => loadEnv({ ...base, AI_PROVIDER: "openai" })).toThrow(/AI_API_KEY/);
    expect(loadEnv({ ...base, AI_PROVIDER: "openai", AI_API_KEY: "sk-test" }).AI_PROVIDER).toBe("openai");
  });

  it("rejects unknown providers", () => {
    expect(() => loadEnv({ ...base, AI_PROVIDER: "gemini", AI_API_KEY: "k" })).toThrow();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @pothole/server -- src/config/env.test.ts`
Expected: FAIL — `expected undefined to be 'none'` (and similar).

- [ ] **Step 3: Replace `server/src/config/env.ts`**

```ts
import { z } from "zod";

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v ? v : undefined));

const Env = z
  .object({
    DATABASE_URL: z.string().min(1),
    PORT: z.coerce.number().int().default(3000),
    PHOTO_DIR: z.string().default("./data/photos"),
    LOG_LEVEL: z.string().default("info"),
    DEVICE_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(60),
    AI_PROVIDER: z.enum(["openai", "anthropic", "none"]).default("none"),
    AI_MODEL: optionalString,
    AI_API_KEY: optionalString,
    AI_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
    /** OpenAI only. gpt-5.4-nano accepts none|low|medium|high|xhigh; older gpt-5 models use minimal. */
    AI_REASONING_EFFORT: z.enum(["none", "minimal", "low", "medium", "high"]).default("none"),
  })
  .superRefine((env, ctx) => {
    if (env.AI_PROVIDER !== "none" && !env.AI_API_KEY) {
      ctx.addIssue({ code: "custom", path: ["AI_API_KEY"], message: "AI_API_KEY is required when AI_PROVIDER is not none" });
    }
  });

export type Env = z.infer<typeof Env>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return Env.parse(source);
}
```

- [ ] **Step 4: Create `server/src/config/ai.ts`**

```ts
/** AI verification tuning (spec 4.4 and 7). Cost-first defaults. */
export const ai = {
  defaultModels: { openai: "gpt-5.4-nano", anthropic: "claude-haiku-5-5", none: "none" },
  verdict: {
    confidenceThreshold: 0.7,
    /** Sensor vs visual severity this many levels apart → NEEDS_REVIEW. */
    severityMismatchLevels: 2,
  },
  sampling: { everyNthReport: 5 },
  request: { maxImagePx: 512, jpegQuality: 80, maxOutputTokens: 400, sdkMaxRetries: 1 },
  worker: {
    concurrency: 2,
    pollIntervalMs: 5_000,
    /** A claimed job is invisible to other pollers for this long (covers crashes mid-call). */
    leaseMs: 10 * 60_000,
    maxAttempts: 3,
    /** Delay after failed attempt n is retryDelaysMs[n - 1]. */
    retryDelaysMs: [60_000, 5 * 60_000],
  },
} as const;
```

- [ ] **Step 5: Append to `server/.env.example`**

```bash
# AI photo verification. none = disabled (every analysis ends FAILED -> aiVerdict UNAVAILABLE, no API calls).
# Deployment uses openai. Photos are sent to the configured provider.
AI_PROVIDER=none
# Empty = provider default (openai: gpt-5.4-nano, anthropic: claude-haiku-5-5)
AI_MODEL=
AI_API_KEY=
AI_TIMEOUT_MS=30000
# OpenAI only: reasoning effort (none = cheapest; use minimal for older gpt-5 models)
AI_REASONING_EFFORT=none
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `npm test -w @pothole/server -- src/config/env.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 7: Commit**

```bash
git add server/src/config/env.ts server/src/config/env.test.ts server/src/config/ai.ts server/.env.example
git commit -m "feat(server): add AI provider configuration"
```

---

### Task 3: `AiAnalysis` model and migration

**Files:**
- Modify: `server/prisma/schema.prisma`, `server/test/helpers/db.ts`, `server/test/integration/schema.test.ts`
- Create: `server/prisma/migrations/20261128020000_ai_analysis/migration.sql` (generated)

**Migration approach (decided):** generate the SQL with `prisma migrate diff --from-schema-datamodel <committed schema> --to-schema-datamodel <new schema> --script`. This is schema-to-schema, needs no database or shadow DB, so it can never emit statements for PostGIS-owned objects (`spatial_ref_sys`, extension functions) — the same reason Plan 1 used `migrate diff`. (`prisma migrate dev` is not used: it refuses to run in non-interactive shells such as agent sessions.) We then apply it with `migrate deploy` and run a drift check against the live dev DB.

- [ ] **Step 1: Write the failing schema test** — append inside the `describe("database schema", …)` block of `server/test/integration/schema.test.ts`:

```ts
  it("allows one AI analysis per report and cascades on report delete", async () => {
    const device = await prisma.device.create({ data: { name: "d", apiKeyHash: "h2" } });
    const report = await prisma.report.create({
      data: {
        clientReportId: "r1",
        deviceId: device.id,
        capturedAt: new Date(),
        lat: 3.1,
        lng: 101.6,
        trigger: "ACCEL_SPIKE",
        severityScore: 1,
        severityLevel: "LOW",
        photoPath: "a.jpg",
        thumbPath: "a_thumb.jpg",
      },
    });
    const a = await prisma.aiAnalysis.create({ data: { reportId: report.id, provider: "openai", model: "gpt-5.4-nano" } });
    expect(a).toMatchObject({ status: "PENDING", attempts: 0, isPothole: null, analyzedAt: null });
    await expect(
      prisma.aiAnalysis.create({ data: { reportId: report.id, provider: "openai", model: "gpt-5.4-nano" } }),
    ).rejects.toMatchObject({ code: "P2002" });

    await prisma.report.delete({ where: { id: report.id } });
    expect(await prisma.aiAnalysis.count()).toBe(0);
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @pothole/server -- test/integration/schema.test.ts`
Expected: FAIL — TypeScript/runtime error `Cannot read properties of undefined (reading 'create')` (`prisma.aiAnalysis` does not exist yet).

- [ ] **Step 3: Edit `server/prisma/schema.prisma`**

Add these enums directly after `enum AuditAction { … }`:
```prisma
enum AiStatus {
  PENDING
  DONE
  FAILED
}

enum DamageType {
  POTHOLE
  CRACK
  DEPRESSION
  PATCH_FAILURE
  SPEED_BUMP
  MANHOLE
  OTHER
  NONE
}

enum PhotoQuality {
  GOOD
  POOR
  UNUSABLE
}
```

In `model Report`, add this line directly after `suppressed            Boolean            @default(false)`:
```prisma
  aiAnalysis            AiAnalysis?
```

Append this model at the end of the file:
```prisma
model AiAnalysis {
  id             String         @id @default(uuid())
  reportId       String         @unique
  report         Report         @relation(fields: [reportId], references: [id], onDelete: Cascade)
  provider       String
  model          String
  status         AiStatus       @default(PENDING)
  attempts       Int            @default(0)
  nextAttemptAt  DateTime       @default(now())
  isPothole      Boolean?
  confidence     Float?
  damageType     DamageType?
  visualSeverity SeverityLevel?
  photoQuality   PhotoQuality?
  description    String?
  rawResponse    Json?
  lastError      String?
  analyzedAt     DateTime?
  createdAt      DateTime       @default(now())
  updatedAt      DateTime       @updatedAt

  @@index([status, nextAttemptAt])
}
```

(`lastError` is not in spec section 3; it keeps the last failure message so a dispatcher/developer can see why an analysis FAILED.)

- [ ] **Step 4: Format and validate the schema**

Run:
```bash
cd server
npx prisma format
npx prisma validate
cd ..
```
Expected: `Formatted prisma/schema.prisma` and `The schema at prisma/schema.prisma is valid 🚀`.

- [ ] **Step 5: Generate the migration SQL**

Run (Git Bash; the old schema comes from the last commit, written outside the repo):
```bash
cd server
git show HEAD:server/prisma/schema.prisma > /tmp/schema-before.prisma
mkdir -p prisma/migrations/20261128020000_ai_analysis
npx prisma migrate diff \
  --from-schema-datamodel /tmp/schema-before.prisma \
  --to-schema-datamodel prisma/schema.prisma \
  --script > prisma/migrations/20261128020000_ai_analysis/migration.sql
rm /tmp/schema-before.prisma
cat prisma/migrations/20261128020000_ai_analysis/migration.sql
cd ..
```
Expected: the SQL contains exactly these statements (column order may differ):
- `CREATE TYPE "AiStatus" AS ENUM ('PENDING', 'DONE', 'FAILED');`
- `CREATE TYPE "DamageType" AS ENUM (...)`, `CREATE TYPE "PhotoQuality" AS ENUM (...)`
- `CREATE TABLE "AiAnalysis" (...)`
- `CREATE UNIQUE INDEX "AiAnalysis_reportId_key" ...` and `CREATE INDEX "AiAnalysis_status_nextAttemptAt_idx" ...`
- `ALTER TABLE "AiAnalysis" ADD CONSTRAINT "AiAnalysis_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "Report"("id") ON DELETE CASCADE ON UPDATE CASCADE;`

Then verify nothing destructive slipped in:
```bash
grep -n -i -E "DROP|spatial_ref_sys|EXTENSION" server/prisma/migrations/20261128020000_ai_analysis/migration.sql
```
Expected: no output. If anything prints, delete those statements from `migration.sql` before continuing.

- [ ] **Step 6: Regenerate the client and apply to the dev database**

Run:
```bash
npm run postinstall -w @pothole/server
npm run db:migrate -w @pothole/server
```
Expected: `✔ Generated Prisma Client`, then `Applying migration 20261128020000_ai_analysis` and `All migrations have been successfully applied.`

- [ ] **Step 7: Drift check against the live dev DB (must be clean)**

Run:
```bash
cd server
npx prisma migrate diff --from-url "postgresql://pothole:pothole@localhost:5433/pothole" --to-schema-datamodel prisma/schema.prisma --exit-code
echo "exit=$?"
cd ..
```
Expected: `No difference detected.` and `exit=0`. (This URL is the local docker dev DB from `.env.example`, not a secret.)

- [ ] **Step 8: Truncate the new table in tests** — replace `server/test/helpers/db.ts` with:

```ts
import { PrismaClient } from "@prisma/client";
import { TEST_DATABASE_URL } from "../test-env";

export const prisma = new PrismaClient({ datasourceUrl: TEST_DATABASE_URL });

export async function resetDb() {
  await prisma.$executeRawUnsafe(
    `TRUNCATE "AiAnalysis", "AuditEvent", "Report", "Pothole", "Device", "IgnoreZone", "Zone", "User" CASCADE`,
  );
}
```

- [ ] **Step 9: Run all server tests**

Run: `npm test -w @pothole/server`
Expected: global setup applies `20261128020000_ai_analysis` to `pothole_test`; all tests PASS including the new schema test.

- [ ] **Step 10: Commit**

```bash
git add server/prisma/schema.prisma server/prisma/migrations/20261128020000_ai_analysis server/test/helpers/db.ts server/test/integration/schema.test.ts
git commit -m "feat(server): add AiAnalysis model and migration"
```

---

### Task 4: AI verdict aggregation (spec 4.4)

**Files:**
- Create: `server/src/domain/ai-verdict.ts`, `server/src/domain/ai-verdict.test.ts`

Rules, from the latest `DONE` analysis of the pothole (by `analyzedAt`):
1. `photoQuality = UNUSABLE` → `NEEDS_REVIEW`
2. `isPothole && confidence ≥ 0.7` → `CONFIRMED`, unless the sensor severity of that report and the visual severity are ≥ 2 levels apart (e.g. sensor LOW vs visual HIGH/CRITICAL, or the reverse) → `NEEDS_REVIEW`. The check is skipped when the report had no `peakG` (no sensor severity).
3. `!isPothole && confidence ≥ 0.7` → `SUSPECTED_FALSE`
4. otherwise → `NEEDS_REVIEW`

No `DONE` analysis: all analyses `FAILED` → `UNAVAILABLE`; none, or some still `PENDING` → `PENDING`.

- [ ] **Step 1: Write the failing test `server/src/domain/ai-verdict.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { aggregateVerdict, type AnalysisSnapshot } from "./ai-verdict";

function done(o: Partial<AnalysisSnapshot> = {}): AnalysisSnapshot {
  return {
    status: "DONE",
    isPothole: true,
    confidence: 0.9,
    visualSeverity: "MEDIUM",
    photoQuality: "GOOD",
    sensorSeverity: "MEDIUM",
    analyzedAt: new Date("2026-11-28T10:00:00Z"),
    ...o,
  };
}
const failed: AnalysisSnapshot = {
  status: "FAILED",
  isPothole: null,
  confidence: null,
  visualSeverity: null,
  photoQuality: null,
  sensorSeverity: "LOW",
  analyzedAt: null,
};
const pending: AnalysisSnapshot = { ...failed, status: "PENDING" };

describe("aggregateVerdict", () => {
  it("is PENDING with no analyses or only pending ones", () => {
    expect(aggregateVerdict([])).toBe("PENDING");
    expect(aggregateVerdict([pending])).toBe("PENDING");
    expect(aggregateVerdict([failed, pending])).toBe("PENDING");
  });

  it("is UNAVAILABLE when every analysis failed", () => {
    expect(aggregateVerdict([failed])).toBe("UNAVAILABLE");
    expect(aggregateVerdict([failed, failed])).toBe("UNAVAILABLE");
  });

  it("confirms a confident pothole", () => {
    expect(aggregateVerdict([done()])).toBe("CONFIRMED");
    expect(aggregateVerdict([done({ confidence: 0.7 })])).toBe("CONFIRMED");
  });

  it("flags a confident non-pothole as SUSPECTED_FALSE", () => {
    expect(aggregateVerdict([done({ isPothole: false, confidence: 0.85 })])).toBe("SUSPECTED_FALSE");
  });

  it("needs review when confidence is low either way", () => {
    expect(aggregateVerdict([done({ confidence: 0.69 })])).toBe("NEEDS_REVIEW");
    expect(aggregateVerdict([done({ isPothole: false, confidence: 0.5 })])).toBe("NEEDS_REVIEW");
  });

  it("needs review when the photo is unusable", () => {
    expect(aggregateVerdict([done({ photoQuality: "UNUSABLE" })])).toBe("NEEDS_REVIEW");
  });

  it("needs review when sensor and visual severity are 2+ levels apart", () => {
    expect(aggregateVerdict([done({ sensorSeverity: "LOW", visualSeverity: "HIGH" })])).toBe("NEEDS_REVIEW");
    expect(aggregateVerdict([done({ sensorSeverity: "CRITICAL", visualSeverity: "MEDIUM" })])).toBe("NEEDS_REVIEW");
    expect(aggregateVerdict([done({ sensorSeverity: "LOW", visualSeverity: "MEDIUM" })])).toBe("CONFIRMED");
  });

  it("skips the severity check when the report had no sensor severity", () => {
    expect(aggregateVerdict([done({ sensorSeverity: null, visualSeverity: "CRITICAL" })])).toBe("CONFIRMED");
  });

  it("uses the latest DONE analysis and ignores later failures", () => {
    const older = done({ isPothole: false, confidence: 0.9, analyzedAt: new Date("2026-11-28T09:00:00Z") });
    const newer = done({ analyzedAt: new Date("2026-11-28T11:00:00Z") });
    expect(aggregateVerdict([newer, older, failed])).toBe("CONFIRMED");
    expect(aggregateVerdict([older, failed])).toBe("SUSPECTED_FALSE");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @pothole/server -- src/domain/ai-verdict.test.ts`
Expected: FAIL — `Failed to resolve import "./ai-verdict"`.

- [ ] **Step 3: Create `server/src/domain/ai-verdict.ts`**

```ts
import { ai } from "../config/ai";
import type { AiVerdict } from "./priority";
import type { SeverityLevel } from "./severity";

export interface AnalysisSnapshot {
  status: "PENDING" | "DONE" | "FAILED";
  isPothole: boolean | null;
  confidence: number | null;
  visualSeverity: SeverityLevel | null;
  photoQuality: "GOOD" | "POOR" | "UNUSABLE" | null;
  /** Severity measured by the accelerometer for the analysed report; null when it had no peakG. */
  sensorSeverity: SeverityLevel | null;
  analyzedAt: Date | null;
}

const LEVEL: Record<SeverityLevel, number> = { LOW: 0, MEDIUM: 1, HIGH: 2, CRITICAL: 3 };

/** Pothole-level AI verdict from all analyses of its reports (spec 4.4). */
export function aggregateVerdict(analyses: AnalysisSnapshot[]): AiVerdict {
  const latest = analyses
    .filter((a) => a.status === "DONE")
    .sort((a, b) => (b.analyzedAt?.getTime() ?? 0) - (a.analyzedAt?.getTime() ?? 0))[0];

  if (!latest) {
    return analyses.length > 0 && analyses.every((a) => a.status === "FAILED") ? "UNAVAILABLE" : "PENDING";
  }
  if (latest.photoQuality === "UNUSABLE") return "NEEDS_REVIEW";

  const confident = (latest.confidence ?? 0) >= ai.verdict.confidenceThreshold;
  if (latest.isPothole && confident) {
    const mismatch =
      latest.sensorSeverity != null &&
      latest.visualSeverity != null &&
      Math.abs(LEVEL[latest.sensorSeverity] - LEVEL[latest.visualSeverity]) >= ai.verdict.severityMismatchLevels;
    return mismatch ? "NEEDS_REVIEW" : "CONFIRMED";
  }
  if (latest.isPothole === false && confident) return "SUSPECTED_FALSE";
  return "NEEDS_REVIEW";
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -w @pothole/server -- src/domain/ai-verdict.test.ts`
Expected: PASS (9 tests).

- [ ] **Step 5: Commit**

```bash
git add server/src/domain/ai-verdict.ts server/src/domain/ai-verdict.test.ts
git commit -m "feat(server): add AI verdict aggregation"
```

---

### Task 5: `VisionAnalyzer` interface, errors, output parsing and the provider JSON schema

**Files:**
- Create: `server/src/ai/analyzer.ts`, `server/src/ai/analyzer.test.ts`, `server/src/ai/json-schema.ts`, `server/src/ai/json-schema.test.ts`

The interface follows spec section 7, but `analyze` returns `{ result, usage, raw }` instead of a bare `AiResult` so the worker can store `rawResponse` and the `ai:try` script can print token usage.

The JSON schema sent to providers is hand-written (not `z.toJSONSchema`) because both providers' strict/structured modes accept only a subset of JSON Schema: every property required, `additionalProperties: false`, no numeric bounds or `maxLength`. Bounds are enforced afterwards by the Zod `AiResult`. Enum lists are taken from the Zod schema so the two cannot drift.

- [ ] **Step 1: Write the failing test `server/src/ai/json-schema.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { AiResult } from "@pothole/shared";
import { AI_RESULT_JSON_SCHEMA } from "./json-schema";

describe("AI_RESULT_JSON_SCHEMA", () => {
  it("requires exactly the AiResult fields and forbids others", () => {
    expect(AI_RESULT_JSON_SCHEMA.type).toBe("object");
    expect(AI_RESULT_JSON_SCHEMA.additionalProperties).toBe(false);
    expect([...AI_RESULT_JSON_SCHEMA.required].sort()).toEqual(Object.keys(AiResult.shape).sort());
    expect(Object.keys(AI_RESULT_JSON_SCHEMA.properties).sort()).toEqual(Object.keys(AiResult.shape).sort());
  });

  it("uses the same enum values as the Zod schema", () => {
    const p = AI_RESULT_JSON_SCHEMA.properties;
    expect(p.damageType.enum).toEqual(AiResult.shape.damageType.options);
    expect(p.visualSeverity.enum).toEqual(AiResult.shape.visualSeverity.options);
    expect(p.photoQuality.enum).toEqual(AiResult.shape.photoQuality.options);
  });
});
```

- [ ] **Step 2: Write the failing test `server/src/ai/analyzer.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { InvalidAiOutputError, PermanentAiError, describeError, isPermanentAiError, parseAiResult } from "./analyzer";

const valid = {
  isPothole: false,
  confidence: 0.8,
  damageType: "MANHOLE",
  visualSeverity: "LOW",
  photoQuality: "POOR",
  description: "Manhole cover, no pothole.",
};

describe("parseAiResult", () => {
  it("parses valid JSON text", () => {
    expect(parseAiResult(JSON.stringify(valid))).toEqual(valid);
  });

  it("throws InvalidAiOutputError on non-JSON text", () => {
    expect(() => parseAiResult("I think it is a pothole")).toThrow(InvalidAiOutputError);
    expect(() => parseAiResult("")).toThrow(InvalidAiOutputError);
  });

  it("throws InvalidAiOutputError when JSON does not match the schema", () => {
    expect(() => parseAiResult(JSON.stringify({ ...valid, confidence: 2 }))).toThrow(InvalidAiOutputError);
    expect(() => parseAiResult(JSON.stringify({ ...valid, widthCm: 30 }))).toThrow(InvalidAiOutputError);
  });
});

describe("isPermanentAiError", () => {
  it("is true for PermanentAiError and client HTTP errors", () => {
    expect(isPermanentAiError(new PermanentAiError("disabled"))).toBe(true);
    for (const status of [400, 401, 403, 404, 422]) {
      expect(isPermanentAiError(Object.assign(new Error("x"), { status }))).toBe(true);
    }
  });

  it("is false for transient and unknown errors", () => {
    expect(isPermanentAiError(new Error("network"))).toBe(false);
    expect(isPermanentAiError(new InvalidAiOutputError("bad json"))).toBe(false);
    for (const status of [408, 409, 429, 500, 503]) {
      expect(isPermanentAiError(Object.assign(new Error("x"), { status }))).toBe(false);
    }
    expect(isPermanentAiError(null)).toBe(false);
  });
});

describe("describeError", () => {
  it("redacts key-like tokens and truncates", () => {
    const err = Object.assign(new Error("Incorrect API key provided: sk-proj-****abcd. See docs."), { status: 401 });
    const text = describeError(err);
    expect(text).toBe("Error: Incorrect API key provided: [redacted-key] See docs.");
    expect(describeError(new Error("x".repeat(600)))).toHaveLength(500);
    expect(describeError("plain")).toBe("plain");
  });
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `npm test -w @pothole/server -- src/ai/`
Expected: FAIL — `Failed to resolve import "./json-schema"` and `"./analyzer"`.

- [ ] **Step 4: Create `server/src/ai/json-schema.ts`**

```ts
import { AiResult } from "@pothole/shared";

/** JSON schema given to providers' structured-output modes. Bounds are checked later by Zod. */
export const AI_RESULT_JSON_SCHEMA = {
  type: "object",
  properties: {
    isPothole: { type: "boolean" },
    confidence: { type: "number", description: "0 to 1: how sure you are about isPothole" },
    damageType: { type: "string", enum: AiResult.shape.damageType.options },
    visualSeverity: { type: "string", enum: AiResult.shape.visualSeverity.options },
    photoQuality: { type: "string", enum: AiResult.shape.photoQuality.options },
    description: { type: "string", description: "One short sentence" },
  },
  required: ["isPothole", "confidence", "damageType", "visualSeverity", "photoQuality", "description"],
  additionalProperties: false,
} as const;
```

- [ ] **Step 5: Create `server/src/ai/analyzer.ts`**

```ts
import { AiResult } from "@pothole/shared";

/** Sensor readings sent with the photo as context (spec section 7). */
export interface SensorContext {
  trigger: string;
  peakG: number | null;
  speedKmh: number | null;
  lengthCm: number | null;
  widthCm: number | null;
  depthCm: number | null;
  measurementMethod: string | null;
}

export interface AnalyzeInput {
  /** Already downscaled JPEG (see prepareImage). */
  image: Buffer;
  mimeType: "image/jpeg";
  context: SensorContext;
}

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
  reasoningTokens?: number;
}

export interface AnalyzeOutput {
  result: AiResult;
  usage: AiUsage;
  /** Small JSON summary of the provider response, stored in AiAnalysis.rawResponse. */
  raw: Record<string, unknown>;
}

/** One provider adapter. Adding a provider = one file implementing this + a registry entry. */
export interface VisionAnalyzer {
  readonly provider: string;
  readonly model: string;
  analyze(input: AnalyzeInput): Promise<AnalyzeOutput>;
}

/** Retrying cannot help (AI disabled, bad request, bad key). The worker fails the job at once. */
export class PermanentAiError extends Error {
  override name = "PermanentAiError";
}

/** The model answered, but not with a valid AiResult. Retried like a transient error. */
export class InvalidAiOutputError extends Error {
  override name = "InvalidAiOutputError";
}

const PERMANENT_HTTP = new Set([400, 401, 403, 404, 422]);

/** Provider-agnostic: both SDKs' APIError classes carry a numeric `status`. */
export function isPermanentAiError(err: unknown): boolean {
  if (err instanceof PermanentAiError) return true;
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === "number" && PERMANENT_HTTP.has(status);
}

/**
 * Short, log-safe error text (stored in AiAnalysis.lastError, printed by ai:try).
 * Provider 401 messages can echo a masked key ("sk-proj-****abcd"), so key-like tokens are redacted.
 */
export function describeError(err: unknown): string {
  const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  return msg.replace(/\bsk-[A-Za-z0-9_*.-]+/g, "[redacted-key]").slice(0, 500);
}

export function parseAiResult(text: string): AiResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new InvalidAiOutputError("Model output is not JSON");
  }
  const parsed = AiResult.safeParse(json);
  if (!parsed.success) {
    throw new InvalidAiOutputError(`Model output does not match AiResult: ${parsed.error.issues[0]?.message ?? "invalid"}`);
  }
  return parsed.data;
}
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `npm test -w @pothole/server -- src/ai/`
Expected: PASS (2 json-schema tests + 6 analyzer tests).

- [ ] **Step 7: Commit**

```bash
git add server/src/ai/analyzer.ts server/src/ai/analyzer.test.ts server/src/ai/json-schema.ts server/src/ai/json-schema.test.ts
git commit -m "feat(server): add VisionAnalyzer interface and AI output parsing"
```

---

### Task 6: Image downscaling and the prompt

**Files:**
- Create: `server/src/ai/image.ts`, `server/src/ai/image.test.ts`, `server/src/ai/prompt.ts`, `server/src/ai/prompt.test.ts`

- [ ] **Step 1: Write the failing test `server/src/ai/image.test.ts`**

```ts
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { prepareImage } from "./image";

function solid(width: number, height: number, format: "jpeg" | "png") {
  return sharp({ create: { width, height, channels: 3, background: { r: 90, g: 90, b: 90 } } })[format]().toBuffer();
}

describe("prepareImage", () => {
  it("downscales the longest side to 512 px and outputs JPEG", async () => {
    const out = await prepareImage(await solid(2000, 1000, "png"));
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBe(512);
    expect(meta.height).toBe(256);
  });

  it("does not enlarge small images", async () => {
    const meta = await sharp(await prepareImage(await solid(320, 240, "jpeg"))).metadata();
    expect(meta.width).toBe(320);
    expect(meta.height).toBe(240);
  });
});
```

- [ ] **Step 2: Write the failing test `server/src/ai/prompt.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { SYSTEM_PROMPT, describeContext } from "./prompt";

describe("prompt", () => {
  it("asks for classification only and forbids inventing dimensions", () => {
    expect(SYSTEM_PROMPT).toMatch(/do not estimate or invent dimensions/i);
    expect(SYSTEM_PROMPT).toMatch(/photoQuality/);
  });

  it("describes full sensor context", () => {
    const text = describeContext({
      trigger: "ACCEL_SPIKE",
      peakG: 2.7,
      speedKmh: 32,
      lengthCm: 40,
      widthCm: 25,
      depthCm: 5,
      measurementMethod: "ULTRASONIC",
    });
    expect(text).toContain("trigger: ACCEL_SPIKE");
    expect(text).toContain("peak acceleration: 2.7 g");
    expect(text).toContain("speed: 32 km/h");
    expect(text).toContain("measured size: 40 x 25 cm, depth 5 cm (ULTRASONIC)");
  });

  it("says unknown when readings are missing", () => {
    const text = describeContext({
      trigger: "MANUAL",
      peakG: null,
      speedKmh: null,
      lengthCm: null,
      widthCm: null,
      depthCm: null,
      measurementMethod: null,
    });
    expect(text).toContain("peak acceleration: unknown");
    expect(text).toContain("speed: unknown");
    expect(text).toContain("measured size: not measured");
  });
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `npm test -w @pothole/server -- src/ai/image.test.ts src/ai/prompt.test.ts`
Expected: FAIL — `Failed to resolve import "./image"` and `"./prompt"`.

- [ ] **Step 4: Create `server/src/ai/image.ts`**

```ts
import sharp from "sharp";
import { ai } from "../config/ai";

/** Cost control: the model only ever sees a ≤512 px JPEG (spec section 7). */
export async function prepareImage(photo: Buffer): Promise<Buffer> {
  const px = ai.request.maxImagePx;
  return sharp(photo)
    .rotate()
    .resize(px, px, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: ai.request.jpegQuality })
    .toBuffer();
}
```

- [ ] **Step 5: Create `server/src/ai/prompt.ts`**

```ts
import type { SensorContext } from "./analyzer";

export const SYSTEM_PROMPT = `You check road photos taken by a vehicle-mounted pothole sensor. Classify only what is visible and answer with JSON matching the schema.
- isPothole: true only for a pothole (a hole or bowl-shaped break in the road surface). Cracks, patches, speed bumps, manhole covers, drains, shadows and puddles are not potholes.
- confidence: 0 to 1, how sure you are about isPothole.
- damageType: the main thing visible at the road surface; NONE if the road looks intact.
- visualSeverity: how dangerous the damage looks for vehicles; LOW if there is no damage.
- photoQuality: GOOD if the road surface is clearly visible, POOR if blurry, dark or partly blocked, UNUSABLE if the road surface cannot be judged.
- description: one short sentence, at most 20 words.
Do not estimate or invent dimensions. Sensor readings are context only and may be wrong.`;

const fmt = (v: number | null, unit: string) => (v == null ? "unknown" : `${v} ${unit}`);

export function describeContext(c: SensorContext): string {
  const size =
    c.lengthCm == null && c.widthCm == null && c.depthCm == null
      ? "not measured"
      : `${c.lengthCm ?? "?"} x ${c.widthCm ?? "?"} cm, depth ${c.depthCm ?? "?"} cm (${c.measurementMethod ?? "unknown method"})`;
  return [
    "Sensor context for this photo:",
    `trigger: ${c.trigger}`,
    `peak acceleration: ${fmt(c.peakG, "g")}`,
    `speed: ${fmt(c.speedKmh, "km/h")}`,
    `measured size: ${size}`,
  ].join("\n");
}
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `npm test -w @pothole/server -- src/ai/image.test.ts src/ai/prompt.test.ts`
Expected: PASS (2 + 3 tests).

- [ ] **Step 7: Commit**

```bash
git add server/src/ai/image.ts server/src/ai/image.test.ts server/src/ai/prompt.ts server/src/ai/prompt.test.ts
git commit -m "feat(server): add AI image downscaling and prompt"
```

---

### Task 7: `OpenAIAnalyzer` (Responses API)

**Files:**
- Modify: `server/package.json` (dependency)
- Create: `server/src/ai/openai-analyzer.ts`, `server/src/ai/openai-analyzer.test.ts`

API shape used (verified against `openai@7.65.0` type definitions and the OpenAI API reference):
- `client.responses.create({ model, instructions, input: [{ role: "user", content: [{ type: "input_text", text }, { type: "input_image", image_url: "data:image/jpeg;base64,…", detail: "low" }] }], text: { format: { type: "json_schema", name, strict: true, schema } }, reasoning: { effort }, max_output_tokens, store: false })`
- Response: `status` (`"completed"` | `"incomplete"` | …), `incomplete_details?.reason`, `output_text`, `usage.input_tokens`, `usage.output_tokens`, `usage.output_tokens_details.reasoning_tokens`.
- gpt-5.4-nano supports `reasoning.effort` `none` (its default) / low / medium / high / xhigh — **not** `minimal`, so the default is `none`.

The adapter takes the SDK client in its constructor (`Pick<OpenAI, "responses">`) so tests pass a mock and never reach the network.

- [ ] **Step 1: Install the SDK**

Run: `npm install -w @pothole/server openai@^7.65.0`
Expected: `added … packages`; `server/package.json` → `"openai": "^7.65.0"` under `dependencies`.

- [ ] **Step 2: Write the failing test `server/src/ai/openai-analyzer.test.ts`**

```ts
import type OpenAI from "openai";
import { describe, expect, it, vi } from "vitest";
import { InvalidAiOutputError, type AnalyzeInput } from "./analyzer";
import { OpenAIAnalyzer } from "./openai-analyzer";

const result = {
  isPothole: true,
  confidence: 0.91,
  damageType: "POTHOLE",
  visualSeverity: "HIGH",
  photoQuality: "GOOD",
  description: "Deep pothole in the lane.",
};

const input: AnalyzeInput = {
  image: Buffer.from([0xff, 0xd8, 0xff, 0x01]),
  mimeType: "image/jpeg",
  context: { trigger: "ACCEL_SPIKE", peakG: 2.7, speedKmh: 30, lengthCm: null, widthCm: null, depthCm: null, measurementMethod: null },
};

function mockClient(response: Record<string, unknown>) {
  const create = vi.fn().mockResolvedValue(response);
  return { create, client: { responses: { create } } as unknown as Pick<OpenAI, "responses"> };
}

const completed = {
  id: "resp_1",
  model: "gpt-5.4-nano-2026-03-01",
  status: "completed",
  incomplete_details: null,
  output_text: JSON.stringify(result),
  usage: { input_tokens: 180, output_tokens: 45, output_tokens_details: { reasoning_tokens: 0 } },
};

describe("OpenAIAnalyzer", () => {
  it("sends a cost-minimal request and returns the parsed result with usage", async () => {
    const { create, client } = mockClient(completed);
    const analyzer = new OpenAIAnalyzer({ client, model: "gpt-5.4-nano", reasoningEffort: "none" });

    const out = await analyzer.analyze(input);

    expect(analyzer.provider).toBe("openai");
    expect(analyzer.model).toBe("gpt-5.4-nano");
    expect(out.result).toEqual(result);
    expect(out.usage).toEqual({ inputTokens: 180, outputTokens: 45, reasoningTokens: 0 });
    expect(out.raw).toMatchObject({ id: "resp_1", status: "completed", output_text: completed.output_text });

    const body = create.mock.calls[0][0];
    expect(body.model).toBe("gpt-5.4-nano");
    expect(body.store).toBe(false);
    expect(body.max_output_tokens).toBe(400);
    expect(body.reasoning).toEqual({ effort: "none" });
    expect(body.instructions).toMatch(/do not estimate or invent dimensions/i);
    expect(body.text.format).toMatchObject({ type: "json_schema", name: "pothole_check", strict: true });
    expect(body.text.format.schema.required).toContain("isPothole");
    const content = body.input[0].content;
    expect(content[0]).toMatchObject({ type: "input_text" });
    expect(content[0].text).toContain("peak acceleration: 2.7 g");
    expect(content[1]).toEqual({
      type: "input_image",
      detail: "low",
      image_url: `data:image/jpeg;base64,${input.image.toString("base64")}`,
    });
  });

  it("rejects an incomplete response", async () => {
    const { client } = mockClient({ ...completed, status: "incomplete", incomplete_details: { reason: "max_output_tokens" } });
    const analyzer = new OpenAIAnalyzer({ client, model: "gpt-5.4-nano", reasoningEffort: "none" });
    await expect(analyzer.analyze(input)).rejects.toThrow(/incomplete.*max_output_tokens/);
  });

  it("rejects output that is not a valid AiResult", async () => {
    const { client } = mockClient({ ...completed, output_text: JSON.stringify({ ...result, confidence: 3 }) });
    const analyzer = new OpenAIAnalyzer({ client, model: "gpt-5.4-nano", reasoningEffort: "none" });
    await expect(analyzer.analyze(input)).rejects.toBeInstanceOf(InvalidAiOutputError);
  });

  it("rejects an empty answer (e.g. a refusal)", async () => {
    const { client } = mockClient({ ...completed, output_text: "" });
    const analyzer = new OpenAIAnalyzer({ client, model: "gpt-5.4-nano", reasoningEffort: "none" });
    await expect(analyzer.analyze(input)).rejects.toBeInstanceOf(InvalidAiOutputError);
  });

  it("propagates SDK errors unchanged (the worker classifies them)", async () => {
    const err = Object.assign(new Error("Unauthorized"), { status: 401 });
    const create = vi.fn().mockRejectedValue(err);
    const client = { responses: { create } } as unknown as Pick<OpenAI, "responses">;
    const analyzer = new OpenAIAnalyzer({ client, model: "gpt-5.4-nano", reasoningEffort: "none" });
    await expect(analyzer.analyze(input)).rejects.toBe(err);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npm test -w @pothole/server -- src/ai/openai-analyzer.test.ts`
Expected: FAIL — `Failed to resolve import "./openai-analyzer"`.

- [ ] **Step 4: Create `server/src/ai/openai-analyzer.ts`**

```ts
import type OpenAI from "openai";
import type { ResponseCreateParamsNonStreaming } from "openai/resources/responses/responses";
import { ai } from "../config/ai";
import { parseAiResult, type AnalyzeInput, type AnalyzeOutput, type VisionAnalyzer } from "./analyzer";
import { AI_RESULT_JSON_SCHEMA } from "./json-schema";
import { SYSTEM_PROMPT, describeContext } from "./prompt";

export type OpenAIReasoningEffort = "none" | "minimal" | "low" | "medium" | "high";

export interface OpenAIAnalyzerOptions {
  client: Pick<OpenAI, "responses">;
  model: string;
  reasoningEffort: OpenAIReasoningEffort;
}

export class OpenAIAnalyzer implements VisionAnalyzer {
  readonly provider = "openai";
  readonly model: string;
  private readonly client: Pick<OpenAI, "responses">;
  private readonly reasoningEffort: OpenAIReasoningEffort;

  constructor(opts: OpenAIAnalyzerOptions) {
    this.client = opts.client;
    this.model = opts.model;
    this.reasoningEffort = opts.reasoningEffort;
  }

  async analyze(input: AnalyzeInput): Promise<AnalyzeOutput> {
    const body: ResponseCreateParamsNonStreaming = {
      model: this.model,
      instructions: SYSTEM_PROMPT,
      input: [
        {
          role: "user",
          content: [
            { type: "input_text", text: describeContext(input.context) },
            {
              type: "input_image",
              detail: "low",
              image_url: `data:${input.mimeType};base64,${input.image.toString("base64")}`,
            },
          ],
        },
      ],
      text: { format: { type: "json_schema", name: "pothole_check", strict: true, schema: AI_RESULT_JSON_SCHEMA } },
      reasoning: { effort: this.reasoningEffort },
      max_output_tokens: ai.request.maxOutputTokens,
      store: false,
    };

    const res = await this.client.responses.create(body);
    if (res.status !== "completed") {
      throw new Error(`OpenAI response ${res.status}: ${res.incomplete_details?.reason ?? "unknown reason"}`);
    }
    const usage = {
      inputTokens: res.usage?.input_tokens ?? 0,
      outputTokens: res.usage?.output_tokens ?? 0,
      reasoningTokens: res.usage?.output_tokens_details?.reasoning_tokens ?? 0,
    };
    return {
      result: parseAiResult(res.output_text),
      usage,
      raw: { id: res.id, model: res.model, status: res.status, usage: res.usage ?? null, output_text: res.output_text },
    };
  }
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npm test -w @pothole/server -- src/ai/openai-analyzer.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 6: Type-check**

Run: `npm run typecheck -w @pothole/server`
Expected: exits 0. (If `tsc` reports that a property such as `detail` or `reasoning` has a different name in the installed SDK version, look it up in `node_modules/openai/resources/responses/responses.d.ts` and adjust; do not cast to `any`.)

- [ ] **Step 7: Commit**

```bash
git add server/package.json package-lock.json server/src/ai/openai-analyzer.ts server/src/ai/openai-analyzer.test.ts
git commit -m "feat(server): add OpenAI vision analyzer"
```

---

### Task 8: `AnthropicAnalyzer` (Messages API)

**Files:**
- Modify: `server/package.json` (dependency)
- Create: `server/src/ai/anthropic-analyzer.ts`, `server/src/ai/anthropic-analyzer.test.ts`

API shape used (verified against `@anthropic-ai/sdk@1.14.0` type definitions and the Claude API docs):
- `client.messages.create({ model, max_tokens, system, thinking: { type: "disabled" }, output_config: { effort: "low", format: { type: "json_schema", schema } }, messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data } }, { type: "text", text }] }] })`
- Response: `stop_reason` (`"end_turn"` on success; `"refusal"` / `"max_tokens"` are failures), `content[]` with `{ type: "text", text }`, `usage.input_tokens`, `usage.output_tokens`.
- Claude Haiku 5.5 runs adaptive thinking by default with effort `medium`; `thinking: { type: "disabled" }` is accepted at effort `high` or below, so `low` + disabled is the cheapest valid combination.

- [ ] **Step 1: Install the SDK**

Run: `npm install -w @pothole/server @anthropic-ai/sdk@^1.14.0`
Expected: `server/package.json` → `"@anthropic-ai/sdk": "^1.14.0"` under `dependencies`.

- [ ] **Step 2: Write the failing test `server/src/ai/anthropic-analyzer.test.ts`**

```ts
import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import { InvalidAiOutputError, type AnalyzeInput } from "./analyzer";
import { AnthropicAnalyzer } from "./anthropic-analyzer";

const result = {
  isPothole: false,
  confidence: 0.88,
  damageType: "SPEED_BUMP",
  visualSeverity: "LOW",
  photoQuality: "GOOD",
  description: "Painted speed bump, no pothole.",
};

const input: AnalyzeInput = {
  image: Buffer.from([0xff, 0xd8, 0xff, 0x02]),
  mimeType: "image/jpeg",
  context: { trigger: "ACCEL_SPIKE", peakG: 1.9, speedKmh: 25, lengthCm: null, widthCm: null, depthCm: null, measurementMethod: null },
};

const ok = {
  id: "msg_1",
  model: "claude-haiku-5-5",
  stop_reason: "end_turn",
  content: [{ type: "text", text: JSON.stringify(result) }],
  usage: { input_tokens: 300, output_tokens: 50 },
};

function mockClient(response: Record<string, unknown>) {
  const create = vi.fn().mockResolvedValue(response);
  return { create, client: { messages: { create } } as unknown as Pick<Anthropic, "messages"> };
}

describe("AnthropicAnalyzer", () => {
  it("sends a cost-minimal request and returns the parsed result with usage", async () => {
    const { create, client } = mockClient(ok);
    const analyzer = new AnthropicAnalyzer({ client, model: "claude-haiku-5-5" });

    const out = await analyzer.analyze(input);

    expect(analyzer.provider).toBe("anthropic");
    expect(out.result).toEqual(result);
    expect(out.usage).toEqual({ inputTokens: 300, outputTokens: 50 });
    expect(out.raw).toMatchObject({ id: "msg_1", stop_reason: "end_turn" });

    const body = create.mock.calls[0][0];
    expect(body.model).toBe("claude-haiku-5-5");
    expect(body.max_tokens).toBe(400);
    expect(body.thinking).toEqual({ type: "disabled" });
    expect(body.output_config.effort).toBe("low");
    expect(body.output_config.format.type).toBe("json_schema");
    expect(body.output_config.format.schema.additionalProperties).toBe(false);
    expect(body.system).toMatch(/do not estimate or invent dimensions/i);
    const content = body.messages[0].content;
    expect(content[0]).toEqual({
      type: "image",
      source: { type: "base64", media_type: "image/jpeg", data: input.image.toString("base64") },
    });
    expect(content[1].type).toBe("text");
    expect(content[1].text).toContain("speed: 25 km/h");
  });

  it("rejects a refusal or truncated answer", async () => {
    for (const stop_reason of ["refusal", "max_tokens"]) {
      const { client } = mockClient({ ...ok, stop_reason });
      const analyzer = new AnthropicAnalyzer({ client, model: "claude-haiku-5-5" });
      await expect(analyzer.analyze(input)).rejects.toThrow(new RegExp(stop_reason));
    }
  });

  it("rejects output that is not a valid AiResult", async () => {
    const { client } = mockClient({ ...ok, content: [{ type: "text", text: "{\"isPothole\":true}" }] });
    const analyzer = new AnthropicAnalyzer({ client, model: "claude-haiku-5-5" });
    await expect(analyzer.analyze(input)).rejects.toBeInstanceOf(InvalidAiOutputError);
  });

  it("rejects a response with no text block", async () => {
    const { client } = mockClient({ ...ok, content: [] });
    const analyzer = new AnthropicAnalyzer({ client, model: "claude-haiku-5-5" });
    await expect(analyzer.analyze(input)).rejects.toBeInstanceOf(InvalidAiOutputError);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npm test -w @pothole/server -- src/ai/anthropic-analyzer.test.ts`
Expected: FAIL — `Failed to resolve import "./anthropic-analyzer"`.

- [ ] **Step 4: Create `server/src/ai/anthropic-analyzer.ts`**

```ts
import type Anthropic from "@anthropic-ai/sdk";
import { ai } from "../config/ai";
import { parseAiResult, type AnalyzeInput, type AnalyzeOutput, type VisionAnalyzer } from "./analyzer";
import { AI_RESULT_JSON_SCHEMA } from "./json-schema";
import { SYSTEM_PROMPT, describeContext } from "./prompt";

export interface AnthropicAnalyzerOptions {
  client: Pick<Anthropic, "messages">;
  model: string;
}

export class AnthropicAnalyzer implements VisionAnalyzer {
  readonly provider = "anthropic";
  readonly model: string;
  private readonly client: Pick<Anthropic, "messages">;

  constructor(opts: AnthropicAnalyzerOptions) {
    this.client = opts.client;
    this.model = opts.model;
  }

  async analyze(input: AnalyzeInput): Promise<AnalyzeOutput> {
    const body: Anthropic.MessageCreateParamsNonStreaming = {
      model: this.model,
      max_tokens: ai.request.maxOutputTokens,
      system: SYSTEM_PROMPT,
      thinking: { type: "disabled" },
      output_config: { effort: "low", format: { type: "json_schema", schema: AI_RESULT_JSON_SCHEMA } },
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: input.mimeType, data: input.image.toString("base64") } },
            { type: "text", text: describeContext(input.context) },
          ],
        },
      ],
    };

    const res = await this.client.messages.create(body);
    if (res.stop_reason !== "end_turn") {
      throw new Error(`Anthropic response stopped with ${res.stop_reason}`);
    }
    const text = res.content.find((b): b is Anthropic.TextBlock => b.type === "text")?.text ?? "";
    return {
      result: parseAiResult(text),
      usage: { inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens },
      raw: { id: res.id, model: res.model, stop_reason: res.stop_reason, usage: res.usage, text },
    };
  }
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npm test -w @pothole/server -- src/ai/anthropic-analyzer.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 6: Type-check**

Run: `npm run typecheck -w @pothole/server`
Expected: exits 0. (If `tsc` reports a renamed field in the installed SDK version, look it up in `node_modules/@anthropic-ai/sdk/resources/messages/messages.d.ts` and adjust; do not cast to `any`.)

- [ ] **Step 7: Commit**

```bash
git add server/package.json package-lock.json server/src/ai/anthropic-analyzer.ts server/src/ai/anthropic-analyzer.test.ts
git commit -m "feat(server): add Anthropic vision analyzer"
```

---

### Task 9: `NoopAnalyzer` and the analyzer registry

**Files:**
- Create: `server/src/ai/noop-analyzer.ts`, `server/src/ai/registry.ts`, `server/src/ai/registry.test.ts`

`AI_PROVIDER=none` still runs the whole pipeline: analyses are queued and the worker picks them up, but `NoopAnalyzer` throws a `PermanentAiError`, so each analysis goes straight to `FAILED` and the pothole shows `aiVerdict = UNAVAILABLE` (spec 9: "AI failures degrade to UNAVAILABLE"). No network calls are made.

- [ ] **Step 1: Write the failing test `server/src/ai/registry.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { PermanentAiError } from "./analyzer";
import { AnthropicAnalyzer } from "./anthropic-analyzer";
import { NoopAnalyzer } from "./noop-analyzer";
import { OpenAIAnalyzer } from "./openai-analyzer";
import { createAnalyzer, resolveAiConfig } from "./registry";

const env = {
  AI_PROVIDER: "none" as const,
  AI_MODEL: undefined,
  AI_API_KEY: undefined,
  AI_TIMEOUT_MS: 30_000,
  AI_REASONING_EFFORT: "none" as const,
};

describe("resolveAiConfig", () => {
  it("fills the cost-first default model per provider", () => {
    expect(resolveAiConfig({ ...env, AI_PROVIDER: "openai", AI_API_KEY: "k" }).model).toBe("gpt-5.4-nano");
    expect(resolveAiConfig({ ...env, AI_PROVIDER: "anthropic", AI_API_KEY: "k" }).model).toBe("claude-haiku-5-5");
    expect(resolveAiConfig(env).model).toBe("none");
  });

  it("keeps an explicit AI_MODEL", () => {
    expect(resolveAiConfig({ ...env, AI_PROVIDER: "openai", AI_API_KEY: "k", AI_MODEL: "gpt-5.4-mini" }).model).toBe("gpt-5.4-mini");
  });
});

describe("createAnalyzer", () => {
  it("returns a NoopAnalyzer that fails permanently when AI is disabled", async () => {
    const analyzer = createAnalyzer(resolveAiConfig(env));
    expect(analyzer).toBeInstanceOf(NoopAnalyzer);
    expect(analyzer.provider).toBe("none");
    await expect(
      analyzer.analyze({
        image: Buffer.alloc(1),
        mimeType: "image/jpeg",
        context: { trigger: "MANUAL", peakG: null, speedKmh: null, lengthCm: null, widthCm: null, depthCm: null, measurementMethod: null },
      }),
    ).rejects.toBeInstanceOf(PermanentAiError);
  });

  it("builds the OpenAI and Anthropic adapters without calling the network", () => {
    const openai = createAnalyzer(resolveAiConfig({ ...env, AI_PROVIDER: "openai", AI_API_KEY: "sk-test" }));
    expect(openai).toBeInstanceOf(OpenAIAnalyzer);
    expect(openai.model).toBe("gpt-5.4-nano");
    const anthropic = createAnalyzer(resolveAiConfig({ ...env, AI_PROVIDER: "anthropic", AI_API_KEY: "sk-ant-test" }));
    expect(anthropic).toBeInstanceOf(AnthropicAnalyzer);
  });

  it("refuses to build a real adapter without a key", () => {
    expect(() => createAnalyzer(resolveAiConfig({ ...env, AI_PROVIDER: "openai" }))).toThrow(/AI_API_KEY/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @pothole/server -- src/ai/registry.test.ts`
Expected: FAIL — `Failed to resolve import "./noop-analyzer"`.

- [ ] **Step 3: Create `server/src/ai/noop-analyzer.ts`**

```ts
import { PermanentAiError, type AnalyzeOutput, type VisionAnalyzer } from "./analyzer";

/** Used when AI_PROVIDER=none: every analysis fails at once (→ aiVerdict UNAVAILABLE), no API calls. */
export class NoopAnalyzer implements VisionAnalyzer {
  readonly provider = "none";
  readonly model = "none";

  async analyze(): Promise<AnalyzeOutput> {
    throw new PermanentAiError("AI verification is disabled (AI_PROVIDER=none)");
  }
}
```

- [ ] **Step 4: Create `server/src/ai/registry.ts`**

```ts
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { ai } from "../config/ai";
import type { Env } from "../config/env";
import type { VisionAnalyzer } from "./analyzer";
import { AnthropicAnalyzer } from "./anthropic-analyzer";
import { NoopAnalyzer } from "./noop-analyzer";
import { OpenAIAnalyzer, type OpenAIReasoningEffort } from "./openai-analyzer";

export type AiProvider = Env["AI_PROVIDER"];

export interface AiConfig {
  provider: AiProvider;
  model: string;
  apiKey: string | undefined;
  timeoutMs: number;
  reasoningEffort: OpenAIReasoningEffort;
}

type AiEnv = Pick<Env, "AI_PROVIDER" | "AI_MODEL" | "AI_API_KEY" | "AI_TIMEOUT_MS" | "AI_REASONING_EFFORT">;

export function resolveAiConfig(env: AiEnv): AiConfig {
  return {
    provider: env.AI_PROVIDER,
    model: env.AI_MODEL ?? ai.defaultModels[env.AI_PROVIDER],
    apiKey: env.AI_API_KEY,
    timeoutMs: env.AI_TIMEOUT_MS,
    reasoningEffort: env.AI_REASONING_EFFORT,
  };
}

function requireKey(c: AiConfig): string {
  if (!c.apiKey) throw new Error(`AI_API_KEY is required for AI_PROVIDER=${c.provider}`);
  return c.apiKey;
}

const factories: Record<AiProvider, (c: AiConfig) => VisionAnalyzer> = {
  openai: (c) =>
    new OpenAIAnalyzer({
      client: new OpenAI({ apiKey: requireKey(c), timeout: c.timeoutMs, maxRetries: ai.request.sdkMaxRetries }),
      model: c.model,
      reasoningEffort: c.reasoningEffort,
    }),
  anthropic: (c) =>
    new AnthropicAnalyzer({
      client: new Anthropic({ apiKey: requireKey(c), timeout: c.timeoutMs, maxRetries: ai.request.sdkMaxRetries }),
      model: c.model,
    }),
  none: () => new NoopAnalyzer(),
};

export function createAnalyzer(config: AiConfig): VisionAnalyzer {
  return factories[config.provider](config);
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npm test -w @pothole/server -- src/ai/registry.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 6: Commit**

```bash
git add server/src/ai/noop-analyzer.ts server/src/ai/registry.ts server/src/ai/registry.test.ts
git commit -m "feat(server): add NoopAnalyzer and analyzer registry"
```

---

### Task 10: Sampling rule and enqueueing inside the ingestion transaction

**Files:**
- Create: `server/src/ai/sampling.ts`, `server/src/ai/sampling.test.ts`, `server/test/integration/ai-enqueue.test.ts`
- Modify: `server/src/ingest/ingest-report.ts`, `server/src/http/app.ts`, `server/src/http/routes/device.ts`, `server/test/helpers/app.ts`

Sampling rule (spec 4.4 "cost control"), evaluated after `placeReport` in the same transaction, so `reportCount` already includes this report and the pothole is still locked:
- suppressed report (no pothole) → never
- `reportCount === 1` (first report of the pothole) → analyse
- `reportCount % 5 === 0` (every 5th report) → analyse
- otherwise, if the latest `DONE` analysis of this pothole rated the photo `POOR`/`UNUSABLE` **and** no analysis of this pothole is `PENDING` → analyse (one retry with a fresh photo, not one per report)

The row stores the configured `provider`/`model`; the worker overwrites them with the analyzer that actually ran it.

- [ ] **Step 1: Write the failing unit test `server/src/ai/sampling.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { shouldAnalyze } from "./sampling";

const base = { reportCount: 2, lastPhotoQuality: null, hasPending: false } as const;

describe("shouldAnalyze", () => {
  it("analyses the first report of a pothole", () => {
    expect(shouldAnalyze({ ...base, reportCount: 1 })).toBe(true);
  });

  it("analyses every 5th report", () => {
    expect([2, 3, 4, 5, 6, 9, 10, 15].map((reportCount) => shouldAnalyze({ ...base, reportCount }))).toEqual([
      false, false, false, true, false, false, true, true,
    ]);
  });

  it("analyses the next report after a POOR or UNUSABLE photo", () => {
    expect(shouldAnalyze({ ...base, lastPhotoQuality: "POOR" })).toBe(true);
    expect(shouldAnalyze({ ...base, lastPhotoQuality: "UNUSABLE" })).toBe(true);
    expect(shouldAnalyze({ ...base, lastPhotoQuality: "GOOD" })).toBe(false);
  });

  it("does not queue a photo retry while another analysis is pending", () => {
    expect(shouldAnalyze({ ...base, lastPhotoQuality: "POOR", hasPending: true })).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @pothole/server -- src/ai/sampling.test.ts`
Expected: FAIL — `Failed to resolve import "./sampling"`.

- [ ] **Step 3: Create `server/src/ai/sampling.ts`**

```ts
import type { PhotoQuality, Prisma } from "@prisma/client";
import { ai } from "../config/ai";

type Tx = Prisma.TransactionClient;

/** Provider/model recorded on a newly queued analysis. */
export interface AiTarget {
  provider: string;
  model: string;
}

export interface SamplingState {
  /** Pothole report count including the report just placed. */
  reportCount: number;
  /** photoQuality of the pothole's latest DONE analysis, if any. */
  lastPhotoQuality: PhotoQuality | null;
  /** Whether any analysis of this pothole is still PENDING. */
  hasPending: boolean;
}

/** Cost control (spec 4.4): first report, every 5th report, and a retry after a bad photo. */
export function shouldAnalyze(s: SamplingState): boolean {
  if (s.reportCount === 1 || s.reportCount % ai.sampling.everyNthReport === 0) return true;
  return !s.hasPending && (s.lastPhotoQuality === "POOR" || s.lastPhotoQuality === "UNUSABLE");
}

/** Runs inside the ingestion transaction, right after placeReport. Returns true if queued. */
export async function enqueueIfSampled(
  tx: Tx,
  placed: { reportId: string; potholeId: string },
  target: AiTarget,
): Promise<boolean> {
  const { reportCount } = await tx.pothole.findUniqueOrThrow({
    where: { id: placed.potholeId },
    select: { reportCount: true },
  });
  const ofPothole = { report: { potholeId: placed.potholeId } };
  const lastDone = await tx.aiAnalysis.findFirst({
    where: { ...ofPothole, status: "DONE" },
    orderBy: { analyzedAt: "desc" },
    select: { photoQuality: true },
  });
  const pending = await tx.aiAnalysis.count({ where: { ...ofPothole, status: "PENDING" } });

  if (!shouldAnalyze({ reportCount, lastPhotoQuality: lastDone?.photoQuality ?? null, hasPending: pending > 0 })) {
    return false;
  }
  await tx.aiAnalysis.create({ data: { reportId: placed.reportId, provider: target.provider, model: target.model } });
  return true;
}
```

- [ ] **Step 4: Run the unit test to verify it passes**

Run: `npm test -w @pothole/server -- src/ai/sampling.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Write the failing integration test `server/test/integration/ai-enqueue.test.ts`**

```ts
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { TEST_AI, createTestDevice, makeApp } from "../helpers/app";
import { prisma } from "../helpers/db";
import { BASE, postReport, reportData } from "../helpers/reports";

async function setup() {
  const { app } = await makeApp();
  const { key } = await createTestDevice();
  return { app, key };
}

describe("AI analysis enqueueing on ingest", () => {
  it("queues the first report of a new pothole", async () => {
    const { app, key } = await setup();
    const res = await postReport(app, key, reportData());
    expect(res.status).toBe(201);

    const analyses = await prisma.aiAnalysis.findMany();
    expect(analyses).toHaveLength(1);
    expect(analyses[0]).toMatchObject({
      reportId: res.body.reportId,
      status: "PENDING",
      attempts: 0,
      provider: TEST_AI.provider,
      model: TEST_AI.model,
    });
    expect(analyses[0].nextAttemptAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("queues every 5th report of the same pothole, not the ones in between", async () => {
    const { app, key } = await setup();
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await postReport(app, key, reportData());
      expect(res.status).toBe(201);
      ids.push(res.body.reportId);
    }
    const potholes = await prisma.pothole.findMany();
    expect(potholes).toHaveLength(1);
    expect(potholes[0].reportCount).toBe(6);

    const queued = (await prisma.aiAnalysis.findMany()).map((a) => a.reportId).sort();
    expect(queued).toEqual([ids[0], ids[4]].sort());
  });

  it("queues the next report after a POOR photo, once", async () => {
    const { app, key } = await setup();
    const first = await postReport(app, key, reportData());
    await prisma.aiAnalysis.update({
      where: { reportId: first.body.reportId },
      data: { status: "DONE", photoQuality: "POOR", isPothole: true, confidence: 0.5, analyzedAt: new Date() },
    });

    const second = await postReport(app, key, reportData());
    const third = await postReport(app, key, reportData());

    expect(await prisma.aiAnalysis.findUnique({ where: { reportId: second.body.reportId } })).not.toBeNull();
    // second is still PENDING, so third is not queued
    expect(await prisma.aiAnalysis.findUnique({ where: { reportId: third.body.reportId } })).toBeNull();
  });

  it("never queues suppressed reports", async () => {
    const { app, key } = await setup();
    const h = 0.001;
    const wkt = `POLYGON((${BASE.lng - h} ${BASE.lat - h}, ${BASE.lng + h} ${BASE.lat - h}, ${BASE.lng + h} ${BASE.lat + h}, ${BASE.lng - h} ${BASE.lat + h}, ${BASE.lng - h} ${BASE.lat - h}))`;
    await prisma.$executeRaw`
      INSERT INTO "IgnoreZone" (id, label, area, "createdAt", "updatedAt")
      VALUES (${randomUUID()}, 'depot', ST_GeomFromText(${wkt}, 4326), now(), now())`;

    const res = await postReport(app, key, reportData());
    expect(res.status).toBe(201);
    expect(res.body.potholeId).toBeNull();
    expect(await prisma.aiAnalysis.count()).toBe(0);
  });

  it("does not queue twice for a retried (duplicate) report", async () => {
    const { app, key } = await setup();
    const data = reportData();
    await postReport(app, key, data);
    const again = await postReport(app, key, data);
    expect(again.status).toBe(200);
    expect(await prisma.aiAnalysis.count()).toBe(1);
  });
});
```

- [ ] **Step 6: Run test to verify it fails**

Run: `npm test -w @pothole/server -- test/integration/ai-enqueue.test.ts`
Expected: FAIL — `TEST_AI` is not exported from `../helpers/app` / analyses count is 0.

- [ ] **Step 7: Add `ai` to `AppDeps` in `server/src/http/app.ts`**

Replace the import block and the `AppDeps` interface (top of file) with:
```ts
import type { PrismaClient } from "@prisma/client";
import express from "express";
import helmet from "helmet";
import type { AiTarget } from "../ai/sampling";
import { errorHandler } from "./error-handler";
import { deviceRouter } from "./routes/device";
import { healthRouter } from "./routes/health";

export interface AppDeps {
  prisma: PrismaClient;
  photoDir: string;
  deviceRateLimitPerMin: number;
  /** Provider/model recorded on queued AI analyses. */
  ai: AiTarget;
}
```
(`createApp` itself is unchanged.)

- [ ] **Step 8: Pass it through in `server/src/http/routes/device.ts`**

Replace the line
```ts
    const result = await ingestReport(deps.prisma, deps.photoDir, device.id, data, req.file.buffer);
```
with
```ts
    const result = await ingestReport(deps.prisma, deps.photoDir, device.id, data, req.file.buffer, deps.ai);
```

- [ ] **Step 9: Enqueue inside the transaction in `server/src/ingest/ingest-report.ts`**

Replace the import block at the top of the file with:
```ts
import { Prisma, type PrismaClient } from "@prisma/client";
import type { DeviceReportData } from "@pothole/shared";
import { enqueueIfSampled, type AiTarget } from "../ai/sampling";
import { grouping } from "../config/scoring";
import { computeSeverity } from "../domain/severity";
import { logger } from "../lib/logger";
import { deletePhoto, savePhoto, type StoredPhoto } from "../storage/photos";
import { placeReport, type ReportInput } from "./grouping";
```

Replace the whole `ingestReport` function with:
```ts
export async function ingestReport(
  prisma: PrismaClient,
  photoDir: string,
  deviceId: string,
  data: DeviceReportData,
  photo: Buffer,
  ai: AiTarget,
): Promise<IngestResult> {
  const existing = await findExisting(prisma, deviceId, data.clientReportId);
  if (existing) return existing;

  const stored = await savePhoto(photoDir, photo);
  const input = toReportInput(deviceId, data, stored);

  try {
    const placed = await prisma.$transaction(
      async (tx) => {
        const result = await placeReport(tx, input);
        if (result.potholeId) {
          await enqueueIfSampled(tx, { reportId: result.reportId, potholeId: result.potholeId }, ai);
        }
        return result;
      },
      { maxWait: 10_000, timeout: 15_000 },
    );
    return { ...placed, duplicate: false };
  } catch (err) {
    try {
      await deletePhoto(photoDir, stored);
    } catch (cleanupErr) {
      logger.warn({ err: cleanupErr, photoPath: stored.photoPath }, "failed to delete photo after ingest error");
    }
    // Two identical retries raced past findExisting: the loser returns the winner's result.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const raced = await findExisting(prisma, deviceId, data.clientReportId);
      if (raced) return raced;
    }
    throw err;
  }
}
```

- [ ] **Step 10: Give tests an AI target in `server/test/helpers/app.ts`**

Replace the `makeApp` function (and add the constant above it):
```ts
export const TEST_AI = { provider: "test", model: "test-model" };

export async function makeApp(opts: { deviceRateLimitPerMin?: number } = {}) {
  const photoDir = await mkdtemp(join(tmpdir(), "pothole-photos-"));
  const app = createApp({ prisma, photoDir, deviceRateLimitPerMin: opts.deviceRateLimitPerMin ?? 10_000, ai: TEST_AI });
  return { app, photoDir };
}
```

- [ ] **Step 11: Keep `server/src/index.ts` compiling** — replace the `createApp(...)` line with a temporary target (Task 12 replaces it with the real analyzer):

```ts
const app = createApp({
  prisma,
  photoDir: env.PHOTO_DIR,
  deviceRateLimitPerMin: env.DEVICE_RATE_LIMIT_PER_MIN,
  ai: { provider: "none", model: "none" },
});
```

- [ ] **Step 12: Run all server tests and type-check**

Run: `npm test -w @pothole/server && npm run typecheck -w @pothole/server`
Expected: all tests PASS (Plan 1 ingestion tests unchanged, 5 new enqueue tests); tsc exits 0.

- [ ] **Step 13: Commit**

```bash
git add server/src/ai/sampling.ts server/src/ai/sampling.test.ts server/src/ingest/ingest-report.ts server/src/http/app.ts server/src/http/routes/device.ts server/src/index.ts server/test/helpers/app.ts server/test/integration/ai-enqueue.test.ts
git commit -m "feat(server): queue AI analyses for sampled reports during ingestion"
```

---

### Task 11: AI worker — claim, analyse, retry/backoff, verdict + priority

**Files:**
- Create: `server/src/ai/worker.ts`, `server/test/helpers/ai.ts`, `server/test/integration/ai-worker.test.ts`

Behaviour:
- **Claim:** one `UPDATE … WHERE id IN (SELECT … WHERE status='PENDING' AND "nextAttemptAt" <= now() ORDER BY "nextAttemptAt" LIMIT n FOR UPDATE SKIP LOCKED) RETURNING id` pushes `nextAttemptAt` forward by a 10-minute lease. Two pollers never get the same row, no transaction stays open during the (slow) API call, and a job whose process crashed mid-call becomes due again when the lease runs out.
- **Analyse:** read the stored full photo, `prepareImage` (≤512 px JPEG), call the analyzer with sensor context.
- **Failure:** `attempts++`, `lastError` saved. Retryable and `attempts < 3` → stay `PENDING`, `nextAttemptAt = now + [1 min, 5 min][attempts-1]`. Permanent (`isPermanentAiError`) or 3rd failure → `FAILED`.
- **Finish (DONE or FAILED)** in one transaction under the pothole row lock (`SELECT … FOR UPDATE`, the same lock Plan 1's merge uses): store result / failure (provider+model overwritten with the analyzer that ran), apply spec 4.1 (report without `peakG` takes the visual severity; pothole severity = max), recompute `aiVerdict` with `aggregateVerdict` over all analyses of the pothole, recompute `priorityScore` with `computePriority`, write an `AI_ANALYZED` audit event (actor `AI`). Ticket `status` is never touched. After commit, call `onAnalyzed(event)` (Plan 3 → SSE).

- [ ] **Step 1: Create the test helper `server/test/helpers/ai.ts`**

```ts
import type { AiResult } from "@pothole/shared";
import type { AnalyzeInput, AnalyzeOutput, VisionAnalyzer } from "../../src/ai/analyzer";
import { prisma } from "./db";

export const CONFIDENT_POTHOLE: AiResult = {
  isPothole: true,
  confidence: 0.9,
  damageType: "POTHOLE",
  visualSeverity: "MEDIUM",
  photoQuality: "GOOD",
  description: "Pothole in the lane.",
};

/** Deterministic analyzer for tests. `behaviour(callNumber)` returns a result or an Error to throw. */
export class FakeAnalyzer implements VisionAnalyzer {
  readonly provider = "fake";
  readonly model = "fake-1";
  readonly calls: AnalyzeInput[] = [];

  constructor(private readonly behaviour: (call: number) => AiResult | Error) {}

  async analyze(input: AnalyzeInput): Promise<AnalyzeOutput> {
    this.calls.push(input);
    const r = this.behaviour(this.calls.length);
    if (r instanceof Error) throw r;
    return { result: r, usage: { inputTokens: 100, outputTokens: 20 }, raw: { fake: true } };
  }
}

export const returning = (o: Partial<AiResult> = {}) => new FakeAnalyzer(() => ({ ...CONFIDENT_POTHOLE, ...o }));
export const failing = (err: Error = new Error("provider down")) => new FakeAnalyzer(() => err);

/** Skip the backoff wait: make every pending analysis due now. */
export async function makeAllDue() {
  await prisma.aiAnalysis.updateMany({ where: { status: "PENDING" }, data: { nextAttemptAt: new Date(Date.now() - 1_000) } });
}
```

- [ ] **Step 2: Write the failing integration test `server/test/integration/ai-worker.test.ts`**

```ts
import { describe, expect, it, vi } from "vitest";
import { createAnalyzer, resolveAiConfig } from "../../src/ai/registry";
import { runAiWorkerOnce, type AiAnalyzedEvent } from "../../src/ai/worker";
import type { VisionAnalyzer } from "../../src/ai/analyzer";
import { failing, makeAllDue, returning } from "../helpers/ai";
import { createTestDevice, makeApp } from "../helpers/app";
import { prisma } from "../helpers/db";
import { BASE, postReport, reportData } from "../helpers/reports";

async function ingest(data: unknown = reportData()) {
  const { app, photoDir } = await makeApp();
  const { key } = await createTestDevice();
  const res = await postReport(app, key, data);
  expect(res.status).toBe(201);
  return { photoDir, reportId: res.body.reportId as string, potholeId: res.body.potholeId as string, app, key };
}

function deps(photoDir: string, analyzer: VisionAnalyzer) {
  const onAnalyzed = vi.fn<(e: AiAnalyzedEvent) => void>();
  return { onAnalyzed, deps: { prisma, analyzer, photoDir, onAnalyzed } };
}

describe("AI worker", () => {
  it("stores a successful result, confirms the pothole and raises its priority", async () => {
    const { photoDir, reportId, potholeId } = await ingest();
    const before = await prisma.pothole.findUniqueOrThrow({ where: { id: potholeId } });
    expect(before.aiVerdict).toBe("PENDING");
    const analyzer = returning();
    const { deps: d, onAnalyzed } = deps(photoDir, analyzer);

    expect(await runAiWorkerOnce(d)).toBe(1);

    const a = await prisma.aiAnalysis.findUniqueOrThrow({ where: { reportId } });
    expect(a).toMatchObject({
      status: "DONE",
      attempts: 1,
      provider: "fake",
      model: "fake-1",
      isPothole: true,
      confidence: 0.9,
      damageType: "POTHOLE",
      visualSeverity: "MEDIUM",
      photoQuality: "GOOD",
      rawResponse: { fake: true },
      lastError: null,
    });
    expect(a.analyzedAt).not.toBeNull();

    const after = await prisma.pothole.findUniqueOrThrow({ where: { id: potholeId } });
    expect(after.aiVerdict).toBe("CONFIRMED");
    expect(after.status).toBe("NEW"); // AI never changes ticket status
    expect(after.priorityScore).toBeCloseTo(before.priorityScore + 5, 0); // ai weight 10: 0.5 → 1

    const audit = await prisma.auditEvent.findFirstOrThrow({ where: { potholeId, action: "AI_ANALYZED" } });
    expect(audit).toMatchObject({ actorType: "AI", actorId: null });
    expect(audit.oldValue).toMatchObject({ aiVerdict: "PENDING" });
    expect(audit.newValue).toMatchObject({ status: "DONE", aiVerdict: "CONFIRMED", reportId, isPothole: true });

    expect(onAnalyzed).toHaveBeenCalledWith({
      analysisId: a.id,
      reportId,
      potholeId,
      status: "DONE",
      aiVerdict: "CONFIRMED",
      priorityScore: after.priorityScore,
    });

    const call = analyzer.calls[0];
    expect(call.mimeType).toBe("image/jpeg");
    expect(call.image.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    expect(call.context).toMatchObject({ trigger: "ACCEL_SPIKE", peakG: 2, speedKmh: 30 });
  });

  it("marks a confident non-pothole as SUSPECTED_FALSE and lowers priority", async () => {
    const { photoDir, potholeId } = await ingest();
    const before = await prisma.pothole.findUniqueOrThrow({ where: { id: potholeId } });
    await runAiWorkerOnce(deps(photoDir, returning({ isPothole: false, damageType: "MANHOLE", confidence: 0.95 })).deps);
    const after = await prisma.pothole.findUniqueOrThrow({ where: { id: potholeId } });
    expect(after.aiVerdict).toBe("SUSPECTED_FALSE");
    expect(after.priorityScore).toBeCloseTo(before.priorityScore - 5, 0);
  });

  it("retries with 1 min then 5 min backoff and fails after 3 attempts", async () => {
    const { photoDir, reportId, potholeId } = await ingest();
    const analyzer = failing();
    const { deps: d, onAnalyzed } = deps(photoDir, analyzer);

    await runAiWorkerOnce(d);
    let a = await prisma.aiAnalysis.findUniqueOrThrow({ where: { reportId } });
    expect(a).toMatchObject({ status: "PENDING", attempts: 1 });
    expect(a.lastError).toContain("provider down");
    const wait1 = a.nextAttemptAt.getTime() - Date.now();
    expect(wait1).toBeGreaterThan(50_000);
    expect(wait1).toBeLessThan(65_000);

    expect(await runAiWorkerOnce(d)).toBe(0); // not due yet
    expect(analyzer.calls).toHaveLength(1);

    await makeAllDue();
    await runAiWorkerOnce(d);
    a = await prisma.aiAnalysis.findUniqueOrThrow({ where: { reportId } });
    expect(a).toMatchObject({ status: "PENDING", attempts: 2 });
    const wait2 = a.nextAttemptAt.getTime() - Date.now();
    expect(wait2).toBeGreaterThan(290_000);
    expect(wait2).toBeLessThan(305_000);
    expect(onAnalyzed).not.toHaveBeenCalled();

    await makeAllDue();
    await runAiWorkerOnce(d);
    a = await prisma.aiAnalysis.findUniqueOrThrow({ where: { reportId } });
    expect(a).toMatchObject({ status: "FAILED", attempts: 3 });
    expect(analyzer.calls).toHaveLength(3);

    const p = await prisma.pothole.findUniqueOrThrow({ where: { id: potholeId } });
    expect(p.aiVerdict).toBe("UNAVAILABLE");
    expect(onAnalyzed).toHaveBeenCalledWith(expect.objectContaining({ status: "FAILED", aiVerdict: "UNAVAILABLE" }));
    const audit = await prisma.auditEvent.findFirstOrThrow({ where: { potholeId, action: "AI_ANALYZED" } });
    expect(audit.newValue).toMatchObject({ status: "FAILED", aiVerdict: "UNAVAILABLE" });
  });

  it("fails immediately on a permanent error (e.g. HTTP 401)", async () => {
    const { photoDir, reportId } = await ingest();
    const analyzer = failing(Object.assign(new Error("invalid api key"), { status: 401 }));
    await runAiWorkerOnce(deps(photoDir, analyzer).deps);
    const a = await prisma.aiAnalysis.findUniqueOrThrow({ where: { reportId } });
    expect(a).toMatchObject({ status: "FAILED", attempts: 1 });
    expect(analyzer.calls).toHaveLength(1);
  });

  it("works end to end with AI_PROVIDER=none", async () => {
    const { photoDir, reportId, potholeId } = await ingest();
    const analyzer = createAnalyzer(
      resolveAiConfig({ AI_PROVIDER: "none", AI_MODEL: undefined, AI_API_KEY: undefined, AI_TIMEOUT_MS: 30_000, AI_REASONING_EFFORT: "none" }),
    );
    await runAiWorkerOnce(deps(photoDir, analyzer).deps);
    const a = await prisma.aiAnalysis.findUniqueOrThrow({ where: { reportId } });
    expect(a).toMatchObject({ status: "FAILED", attempts: 1, provider: "none", model: "none" });
    expect(a.lastError).toContain("AI_PROVIDER=none");
    expect((await prisma.pothole.findUniqueOrThrow({ where: { id: potholeId } })).aiVerdict).toBe("UNAVAILABLE");
  });

  it("uses the visual severity for a report without a peakG reading (spec 4.1)", async () => {
    const { accel: _accel, ...noAccel } = reportData();
    const { photoDir, reportId, potholeId } = await ingest(noAccel);
    expect((await prisma.report.findUniqueOrThrow({ where: { id: reportId } })).severityLevel).toBe("LOW");

    await runAiWorkerOnce(deps(photoDir, returning({ visualSeverity: "HIGH" })).deps);

    expect((await prisma.report.findUniqueOrThrow({ where: { id: reportId } })).severityLevel).toBe("HIGH");
    const p = await prisma.pothole.findUniqueOrThrow({ where: { id: potholeId } });
    expect(p.severityLevel).toBe("HIGH");
    expect(p.aiVerdict).toBe("CONFIRMED"); // no sensor severity → no mismatch check
  });

  it("flags NEEDS_REVIEW when sensor and visual severity disagree by 2+ levels", async () => {
    const { photoDir, potholeId } = await ingest(reportData({ accel: { peakG: 1.0 } })); // LOW
    await runAiWorkerOnce(deps(photoDir, returning({ visualSeverity: "HIGH" })).deps);
    expect((await prisma.pothole.findUniqueOrThrow({ where: { id: potholeId } })).aiVerdict).toBe("NEEDS_REVIEW");
  });

  it("never processes a job twice when two pollers run at once", async () => {
    const { photoDir, app, key } = await ingest();
    const far = await postReport(app, key, reportData({ gps: { lat: BASE.lat + 0.01, lng: BASE.lng } }));
    expect(far.body.isNewPothole).toBe(true);
    expect(await prisma.aiAnalysis.count({ where: { status: "PENDING" } })).toBe(2);

    const analyzer = returning();
    const d = deps(photoDir, analyzer).deps;
    const [n1, n2] = await Promise.all([runAiWorkerOnce(d), runAiWorkerOnce(d)]);

    expect(n1 + n2).toBe(2);
    expect(analyzer.calls).toHaveLength(2);
    expect(await prisma.aiAnalysis.count({ where: { status: "DONE" } })).toBe(2);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npm test -w @pothole/server -- test/integration/ai-worker.test.ts`
Expected: FAIL — `Failed to resolve import "../../src/ai/worker"`.

- [ ] **Step 4: Create `server/src/ai/worker.ts`**

```ts
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Prisma, PrismaClient, Report } from "@prisma/client";
import { ai } from "../config/ai";
import { aggregateVerdict } from "../domain/ai-verdict";
import { computePriority, type AiVerdict } from "../domain/priority";
import { maxSeverity, type SeverityLevel } from "../domain/severity";
import { logger } from "../lib/logger";
import { describeError, isPermanentAiError, type AnalyzeOutput, type VisionAnalyzer } from "./analyzer";
import { prepareImage } from "./image";

export interface AiAnalyzedEvent {
  analysisId: string;
  reportId: string;
  potholeId: string;
  status: "DONE" | "FAILED";
  aiVerdict: AiVerdict;
  priorityScore: number;
}

export interface AiWorkerDeps {
  prisma: PrismaClient;
  analyzer: VisionAnalyzer;
  photoDir: string;
  /** Called after a finished (DONE or FAILED) analysis is committed. Plan 3 wires this to SSE `ai.analyzed`. */
  onAnalyzed?: (event: AiAnalyzedEvent) => void;
}

type Outcome = { kind: "done"; out: AnalyzeOutput } | { kind: "failed"; error: string };

/** Leases due jobs by moving nextAttemptAt forward; no transaction stays open during the API call. */
async function claimJobs(prisma: PrismaClient, limit: number): Promise<{ id: string }[]> {
  return prisma.$queryRaw<{ id: string }[]>`
    UPDATE "AiAnalysis"
    SET "nextAttemptAt" = now() + make_interval(secs => ${ai.worker.leaseMs / 1000}::float8), "updatedAt" = now()
    WHERE id IN (
      SELECT id FROM "AiAnalysis"
      WHERE status = 'PENDING' AND "nextAttemptAt" <= now()
      ORDER BY "nextAttemptAt"
      LIMIT ${limit}::int
      FOR UPDATE SKIP LOCKED)
    RETURNING id`;
}

async function analyzeReport(deps: AiWorkerDeps, report: Report): Promise<AnalyzeOutput> {
  const photo = await readFile(join(deps.photoDir, report.photoPath));
  return deps.analyzer.analyze({
    image: await prepareImage(photo),
    mimeType: "image/jpeg",
    context: {
      trigger: report.trigger,
      peakG: report.peakG,
      speedKmh: report.speedKmh,
      lengthCm: report.lengthCm,
      widthCm: report.widthCm,
      depthCm: report.depthCm,
      measurementMethod: report.measurementMethod,
    },
  });
}

/** Stores the outcome and recomputes the pothole's verdict + priority under its row lock. */
async function finish(
  deps: AiWorkerDeps,
  analysisId: string,
  report: Report,
  attempts: number,
  outcome: Outcome,
): Promise<AiAnalyzedEvent | null> {
  const potholeId = report.potholeId;
  const status = outcome.kind === "done" ? "DONE" : "FAILED";
  return deps.prisma.$transaction(async (tx) => {
    if (potholeId) await tx.$queryRaw`SELECT id FROM "Pothole" WHERE id = ${potholeId} FOR UPDATE`;

    const ran = { attempts, provider: deps.analyzer.provider, model: deps.analyzer.model };
    let visual: SeverityLevel | null = null;
    if (outcome.kind === "done") {
      const r = outcome.out.result;
      visual = r.visualSeverity;
      await tx.aiAnalysis.update({
        where: { id: analysisId },
        data: {
          ...ran,
          status,
          isPothole: r.isPothole,
          confidence: r.confidence,
          damageType: r.damageType,
          visualSeverity: r.visualSeverity,
          photoQuality: r.photoQuality,
          description: r.description,
          rawResponse: outcome.out.raw as Prisma.InputJsonObject,
          lastError: null,
          analyzedAt: new Date(),
        },
      });
      // Spec 4.1: without a peakG reading the report's severity comes from the AI's visual severity.
      if (report.peakG == null) {
        await tx.report.update({ where: { id: report.id }, data: { severityLevel: r.visualSeverity } });
      }
    } else {
      await tx.aiAnalysis.update({ where: { id: analysisId }, data: { ...ran, status, lastError: outcome.error } });
    }
    if (!potholeId) return null;

    const p = await tx.pothole.findUniqueOrThrow({ where: { id: potholeId } });
    const analyses = await tx.aiAnalysis.findMany({
      where: { report: { potholeId } },
      include: { report: { select: { peakG: true, severityLevel: true } } },
    });
    const aiVerdict = aggregateVerdict(
      analyses.map((a) => ({
        status: a.status,
        isPothole: a.isPothole,
        confidence: a.confidence,
        visualSeverity: a.visualSeverity,
        photoQuality: a.photoQuality,
        sensorSeverity: a.report.peakG == null ? null : a.report.severityLevel,
        analyzedAt: a.analyzedAt,
      })),
    );
    const severityLevel = visual && report.peakG == null ? maxSeverity(p.severityLevel, visual) : p.severityLevel;
    const priorityScore = computePriority({
      severityLevel,
      reportCount: p.reportCount,
      areaCm2: p.areaCm2,
      firstReportedAt: p.firstReportedAt,
      aiVerdict,
    });
    await tx.pothole.update({ where: { id: potholeId }, data: { aiVerdict, severityLevel, priorityScore } });

    const detail =
      outcome.kind === "done"
        ? {
            isPothole: outcome.out.result.isPothole,
            confidence: outcome.out.result.confidence,
            damageType: outcome.out.result.damageType,
            photoQuality: outcome.out.result.photoQuality,
          }
        : { error: outcome.error };
    await tx.auditEvent.create({
      data: {
        potholeId,
        actorType: "AI",
        action: "AI_ANALYZED",
        oldValue: { aiVerdict: p.aiVerdict, priorityScore: p.priorityScore },
        newValue: { analysisId, reportId: report.id, status, aiVerdict, priorityScore, ...detail },
      },
    });
    return { analysisId, reportId: report.id, potholeId, status, aiVerdict, priorityScore };
  });
}

async function processJob(deps: AiWorkerDeps, analysisId: string): Promise<void> {
  const analysis = await deps.prisma.aiAnalysis.findUniqueOrThrow({ where: { id: analysisId }, include: { report: true } });
  const attempts = analysis.attempts + 1;
  let outcome: Outcome;
  try {
    outcome = { kind: "done", out: await analyzeReport(deps, analysis.report) };
  } catch (err) {
    const error = describeError(err);
    if (!isPermanentAiError(err) && attempts < ai.worker.maxAttempts) {
      const delay = ai.worker.retryDelaysMs[attempts - 1];
      await deps.prisma.aiAnalysis.update({
        where: { id: analysisId },
        data: { attempts, lastError: error, nextAttemptAt: new Date(Date.now() + delay) },
      });
      logger.warn({ analysisId, attempts, error }, "AI analysis failed; will retry");
      return;
    }
    outcome = { kind: "failed", error };
    logger.warn({ analysisId, attempts, error }, "AI analysis failed permanently");
  }
  const event = await finish(deps, analysisId, analysis.report, attempts, outcome);
  if (event) deps.onAnalyzed?.(event);
}

/** Claims up to `limit` due analyses and processes them in parallel. Returns how many were claimed. */
export async function runAiWorkerOnce(deps: AiWorkerDeps, limit: number = ai.worker.concurrency): Promise<number> {
  const jobs = await claimJobs(deps.prisma, limit);
  await Promise.all(
    jobs.map((j) =>
      processJob(deps, j.id).catch((err) =>
        logger.error({ err, analysisId: j.id }, "AI job crashed; it will be retried when its lease expires"),
      ),
    ),
  );
  return jobs.length;
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npm test -w @pothole/server -- test/integration/ai-worker.test.ts`
Expected: PASS (8 tests).

- [ ] **Step 6: Run all server tests and type-check**

Run: `npm test -w @pothole/server && npm run typecheck -w @pothole/server`
Expected: all PASS; tsc exits 0.

- [ ] **Step 7: Commit**

```bash
git add server/src/ai/worker.ts server/test/helpers/ai.ts server/test/integration/ai-worker.test.ts
git commit -m "feat(server): add AI worker with retry/backoff and verdict/priority update"
```

---

### Task 12: Worker polling loop, startup and shutdown

**Files:**
- Modify: `server/src/ai/worker.ts` (append `startAiWorker`), `server/src/index.ts`, `server/test/integration/ai-worker.test.ts`

- [ ] **Step 1: Write the failing test** — in `server/test/integration/ai-worker.test.ts` change the worker import line to:

```ts
import { runAiWorkerOnce, startAiWorker, type AiAnalyzedEvent } from "../../src/ai/worker";
```

and append at the end of the file:

```ts
describe("startAiWorker", () => {
  it("polls until stopped and does nothing after stop", async () => {
    const { photoDir, reportId } = await ingest();
    const worker = startAiWorker({ prisma, analyzer: returning(), photoDir }, { pollIntervalMs: 20 });

    await vi.waitFor(
      async () => {
        expect((await prisma.aiAnalysis.findUniqueOrThrow({ where: { reportId } })).status).toBe("DONE");
      },
      { timeout: 5_000, interval: 50 },
    );
    await worker.stop();

    const later = await ingest(reportData({ gps: { lat: BASE.lat + 0.01, lng: BASE.lng } }));
    await new Promise((r) => setTimeout(r, 150));
    expect((await prisma.aiAnalysis.findUniqueOrThrow({ where: { reportId: later.reportId } })).status).toBe("PENDING");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @pothole/server -- test/integration/ai-worker.test.ts`
Expected: FAIL — `startAiWorker is not a function` (or not exported).

- [ ] **Step 3: Append to `server/src/ai/worker.ts`**

```ts
export interface AiWorkerHandle {
  /** Stops polling and waits for the in-flight batch to finish. */
  stop(): Promise<void>;
}

/** In-process polling loop (spec 7). Re-polls at once while there is work, else every pollIntervalMs. */
export function startAiWorker(deps: AiWorkerDeps, opts: { pollIntervalMs?: number } = {}): AiWorkerHandle {
  const interval = opts.pollIntervalMs ?? ai.worker.pollIntervalMs;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let current: Promise<void> = Promise.resolve();

  const tick = () => {
    current = runAiWorkerOnce(deps)
      .catch((err) => {
        logger.error({ err }, "AI worker poll failed");
        return 0;
      })
      .then((claimed) => {
        if (!stopped) timer = setTimeout(tick, claimed > 0 ? 0 : interval);
      });
  };
  tick();

  return {
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await current;
    },
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -w @pothole/server -- test/integration/ai-worker.test.ts`
Expected: PASS (9 tests).

- [ ] **Step 5: Replace `server/src/index.ts`**

```ts
import { PrismaClient } from "@prisma/client";
import { createAnalyzer, resolveAiConfig } from "./ai/registry";
import { startAiWorker } from "./ai/worker";
import { loadEnv } from "./config/env";
import { createApp } from "./http/app";
import { logger } from "./lib/logger";

const env = loadEnv();
const prisma = new PrismaClient();
const analyzer = createAnalyzer(resolveAiConfig(env));
const app = createApp({
  prisma,
  photoDir: env.PHOTO_DIR,
  deviceRateLimitPerMin: env.DEVICE_RATE_LIMIT_PER_MIN,
  ai: { provider: analyzer.provider, model: analyzer.model },
});
// Plan 3 passes onAnalyzed here to publish the SSE `ai.analyzed` event.
const worker = startAiWorker({ prisma, analyzer, photoDir: env.PHOTO_DIR });
logger.info({ provider: analyzer.provider, model: analyzer.model }, "AI worker started");

const server = app.listen(env.PORT, () => logger.info(`API listening on http://localhost:${env.PORT}`));

function shutdown() {
  server.close(async () => {
    await worker.stop();
    await prisma.$disconnect();
    process.exit(0);
  });
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
```

- [ ] **Step 6: Type-check and run everything**

Run: `npm test -w @pothole/server && npm run typecheck -w @pothole/server`
Expected: all PASS; tsc exits 0.

- [ ] **Step 7: Smoke test with `AI_PROVIDER=none` (no API key, no cost)**

Make sure `server/.env` has `AI_PROVIDER=none` (or no `AI_PROVIDER` line — `none` is the default). Edit it by hand; do not print it.

Terminal 1 (Git Bash):
```bash
npm run db:migrate -w @pothole/server
npm run device:create -w @pothole/server -- --name "AI Smoke Car"
npm run dev -w @pothole/server
```
Expected log lines include `"provider":"none","model":"none"` and `AI worker started`.

Terminal 2 (replace `<KEY>` with the printed key; any JPEG works as `photo.jpg`):
```bash
curl -s -X POST localhost:3000/api/v1/device/reports \
  -H "X-Device-Key: <KEY>" \
  -F 'data={"clientReportId":"7d0c6c1e-2f4a-4c1b-9b9e-0a1b2c3d4e5f","gps":{"lat":3.2,"lng":101.7,"speedKmh":30},"accel":{"peakG":2.7}}' \
  -F "photo=@photo.jpg;type=image/jpeg"
sleep 7
docker compose -f docker-compose.dev.yml exec -T db psql -U pothole -d pothole -c \
  'SELECT a.status, a.attempts, a."lastError", p."aiVerdict" FROM "AiAnalysis" a JOIN "Report" r ON r.id = a."reportId" JOIN "Pothole" p ON p.id = r."potholeId" ORDER BY a."createdAt" DESC LIMIT 1'
```
Expected: `{"reportId":"…","potholeId":"…","isNewPothole":true}`, then one row: `FAILED | 1 | PermanentAiError: AI verification is disabled (AI_PROVIDER=none) | UNAVAILABLE`. Stop the server with Ctrl+C; expected clean exit (worker stopped, no errors).

- [ ] **Step 8: Commit**

```bash
git add server/src/ai/worker.ts server/src/index.ts server/test/integration/ai-worker.test.ts
git commit -m "feat(server): run the AI worker in-process with graceful shutdown"
```

---

### Task 13 (optional, recommended): `ai:try` script, README and final verification

**Files:**
- Create: `server/scripts/ai-try.ts`
- Modify: `server/package.json` (script), `README.md`

`ai:try` runs the configured analyzer once on a local photo and prints the result, token usage and latency, so the user can check real cost and accuracy before deploying. It reads `AI_*` from `server/.env`, never prints the key, and redacts key-like text in error messages (`describeError`). It touches no database rows.

- [ ] **Step 1: Create `server/scripts/ai-try.ts`**

```ts
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describeError } from "../src/ai/analyzer";
import { prepareImage } from "../src/ai/image";
import { createAnalyzer, resolveAiConfig } from "../src/ai/registry";
import { loadEnv } from "../src/config/env";

const file = process.argv[2];
if (!file) {
  console.error("Usage: npm run ai:try -w @pothole/server -- <photo.jpg>   (absolute path, or relative to server/)");
  process.exit(1);
}

const analyzer = createAnalyzer(resolveAiConfig(loadEnv()));
const image = await prepareImage(await readFile(resolve(file)));
console.log(`provider=${analyzer.provider} model=${analyzer.model} image=${image.length} bytes (<=512 px JPEG)`);

const started = Date.now();
try {
  const out = await analyzer.analyze({
    image,
    mimeType: "image/jpeg",
    context: { trigger: "MANUAL", peakG: null, speedKmh: null, lengthCm: null, widthCm: null, depthCm: null, measurementMethod: null },
  });
  console.log(JSON.stringify({ result: out.result, usage: out.usage, latencyMs: Date.now() - started }, null, 2));
} catch (err) {
  console.error(`Analysis failed: ${describeError(err)}`);
  process.exit(1);
}
```

- [ ] **Step 2: Add the script to `server/package.json`** → `"scripts"`:

```json
"ai:try": "tsx --env-file=.env scripts/ai-try.ts"
```

- [ ] **Step 3: Check it runs with AI disabled (no cost)**

Run (Git Bash, `AI_PROVIDER=none` in `server/.env`; any JPEG):
```bash
npm run ai:try -w @pothole/server -- "$(pwd)/photo.jpg"
```
Expected: `provider=none model=none image=… bytes (<=512 px JPEG)` then `Analysis failed: PermanentAiError: AI verification is disabled (AI_PROVIDER=none)` and exit code 1.

(Real check, done by the user when ready — this costs a fraction of a cent per photo: set `AI_PROVIDER=openai` and `AI_API_KEY=…` in `server/.env` by hand, rerun the command, read `result` and `usage.inputTokens` / `usage.outputTokens`. With `detail: "low"` the image is a small fixed token cost.)

- [ ] **Step 4: Add an AI section to `README.md`** — insert before `## Device API (for firmware)`:

````markdown
## AI photo verification
A background worker checks sampled report photos with a vision model and sets each pothole's
`aiVerdict` (`CONFIRMED`, `SUSPECTED_FALSE`, `NEEDS_REVIEW`, `UNAVAILABLE`, `PENDING`), which feeds the
priority score. AI never changes a ticket's status. Ingestion never waits for AI.

Configure in `server/.env`:
| Variable | Default | Notes |
|---|---|---|
| `AI_PROVIDER` | `none` | `openai` (deployment), `anthropic`, or `none` (no calls; verdict becomes `UNAVAILABLE`) |
| `AI_MODEL` | provider default | `gpt-5.4-nano` (openai), `claude-haiku-5-5` (anthropic) |
| `AI_API_KEY` | — | required unless `AI_PROVIDER=none` |
| `AI_TIMEOUT_MS` | `30000` | per request |
| `AI_REASONING_EFFORT` | `none` | OpenAI only; use `minimal` for older gpt-5 models |

Cost controls: photos are downscaled to ≤512 px and sent at low detail, reasoning is off/minimal,
output is a short JSON object, and only the first report of a pothole, every 5th report, and the
next report after a poor photo are analysed. Failed calls retry after 1 and 5 minutes, then give up.

Try the configured model on one photo (prints result + token usage):
```bash
npm run ai:try -w @pothole/server -- /absolute/path/to/photo.jpg
```

**Privacy:** report photos (re-encoded, EXIF/GPS stripped) are sent to the configured AI provider.
With OpenAI, requests use `store: false`.
````

- [ ] **Step 5: Final verification (whole repo)**

Run: `npm test && npm run typecheck`
Expected: shared and server tests all PASS; tsc exits 0 for both workspaces.

- [ ] **Step 6: Commit**

```bash
git add server/scripts/ai-try.ts server/package.json README.md
git commit -m "feat(server): add ai:try script and document AI verification"
```

---

## Spec Coverage (Plan 2)

| Spec requirement | Task(s) |
|---|---|
| 3 `AiAnalysis` model (reportId unique, provider, model, status, attempts, nextAttemptAt, result fields, rawResponse, analyzedAt) | 3 |
| 4.1 missing `peakG` → severity from AI visual severity | 11 |
| 4.4 verdict rules (≥0.7, severity mismatch ≥2 levels, UNUSABLE, all FAILED → UNAVAILABLE, none → PENDING) | 4, 11 |
| 4.4 AI never changes status; affects priority via `computePriority` | 11 (asserted in test) |
| 4.4 cost control sampling (first, every 5th, after POOR/UNUSABLE); suppressed never | 10 |
| 7 `VisionAnalyzer` interface, shared Zod `AiResult`, invalid output = failure | 1, 5 |
| 7 adapters: OpenAI (image input + JSON schema), Anthropic (image block + structured output), Noop; registry | 7, 8, 9 |
| 7 config `AI_PROVIDER` / `AI_MODEL` (cost-first defaults) / `AI_API_KEY` / `AI_TIMEOUT_MS` | 2, 9 |
| 7 cost: ≤512 px, `detail: "low"`, minimal reasoning, short output, no invented dimensions | 6, 7, 8 |
| 7 worker: poll PENDING + due, `FOR UPDATE SKIP LOCKED`, concurrency 2, backoff, FAILED, audit `AI_ANALYZED` | 11, 12 |
| 7 emit SSE on success | hook `onAnalyzed` (11, 12); SSE itself → Plan 3 |
| 7 privacy note in README | 13 |
| 9 AI failures degrade to `UNAVAILABLE`; ingestion never depends on AI | 9, 10, 11 |
| 11 tests: verdict unit tests, adapter parsing with mocked SDKs, worker retry/backoff with fake analyzer | 4, 5, 7, 8, 11 |
