# Plan 6 — Dokploy Deployment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the pothole portal as one Docker image deployed by Dokploy (Docker Compose service, GitHub auto-deploy from `main`) at `https://agora-hack.razifauzi.com`, with photos and data that survive redeploys.

**Architecture:** A multi-stage `Dockerfile` builds the React SPA (only if `web/` exists), installs the server's production dependencies inside Linux (so `sharp`, `esbuild` and the Prisma engines get their linux-x64 binaries), and produces a `node:24-bookworm-slim` runtime that runs `prisma migrate deploy` and then `node --import tsx src/index.ts`. `docker-compose.yml` runs `app` and, behind the `bundled` profile, an optional `pothole-db` (PostGIS 18). By default the app uses the user's existing Dokploy Postgres service (switched to the PostGIS image) over `dokploy-network`. Dokploy's Traefik terminates TLS (Let's Encrypt) behind Cloudflare (SSL Full (strict)). All config comes from Dokploy's Environment tab via `env_file`, so later plans (2 AI worker, 3 portal API/SPA serving) add variables without touching the compose file.

**Tech Stack:** Docker (BuildKit), Docker Compose v2 spec (profiles, `env_file.required`, `depends_on.required`), Node 24, npm workspaces, Prisma 6 CLI at runtime, tsx, PostGIS `postgis/postgis:18-3.6`, Dokploy (Traefik, Let's Encrypt, volume/DB backups), Cloudflare proxy.

**Spec:** `docs/superpowers/specs/2026-11-28-pothole-portal-design.md` section 13 (plus 9 health check, 10 secrets). Deviations from the spec text, all deliberate: Postgres 18 + PostGIS 3.6 (matches dev since commit `b5f23de`), Node 24 runtime, external Dokploy Postgres as the default with the bundled db as an option, `TRUST_PROXY` made configurable.

**Depends on:** Plan 1 (merged on `feat/backend-ingestion`). Plans 2, 3, 4, 5 are optional at the time this plan runs:
- No `web/` workspace yet → the image ships an empty `/app/web/dist`; when Plan 5 merges, the next build includes the SPA with no Dockerfile change.
- Plan 3 (`2026-11-28-plan-3-portal-api.md`) serves the SPA when `WEB_DIST_DIR` is set (this plan sets it to `/app/web/dist`), requires `JWT_SECRET` (≥ 32 chars), defaults `COOKIE_SECURE` to true, and ships `server/scripts/create-user.ts` (`user:create`, password from `NEW_USER_PASSWORD`, piped stdin or a hidden prompt). Plan 2 reads `AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY`, `AI_TIMEOUT_MS`. Plan 1's `loadEnv` (`z.object`) ignores variables it does not know, so all of them can be set from day one.
- Plan 3 replaces `server/src/config/env.ts`, `server/src/http/app.ts` and `server/src/index.ts` wholesale and adds `server/src/config/env.test.ts`. Task 2 therefore keeps its tests in separate files and its source edits to a few lines. **Whichever of Plan 3 / Plan 6 merges second must keep both sides:** the `TRUST_PROXY` field in `env.ts`, `trustProxy?` in `AppDeps` with `app.set("trust proxy", deps.trustProxy ?? 1)`, and `trustProxy: env.TRUST_PROXY` in `index.ts`. Task 2's two test files catch a lost edit.
- Plan 3's `user:create` script uses `tsx --env-file=.env`, which fails in the container (no `.env`). The runbook therefore calls `tsx scripts/create-user.ts` directly. Changing that script to `--env-file-if-exists=.env` (as Task 1 does for `device:create`) is suggested to Plan 3.

**Conventions**
- Run all commands from the repo root in **Git Bash** unless a step says otherwise. Docker Desktop must be running, and the dev database must be up (`npm run db:up`) for `npm test`.
- Workspace flags use the package name: `-w @pothole/server`.
- TypeScript: `moduleResolution: "Bundler"`, imports without extensions, run by `tsx`, tested by Vitest.
- **Never commit secrets.** Real values live only in Dokploy's Environment tab (production) or in the git-ignored root `.env` (local compose verification). Never print `server/.env`.
- The local compose project is always started with `-p pothole-local` so it can't collide with the dev database project (`docker-compose.dev.yml`, project `agora-hackathon`) in the same folder.

---

## File Structure

```
Dockerfile                         multi-stage: web-build → prod-deps → runtime (node:24-bookworm-slim)
.dockerignore                      keep host node_modules/.env/dist/data out of the build context
docker-compose.yml                 Dokploy Compose service: app (+ pothole-db under profile "bundled")
docker-compose.local.yml           local verification override: host port 3100, local network instead of dokploy-network
.env.production.example            every production variable, placeholders only
docs/deploy/dokploy.md             step-by-step Dokploy runbook (setup, deploy, admin/devices, smoke test, backups, rollback)
README.md                          + "Deployment" section linking the runbook
package.json                       engines.node >=22.9 (needed for --env-file-if-exists)
package-lock.json                  prisma moves from dev to prod dependency
server/package.json                prisma → dependencies; device:create works without a .env file
server/.env.example                + TRUST_PROXY
server/src/config/env.ts           + TRUST_PROXY parsing
server/src/config/env-trust-proxy.test.ts  unit tests for TRUST_PROXY parsing (new)
server/src/http/app.ts             AppDeps.trustProxy (optional, default 1)
server/src/index.ts                pass env.TRUST_PROXY to createApp
server/test/integration/trust-proxy.test.ts   req.ip behaviour per TRUST_PROXY (new)
```

Task order keeps the container working with Plan 1 alone: Task 1 (runtime deps) → Task 2 (proxy config) → Task 3 (image) → Task 4 (compose + local verification) → Task 5 (runbook) → Task 6 (first production deploy, done by the operator on the VPS).

---

### Task 1: Runtime dependencies for the container

The runtime image runs `prisma migrate deploy` on every start, so the Prisma CLI must be a production dependency (the image installs with `--omit=dev`). The container has no `.env` file (Dokploy injects real environment variables), so `npm run device:create` must stop requiring one.

**Files:**
- Modify: `server/package.json` (move `prisma` to `dependencies`; `device:create` script)
- Modify: `package-lock.json` (regenerated by npm)
- Modify: `package.json` (`engines.node`)

- [ ] **Step 1: Confirm the current state (the "failing test")**

Run:
```bash
npm pkg get dependencies.prisma -w @pothole/server
```
Expected (prisma is not a production dependency yet):
```
{
  "@pothole/server": {}
}
```

- [ ] **Step 2: Move `prisma` to `dependencies`**

Run:
```bash
npm install -w @pothole/server prisma@^6.19.3 --save-prod
```
Expected: npm finishes without errors (audit notes are fine). `postinstall` runs `prisma generate` and prints `Generated Prisma Client`.

- [ ] **Step 3: Verify the move**

Run:
```bash
npm pkg get dependencies.prisma -w @pothole/server
git diff --stat package-lock.json
```
Expected: `"@pothole/server": "^6.19.3"`. The lockfile diff only deletes `"devOptional": true` / `"dev": true` lines on Prisma's packages (about 40 deletions, no version changes). If any version changed, run `git checkout package-lock.json server/package.json` and repeat Step 2.

- [ ] **Step 4: Make `device:create` work without a `.env` file**

In `server/package.json`, replace the `device:create` script line:
```json
    "device:create": "tsx --env-file=.env scripts/create-device.ts",
```
with:
```json
    "device:create": "tsx --env-file-if-exists=.env scripts/create-device.ts",
```
(tsx passes `--env-file-if-exists` through to Node; Node ≥ 22.9 loads `.env` when present and otherwise prints `.env not found. Continuing without it.` In the container the variables already come from the environment.)

The resulting `server/package.json` must be exactly:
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
    "device:create": "tsx --env-file-if-exists=.env scripts/create-device.ts",
    "postinstall": "prisma generate",
    "db:migrate": "prisma migrate deploy"
  },
  "dependencies": {
    "@pothole/shared": "*",
    "@prisma/client": "^6.19.3",
    "express": "^5.3.0",
    "express-rate-limit": "^8.7.5",
    "helmet": "^8.3.0",
    "multer": "^2.5.0",
    "pino": "^10.4.0",
    "prisma": "^6.19.3",
    "sharp": "^0.35.5",
    "tsx": "^4.23.15",
    "zod": "^4.6.7"
  },
  "devDependencies": {
    "@types/express": "^5.0.6",
    "@types/multer": "^2.3.0",
    "@types/node": "^22.20.7",
    "@types/supertest": "^7.2.1",
    "supertest": "^7.3.2"
  }
}
```

- [ ] **Step 5: Raise the Node floor to 22.9**

In the root `package.json`, replace:
```json
    "node": ">=22"
```
with:
```json
    "node": ">=22.9"
```

- [ ] **Step 6: Verify the script still loads the local `.env`**

Run (needs `npm run db:up` and an existing `server/.env`; do not print it):
```bash
npm run device:create -w @pothole/server -- --name "Plan6 Check"
```
Expected: `Device created: <uuid> (Plan6 Check)` and an `API key (shown once…)` line, with no `.env not found` notice. (The device lives in your dev database only.)

- [ ] **Step 7: Run the full test suite and type check**

Run:
```bash
npm test && npm run typecheck
```
Expected: every test file in `@pothole/shared` and `@pothole/server` passes (0 failed); `tsc` prints no errors.

- [ ] **Step 8: Commit**

```bash
git add package.json package-lock.json server/package.json
git commit -m "build(server): ship prisma CLI as a runtime dependency"
```

---

### Task 2: Configurable `trust proxy` (`TRUST_PROXY`)

`createApp` hard-codes `app.set("trust proxy", 1)`. In production a request passes Cloudflare → Traefik → app, and whether one or two hops should be trusted depends on how Dokploy's Traefik treats Cloudflare's `X-Forwarded-For` (runbook section 3.5). Make it an env setting whose default is the current value, so nothing changes until someone sets it.

Accepted values (same as Express's `trust proxy` setting): an integer hop count (`"1"`, `"2"`), `"true"`/`"false"`, or a comma-separated list of IPs/subnets/names (`"loopback, 10.0.0.0/8"`). Do **not** use `"true"` in production: it trusts any client-supplied `X-Forwarded-For`, and express-rate-limit logs `ERR_ERL_PERMISSIVE_TRUST_PROXY`.

**Files:**
- Create: `server/src/config/env-trust-proxy.test.ts`
- Create: `server/test/integration/trust-proxy.test.ts`
- Modify: `server/src/config/env.ts`
- Modify: `server/src/http/app.ts`
- Modify: `server/src/index.ts`
- Modify: `server/.env.example`

- [ ] **Step 1: Write the failing unit test for `loadEnv`**

Create `server/src/config/env-trust-proxy.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { loadEnv } from "./env";

const base = { DATABASE_URL: "postgresql://u:p@localhost:5432/db" };

describe("loadEnv TRUST_PROXY", () => {
  it("defaults to one trusted hop", () => {
    expect(loadEnv(base).TRUST_PROXY).toBe(1);
  });

  it("parses a hop count as a number", () => {
    expect(loadEnv({ ...base, TRUST_PROXY: "2" }).TRUST_PROXY).toBe(2);
  });

  it("parses true and false as booleans", () => {
    expect(loadEnv({ ...base, TRUST_PROXY: "false" }).TRUST_PROXY).toBe(false);
    expect(loadEnv({ ...base, TRUST_PROXY: "true" }).TRUST_PROXY).toBe(true);
  });

  it("keeps an address list as a string", () => {
    expect(loadEnv({ ...base, TRUST_PROXY: "loopback, 10.0.0.0/8" }).TRUST_PROXY).toBe("loopback, 10.0.0.0/8");
  });
});
```

- [ ] **Step 2: Write the failing integration test for `req.ip`**

Create `server/test/integration/trust-proxy.test.ts`. It mounts a probe route on the app returned by `createApp` (outside `/api`, so the JSON 404 handler does not catch it) and sends a two-entry `X-Forwarded-For`, as Cloudflare → Traefik would:
```ts
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/http/app";
import { prisma } from "../helpers/db";

async function ipSeenBy(trustProxy?: boolean | number | string): Promise<string> {
  const app = createApp({ prisma, photoDir: "unused", deviceRateLimitPerMin: 60, trustProxy });
  app.get("/__ip", (req, res) => {
    res.json({ ip: req.ip });
  });
  const res = await request(app).get("/__ip").set("X-Forwarded-For", "203.0.113.7, 198.51.100.2");
  return res.body.ip;
}

describe("trust proxy", () => {
  it("trusts one hop by default", async () => {
    expect(await ipSeenBy()).toBe("198.51.100.2");
  });

  it("trusts two hops when configured (Cloudflare + Traefik)", async () => {
    expect(await ipSeenBy(2)).toBe("203.0.113.7");
  });

  it("ignores X-Forwarded-For when disabled", async () => {
    const ip = await ipSeenBy(false);
    expect(ip).not.toBe("198.51.100.2");
    expect(ip).not.toBe("203.0.113.7");
  });
});
```

- [ ] **Step 3: Run both tests to verify they fail**

Run:
```bash
npm test -w @pothole/server -- src/config/env-trust-proxy.test.ts test/integration/trust-proxy.test.ts
```
Expected: FAIL. `env-trust-proxy.test.ts`: `expected undefined to be 1` (and similar). `trust-proxy.test.ts`: "two hops" fails with `expected '198.51.100.2' to be '203.0.113.7'` and "disabled" fails, because `trustProxy` is ignored. (Vitest does not type-check, so the unknown `trustProxy` property does not stop the run.)

- [ ] **Step 4: Parse `TRUST_PROXY` in `server/src/config/env.ts`**

Replace the whole file with:
```ts
import { z } from "zod";

/** Express "trust proxy" value: hop count, boolean, or comma-separated IPs/subnets. */
const TrustProxy = z
  .string()
  .default("1")
  .transform((v): boolean | number | string => {
    if (v === "true") return true;
    if (v === "false") return false;
    if (/^\d+$/.test(v)) return Number(v);
    return v;
  });

const Env = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().default(3000),
  PHOTO_DIR: z.string().default("./data/photos"),
  LOG_LEVEL: z.string().default("info"),
  DEVICE_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(60),
  TRUST_PROXY: TrustProxy,
});

export type Env = z.infer<typeof Env>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return Env.parse(source);
}
```
(Zod 4: `.default()` is on the inner string, so the default `"1"` still flows through `.transform()` and becomes the number `1`. Putting `.default()` after `.transform()` would skip the transform.)

- [ ] **Step 5: Accept `trustProxy` in `server/src/http/app.ts`**

Replace the whole file with:
```ts
import type { PrismaClient } from "@prisma/client";
import express from "express";
import helmet from "helmet";
import { errorHandler } from "./error-handler";
import { deviceRouter } from "./routes/device";
import { healthRouter } from "./routes/health";

export interface AppDeps {
  prisma: PrismaClient;
  photoDir: string;
  deviceRateLimitPerMin: number;
  /** Express "trust proxy" setting; defaults to 1 hop (Traefik). */
  trustProxy?: boolean | number | string;
}

export function createApp(deps: AppDeps) {
  const app = express();
  app.set("trust proxy", deps.trustProxy ?? 1);
  app.use(helmet());

  app.use("/api", healthRouter(deps));
  app.use("/api/v1/device", deviceRouter(deps));

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Route not found" } });
  });
  app.use(errorHandler);
  return app;
}
```

- [ ] **Step 6: Pass the setting from `server/src/index.ts`**

Replace the `createApp` line:
```ts
const app = createApp({ prisma, photoDir: env.PHOTO_DIR, deviceRateLimitPerMin: env.DEVICE_RATE_LIMIT_PER_MIN });
```
with:
```ts
const app = createApp({
  prisma,
  photoDir: env.PHOTO_DIR,
  deviceRateLimitPerMin: env.DEVICE_RATE_LIMIT_PER_MIN,
  trustProxy: env.TRUST_PROXY,
});
```

- [ ] **Step 7: Document it in `server/.env.example`**

Replace the whole file with:
```
DATABASE_URL=postgresql://pothole:pothole@localhost:5433/pothole
PORT=3000
PHOTO_DIR=./data/photos
LOG_LEVEL=info
DEVICE_RATE_LIMIT_PER_MIN=60
# Express "trust proxy": hop count (1 = one reverse proxy), false, or an IP/subnet list
TRUST_PROXY=1
```

- [ ] **Step 8: Run the tests to verify they pass**

Run:
```bash
npm test -w @pothole/server -- src/config/env-trust-proxy.test.ts test/integration/trust-proxy.test.ts
```
Expected: PASS — 2 test files, 7 tests passed.

- [ ] **Step 9: Run the full suite and type check**

Run:
```bash
npm test && npm run typecheck
```
Expected: all tests pass (0 failed); no `tsc` errors.

- [ ] **Step 10: Commit**

```bash
git add server/src/config/env.ts server/src/config/env-trust-proxy.test.ts server/src/http/app.ts server/src/index.ts server/.env.example server/test/integration/trust-proxy.test.ts
git commit -m "feat(server): make trust proxy configurable via TRUST_PROXY"
```

---

### Task 3: Production Docker image

One image serves the API, the SPA (once `web/` exists) and runs migrations. Everything native (`sharp`'s libvips, `esbuild` for tsx, Prisma's query/schema engines) is installed inside Linux by `npm ci` from the committed lockfile; host `node_modules` never enter the build context. The lockfile already lists the linux-x64 optional packages (`@img/sharp-linux-x64`, `@esbuild/linux-x64`), so `npm ci` on Linux picks them up.

Design notes:
- `web-build` stage: `npm ci` (dev deps included), then `npm run build -w @pothole/web` **only if `web/` exists**; `mkdir -p web/dist` guarantees the path the runtime stage copies, so the image builds with Plan 1 alone.
- `prod-deps` stage: `npm ci --omit=dev -w @pothole/server` installs only the server's production tree (plus the linked `@pothole/shared`), then `prisma generate` writes the client for `debian-openssl-3.0.x`. `openssl` is installed in the base image so Prisma detects the right engine.
- `runtime` stage: copies `node_modules`, `shared/`, `server/` and `web/dist`; runs as the unprivileged `node` user; `/data/photos` is created and owned by `node`, so a new named volume mounted there inherits that ownership.
- `CMD` runs `prisma migrate deploy` and then `exec node --import tsx src/index.ts`: one Node process (no npm/tsx wrapper), so `SIGTERM` from Docker reaches the existing graceful-shutdown handler. The command is inline (no shell script) so Windows CRLF checkouts cannot break it.
- `HEALTHCHECK` uses Node's built-in `fetch` (the slim image has no curl). `--start-period=60s` covers migrations on first boot.
- Trade-off: the whole context is copied before `npm ci`, so dependency layers are rebuilt on every commit (about 2–4 minutes on the VPS). Copying per-workspace `package.json` files first would cache better, but `web/` and `simulator/` may not exist yet and `COPY` fails on missing paths. Revisit once all workspaces are merged.

**Files:**
- Create: `Dockerfile`
- Create: `.dockerignore`

- [ ] **Step 1: Confirm there is no image yet (the "failing test")**

Run:
```bash
docker build -t pothole-dashboard:local .
```
Expected: FAIL with `failed to read dockerfile: open Dockerfile: no such file or directory`.

- [ ] **Step 2: Create `.dockerignore`**

```
.git
**/node_modules
**/.env
**/.env.*
**/dist
**/data
**/coverage
playwright-report
test-results
docs
*.log
```
(`**/dist` keeps a host-built `web/dist` out, so the SPA is always built inside the image; `**/data` keeps local photos out; `**/.env*` keeps secrets out of the build context.)

- [ ] **Step 3: Create `Dockerfile`**

```dockerfile
# Production image: API + SPA + migrations. See docs/deploy/dokploy.md.

FROM node:24-bookworm-slim AS base
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
ENV NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_FUND=false NPM_CONFIG_AUDIT=false \
    CHECKPOINT_DISABLE=1 PRISMA_HIDE_UPDATE_MESSAGE=1
WORKDIR /app

# Builds the React SPA when the web workspace exists (Plan 5); otherwise leaves an empty web/dist.
FROM base AS web-build
COPY . .
RUN npm ci \
 && if [ -d web ]; then npm run build -w @pothole/web; fi \
 && mkdir -p web/dist

# Production dependencies of the server only (native binaries resolved for linux-x64 here).
FROM base AS prod-deps
COPY . .
RUN npm ci --omit=dev -w @pothole/server \
 && cd server && npx --no-install prisma generate

FROM base AS runtime
ENV NODE_ENV=production PORT=3000 PHOTO_DIR=/data/photos WEB_DIST_DIR=/app/web/dist \
    PATH=/app/node_modules/.bin:$PATH
COPY --from=prod-deps /app/package.json ./package.json
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/shared ./shared
COPY --from=prod-deps /app/server ./server
COPY --from=web-build /app/web/dist ./web/dist
RUN mkdir -p /data/photos && chown -R node:node /data
USER node
WORKDIR /app/server
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=60s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["sh", "-c", "prisma migrate deploy && exec node --import tsx src/index.ts"]
```

- [ ] **Step 4: Build the image**

Run:
```bash
docker build -t pothole-dashboard:local .
```
Expected: the build finishes with `naming to docker.io/library/pothole-dashboard:local done`. In the `prod-deps` step the log shows `✔ Generated Prisma Client (v6.19.3)`. First build takes a few minutes.

- [ ] **Step 5: Verify native modules, Prisma and layout inside the image**

Run:
```bash
docker run --rm pothole-dashboard:local sh -c '
  node -e "import(\"sharp\").then(s => console.log(\"sharp\", s.default.versions.sharp))" &&
  prisma --version | grep -E "^(prisma|@prisma/client) " &&
  ls /app/node_modules/.prisma/client | grep libquery_engine &&
  id -un && stat -c "%U %n" /data/photos && ls -d /app/web/dist'
```
Expected (versions may be newer patch releases):
```
sharp 0.35.5
prisma                  : 6.19.3
@prisma/client          : 6.19.3
libquery_engine-debian-openssl-3.0.x.so.node
node
node /data/photos
/app/web/dist
```

- [ ] **Step 6: Note the image size**

Run:
```bash
docker image ls pothole-dashboard:local --format '{{.Repository}}:{{.Tag}} {{.Size}}'
```
Expected: roughly 750–800 MB with Plan 1 alone (measured 778 MB during planning: ~230 MB Node slim base, the rest mostly Prisma engines and production `node_modules`). Write the measured number in the commit message body. It is not a blocker; size can be trimmed later (e.g. pruning unused Prisma engines).

- [ ] **Step 7: Verify it also builds the SPA when `web/` exists (only if Plan 5 is merged)**

Skip this step if there is no `web/` directory. Otherwise run:
```bash
docker build --target web-build -t pothole-web-build:local . && docker run --rm pothole-web-build:local ls web/dist
```
Expected: `assets` and `index.html` are listed. (The Vite build has MSW mocks off by default; never pass `VITE_USE_MOCKS=true` to a production build.) Clean up with `docker image rm pothole-web-build:local`.

- [ ] **Step 8: Commit**

```bash
git add Dockerfile .dockerignore
git commit -m "build: add multi-stage production Dockerfile" -m "Image size (Plan 1 only): <measured size from Step 6>"
```

---

### Task 4: Compose stack, production env template and local verification

`docker-compose.yml` is what Dokploy runs (`docker compose -p <appName> -f docker-compose.yml up -d --build`). Dokploy writes the service's Environment tab to `.env` next to the compose file; Compose reads it for `${…}` interpolation and for `COMPOSE_PROFILES`, and `env_file` passes every variable into the app. Because of `env_file`, Plans 2 and 3 can add variables (e.g. `AI_TIMEOUT_MS`, scoring overrides) without editing this file.

Design notes:
- `pothole-db` is behind the `bundled` profile. `depends_on … required: false` lets `app` start alone when the profile is off (external DB).
- The db service is named `pothole-db`, not `db`: the app also joins the shared `dokploy-network`, where another project's `db` container could answer to the same DNS name.
- `pothole-db`'s healthcheck uses `pg_isready -h 127.0.0.1`. Over the Unix socket it reports ready during `initdb`'s temporary server, which made the app hit `P1001: Can't reach database server` and restart during planning. TCP waits for the real server.
- `POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:-}`: Compose interpolates inactive-profile services too, so `:?` would break the external-DB mode. The Postgres image itself refuses to start with an empty password, so the bundled mode still fails loudly.
- Postgres 18 images store data in `/var/lib/postgresql/18/docker`; the volume is mounted at `/var/lib/postgresql` (same as `docker-compose.dev.yml`).
- No `ports:` and no `container_name` (Dokploy docs: it breaks logs/metrics). Traefik reaches `app:3000` over `dokploy-network`; Dokploy adds the Traefik labels when a domain is configured in its UI.
- `PHOTO_DIR` and `WEB_DIST_DIR` are set under `environment`, which overrides `env_file`, so a stray value in Dokploy cannot point photos outside the volume.
- `docker-compose.local.yml` (local only) publishes host port 3100 (3000 is the dev server) and turns `dokploy-network` into a throwaway local network, so nothing has to be pre-created on a dev machine.

**Files:**
- Create: `docker-compose.yml`
- Create: `docker-compose.local.yml`
- Create: `.env.production.example`

- [ ] **Step 1: Confirm the stack does not exist yet (the "failing test")**

Run:
```bash
docker compose -p pothole-local -f docker-compose.yml config --services
```
Expected: FAIL with `open …/docker-compose.yml: The system cannot find the file specified` (or `no such file or directory`).

- [ ] **Step 2: Create `docker-compose.yml`**

```yaml
# Production stack for Dokploy (Compose service). See docs/deploy/dokploy.md.
# - Database: external Dokploy Postgres by default; set COMPOSE_PROFILES=bundled to run pothole-db here.
# - No host ports: Dokploy's Traefik routes the domain to app:3000.
# - All variables from Dokploy's Environment tab (written to .env) reach the app via env_file.

services:
  app:
    build:
      context: .
      dockerfile: Dockerfile
    restart: unless-stopped
    init: true
    env_file:
      - path: .env
        required: false
    environment:
      # Fixed by the image/volume layout; these override anything in .env.
      PHOTO_DIR: /data/photos
      WEB_DIST_DIR: /app/web/dist
    volumes:
      - photos:/data/photos
    # Healthcheck (GET /api/health) comes from the Dockerfile HEALTHCHECK.
    depends_on:
      pothole-db:
        condition: service_healthy
        required: false
    networks:
      - default
      - dokploy-network

  pothole-db:
    image: postgis/postgis:18-3.6
    profiles: [bundled]
    restart: unless-stopped
    environment:
      POSTGRES_USER: pothole
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:-}
      POSTGRES_DB: pothole
    volumes:
      # Postgres 18 images keep data under /var/lib/postgresql/18/docker: mount the parent.
      - pgdata:/var/lib/postgresql
    healthcheck:
      # -h forces TCP so the check fails during initdb (its temp server listens on the socket only).
      test: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -U pothole -d pothole"]
      interval: 5s
      timeout: 5s
      retries: 20
    networks:
      - default

volumes:
  photos:
  pgdata:

networks:
  dokploy-network:
    external: true
```

- [ ] **Step 3: Create `docker-compose.local.yml`**

```yaml
# Local verification only (Dokploy never reads this file):
#   docker compose -p pothole-local -f docker-compose.yml -f docker-compose.local.yml up -d --build --wait
# Publishes the app on host port 3100 and replaces Dokploy's external network with a local one.
services:
  app:
    ports:
      - "3100:3000"

networks:
  dokploy-network:
    external: false
```

- [ ] **Step 4: Create `.env.production.example`**

```
# Production environment for the Dokploy Compose service (docs/deploy/dokploy.md).
# Paste into Dokploy -> Compose service -> Environment and replace every CHANGE_ME.
# Never commit real values. Use hex secrets (openssl rand -hex 32) so URLs need no escaping.

# --- Database: choose ONE block ---
# (a) External Dokploy Postgres (default). Host = the Postgres service's internal host
#     (its "Internal Connection URL" in Dokploy); database "pothole" created in runbook step 2.3.
DATABASE_URL=postgresql://postgres:CHANGE_ME@CHANGE_ME_INTERNAL_HOST:5432/pothole

# (b) Bundled PostGIS from docker-compose.yml: comment out (a) and uncomment all three lines.
# COMPOSE_PROFILES=bundled
# POSTGRES_PASSWORD=CHANGE_ME
# DATABASE_URL=postgresql://pothole:CHANGE_ME@pothole-db:5432/pothole

# --- Auth (used from Plan 3) ---
JWT_SECRET=CHANGE_ME
COOKIE_SECURE=true

# --- AI photo verification (used from Plan 2) ---
AI_PROVIDER=openai
AI_MODEL=gpt-5.4-nano
AI_API_KEY=CHANGE_ME

# --- Public URL and proxy ---
PUBLIC_URL=https://agora-hack.razifauzi.com
# 1 = trust Traefik only. Set 2 only after Traefik trusts Cloudflare's IPs (runbook section 3.5).
TRUST_PROXY=1

# --- Fixed by the image; docker-compose.yml forces these values (listed for reference) ---
PHOTO_DIR=/data/photos
WEB_DIST_DIR=/app/web/dist

# --- Optional ---
LOG_LEVEL=info
DEVICE_RATE_LIMIT_PER_MIN=60
```

- [ ] **Step 5: Validate the compose file in both modes**

Run (no root `.env` must exist yet; `ls .env` should say "No such file"):
```bash
docker compose -p pothole-local -f docker-compose.yml config --services
echo ---
COMPOSE_PROFILES=bundled docker compose -p pothole-local -f docker-compose.yml config --services
```
Expected:
```
app
---
pothole-db
app
```

- [ ] **Step 6: Create a local, git-ignored root `.env` for the bundled stack**

Run:
```bash
cat > .env <<'EOF'
COMPOSE_PROFILES=bundled
POSTGRES_PASSWORD=localpass
DATABASE_URL=postgresql://pothole:localpass@pothole-db:5432/pothole
JWT_SECRET=local-only-secret-0123456789abcdef0123456789abcdef
COOKIE_SECURE=false
PUBLIC_URL=http://localhost:3100
AI_PROVIDER=none
TRUST_PROXY=1
EOF
git check-ignore -v .env
```
Expected: `.gitignore:3:.env	.env` (the file is ignored and will never be committed). These are throwaway local values, not secrets.

- [ ] **Step 7: Start the bundled stack and wait for health**

Run:
```bash
docker compose -p pothole-local -f docker-compose.yml -f docker-compose.local.yml up -d --build --wait
docker compose -p pothole-local -f docker-compose.yml -f docker-compose.local.yml ps
```
Expected: the last lines of `up` are `Container pothole-local-pothole-db-1 Healthy` and `Container pothole-local-app-1 Healthy`; `ps` shows both `(healthy)` and app on `0.0.0.0:3100->3000/tcp`. About 30–40 s on first start.

- [ ] **Step 8: Check health, migrations and logs**

Run:
```bash
curl -s localhost:3100/api/health; echo
docker compose -p pothole-local -f docker-compose.yml -f docker-compose.local.yml logs app | grep -E "migrations have been successfully applied|API listening|P1001"
```
Expected: `{"status":"ok","db":"ok"}`, then `All migrations have been successfully applied.` and a JSON log line containing `"msg":"API listening on http://localhost:3000"`. No `P1001` line.

- [ ] **Step 9: Register a device inside the container**

Run:
```bash
docker compose -p pothole-local -f docker-compose.yml -f docker-compose.local.yml exec app npm run device:create -- --name "Local Car"
```
Expected: `.env not found. Continuing without it.`, then `Device created: <uuid> (Local Car)` and `API key (shown once, store it on the device): <KEY>`. Copy the key for the next step.

- [ ] **Step 10: Device report round trip (create, then duplicate)**

Run (replace `<KEY>`):
```bash
mkdir -p data
(cd server && node -e "require('sharp')({create:{width:64,height:64,channels:3,background:'#555555'}}).jpeg().toFile('../data/smoke.jpg').then(()=>console.log('jpeg ok'))")
KEY='<KEY>'
ID=$(node -e "console.log(crypto.randomUUID())")
DATA="{\"clientReportId\":\"$ID\",\"gps\":{\"lat\":3.139,\"lng\":101.6869,\"headingDeg\":90,\"speedKmh\":30},\"accel\":{\"peakG\":2.1}}"
for i in 1 2; do
  curl -s -w ' HTTP %{http_code}\n' -H "X-Device-Key: $KEY" --form-string "data=$DATA" \
    -F "photo=@data/smoke.jpg;type=image/jpeg" http://localhost:3100/api/v1/device/reports
done
docker compose -p pothole-local -f docker-compose.yml -f docker-compose.local.yml exec app sh -c 'find /data/photos -type f | wc -l'
```
Expected:
```
jpeg ok
{"reportId":"<r>","potholeId":"<p>","isNewPothole":true} HTTP 201
{"reportId":"<r>","potholeId":"<p>","isNewPothole":false} HTTP 200
2
```
(Same ids both times; `2` = photo + thumbnail written by sharp inside the container. `data/` is git-ignored.)

- [ ] **Step 11: Data and photos survive a redeploy**

Run (`down` without `-v` keeps the volumes, like a Dokploy redeploy):
```bash
docker compose -p pothole-local -f docker-compose.yml -f docker-compose.local.yml down
docker compose -p pothole-local -f docker-compose.yml -f docker-compose.local.yml up -d --wait
docker compose -p pothole-local -f docker-compose.yml -f docker-compose.local.yml exec pothole-db psql -U pothole -d pothole -tAc 'SELECT count(*) FROM "Report"'
docker compose -p pothole-local -f docker-compose.yml -f docker-compose.local.yml exec app sh -c 'find /data/photos -type f | wc -l'
docker compose -p pothole-local -f docker-compose.yml -f docker-compose.local.yml logs app | grep "No pending migrations"
```
Expected: `1`, `2`, and `No pending migrations to apply.`

- [ ] **Step 12: Graceful shutdown**

Run:
```bash
docker compose -p pothole-local -f docker-compose.yml -f docker-compose.local.yml stop app
docker inspect pothole-local-app-1 --format '{{.State.ExitCode}}'
docker compose -p pothole-local -f docker-compose.yml -f docker-compose.local.yml start app
```
Expected: `stop` returns in a few seconds (not the 10 s kill timeout) and the exit code is `0` (SIGTERM reached `src/index.ts`'s shutdown handler through `init`). If it is `137`, the signal is not reaching Node: check that the `CMD` still uses `exec node …`.

- [ ] **Step 13: Simulator against the container (only if Plan 4 is merged)**

Skip if there is no `simulator/` directory. Otherwise (reuse `<KEY>` from Step 9):
```bash
npm run sim -w @pothole/simulator -- --url http://localhost:3100 --keys "$KEY" --reports 20 --interval 200ms --seed 42
```
Expected: the summary ends with `Errors         : 0` and `201 Created` + `200 Duplicate` adding up to `Total requests`.

- [ ] **Step 14: SPA served by Express (only if Plans 3 and 5 are merged)**

Skip unless both `web/` exists and the server serves `WEB_DIST_DIR` (Plan 3). Otherwise rebuild and check:
```bash
docker compose -p pothole-local -f docker-compose.yml -f docker-compose.local.yml up -d --build --wait
curl -s localhost:3100/ | grep -c '<div id="root">'
curl -s -o /dev/null -w '%{http_code} %{content_type}\n' localhost:3100/potholes
curl -s -o /dev/null -w '%{http_code}\n' localhost:3100/api/nope
```
Expected: `1`; `200 text/html; charset=utf-8` (client-side route falls back to `index.html`); `404` (unknown API routes still return the JSON 404, not the SPA).

- [ ] **Step 15: Clean up the local stack**

Run:
```bash
docker compose -p pothole-local -f docker-compose.yml -f docker-compose.local.yml down -v
rm -f data/smoke.jpg
```
Expected: containers, `pothole-local_photos`, `pothole-local_pgdata` and both networks are removed. Keep the root `.env` for future local checks (it is ignored), or delete it.

- [ ] **Step 16: Commit**

```bash
git add docker-compose.yml docker-compose.local.yml .env.production.example
git commit -m "build: add Dokploy compose stack with optional bundled PostGIS"
```

---

### Task 5: Dokploy runbook and README

**Files:**
- Create: `docs/deploy/dokploy.md`
- Modify: `README.md` (append a "Deployment" section)

- [ ] **Step 1: Create `docs/deploy/dokploy.md`**

Create the file with this content (sections 1–4). Step 2 appends sections 5–10 to the same file.

````markdown
# Deploying to Dokploy

Production: **https://agora-hack.razifauzi.com** — Dokploy on an x86_64 VPS, Cloudflare proxy in front,
Dokploy's Traefik terminating TLS with Let's Encrypt, auto-deploy from GitHub
`razifauzi/pothole-dashboard` branch `main`.

```
ESP Mosaico / browser ──HTTPS──▶ Cloudflare (proxy, SSL Full (strict))
                                   ──HTTPS──▶ Traefik (Dokploy, Let's Encrypt cert)
                                                ──HTTP──▶ app:3000 (dokploy-network)
                                                            ├─ volume photos → /data/photos
                                                            └─ Postgres 18 + PostGIS 3.6
                                                               (a) Dokploy Postgres service (default)
                                                               (b) pothole-db in this stack (profile "bundled")
```

Files involved: `Dockerfile`, `docker-compose.yml`, `.env.production.example`.
On every start the container runs `prisma migrate deploy`, then the server. Health: `GET /api/health`.

## 1. Prerequisites

- Dokploy installed on the VPS, with the GitHub provider connected (Dokploy → Settings → Git → GitHub)
  and access granted to `razifauzi/pothole-dashboard`.
- An S3-compatible backup destination added in Dokploy → Settings → S3 Destinations (needed in section 8).
- The domain `razifauzi.com` on Cloudflare.
- At least 2 GB RAM free for the build (Vite + `npm ci`). On a 1–2 GB VPS add swap first.

## 2. Database

Pick **one** option. (a) is the default.

### 2.1 Option (a): existing Dokploy Postgres 18 service, switched to PostGIS

1. Back it up first: open the Postgres service → **Backups** → run a manual backup (or `pg_dumpall` from its terminal).
2. **General → Docker Image**: replace `postgres:18` with `postgis/postgis:18-3.6` → **Save** → **Redeploy**.
   Do not change its volume/mount: `postgis/postgis:18-3.6` is built on the official `postgres:18` image and uses the same data directory, so existing databases stay.
3. Open the service's terminal (**Docker Terminal**, shell `sh`) and check the server came back with your data:
   ```sh
   psql -U "$POSTGRES_USER" -c 'SELECT version();' -c '\l'
   ```
   Expected: `PostgreSQL 18.x` and your existing databases listed.
4. Create the app database and prove PostGIS is available (the app's first migration also runs `CREATE EXTENSION IF NOT EXISTS postgis`):
   ```sh
   psql -U "$POSTGRES_USER" -c 'CREATE DATABASE pothole;'
   psql -U "$POSTGRES_USER" -d pothole -c 'CREATE EXTENSION IF NOT EXISTS postgis;' -c 'SELECT postgis_lib_version();'
   ```
   Expected: `CREATE DATABASE`, `CREATE EXTENSION`, and `3.6.x`.
5. Note the **Internal Host** and credentials from the service's **Internal Credentials** box. The app's URL is:
   `DATABASE_URL=postgresql://<user>:<password>@<internal-host>:5432/pothole`
   The app reaches it over `dokploy-network`, which `docker-compose.yml` already joins.
   If the password contains `@ : / ? # %`, URL-encode it (or rotate it to a hex password).

### 2.2 Option (b): bundled PostGIS inside this compose stack

Add these to the service environment (section 3.2) instead of the option (a) `DATABASE_URL`:
```
COMPOSE_PROFILES=bundled
POSTGRES_PASSWORD=<openssl rand -hex 24>
DATABASE_URL=postgresql://pothole:<same password>@pothole-db:5432/pothole
```
Docker Compose reads `COMPOSE_PROFILES` from the `.env` file Dokploy writes, so `pothole-db` starts with the app,
stores data in the named volume `<appName>_pgdata` (mounted at `/var/lib/postgresql`, the Postgres 18 layout) and
the app waits for its healthcheck. The database is never exposed outside the stack.

## 3. Create the Compose service

### 3.1 Service

1. Dokploy → your project → **Create Service → Compose**. Name: `pothole`. Compose type: **Docker Compose**.
2. **General → Provider: GitHub**. Repository `razifauzi/pothole-dashboard`, branch `main`, Compose path `./docker-compose.yml`. **Save**.
3. Keep **Autodeploy** on (every push to `main` redeploys).
4. Leave **Isolated Deployments** off: option (a) needs the app on the shared `dokploy-network`.

### 3.2 Environment

**Environment** tab: paste `.env.production.example` and replace every `CHANGE_ME`. Generate secrets on any machine with
`openssl rand -hex 32`. Required now: `DATABASE_URL`. Set the rest now as well, so later releases need no edits:
`JWT_SECRET`, `COOKIE_SECURE=true`, `AI_PROVIDER=openai`, `AI_MODEL=gpt-5.4-nano`, `AI_API_KEY`,
`PUBLIC_URL=https://agora-hack.razifauzi.com`, `TRUST_PROXY=1`. **Save.**

Dokploy writes these to `.env` next to `docker-compose.yml`; `env_file` hands all of them to the app.
`PHOTO_DIR` and `WEB_DIST_DIR` are forced by `docker-compose.yml`. Changing a variable needs a **Redeploy**.
Never put real values in git.

### 3.3 Domain and HTTPS

**Domains → Add Domain**: Host `agora-hack.razifauzi.com`, Path `/`, Service Name `app`, Container Port `3000`,
**HTTPS on**, Certificate Provider **Let's Encrypt**. **Save**. **Preview Compose** must now show `traefik.*` labels on `app`.
There are no host ports: Traefik reaches the container over `dokploy-network`.

### 3.4 Cloudflare DNS and SSL

Let's Encrypt validates with HTTP-01 on port 80, and Full (strict) needs a valid origin certificate. So the first
certificate is issued with the proxy off:

1. Cloudflare → DNS: `A agora-hack → <VPS IPv4>`, proxy status **DNS only** (grey cloud) for now.
2. Deploy (section 4). Within a minute of the app turning healthy,
   `curl -sI https://agora-hack.razifauzi.com/api/health` must answer `HTTP/2 200` with a valid certificate
   (no `-k`). `curl -v` shows `issuer: C=US; O=Let's Encrypt`.
3. Switch the record to **Proxied** (orange cloud).
4. Cloudflare → SSL/TLS → Overview: encryption mode **Full (strict)**.
5. Renewals (every ~60 days) also use HTTP-01 through Cloudflare. Cloudflare must forward `http://…/.well-known/acme-challenge/*`
   to the origin on port 80 instead of redirecting it: leave **Always Use HTTPS** off for this hostname (Traefik already
   redirects HTTP to HTTPS), or add a Configuration Rule for that path that turns it off.
   Fallback if renewals ever fail: install a Cloudflare **Origin CA** certificate as a custom certificate in Dokploy
   (Full (strict) accepts it) and remove the Let's Encrypt option from the domain.

### 3.5 Real client IPs (`TRUST_PROXY`)

Requests arrive as client → Cloudflare → Traefik → app. With the default `TRUST_PROXY=1` the app sees the address
Traefik reports. Traefik only keeps Cloudflare's `X-Forwarded-For` if it trusts Cloudflare's IPs; by default it
replaces it, so the app sees a Cloudflare edge IP. That is harmless for devices (they are rate-limited per device
key) but makes the per-IP login limit (Plan 3) shared by everyone using the same edge.

To see real client IPs:
1. Dokploy → **Web Server → Traefik → Modify** (`traefik.yml`), under the `web` and `websecure` entry points add
   `forwardedHeaders: { trustedIPs: [ … ] }` with the current ranges from https://www.cloudflare.com/ips-v4 and
   https://www.cloudflare.com/ips-v6. Reload Traefik.
2. Set `TRUST_PROXY=2` (Cloudflare + Traefik) in the service environment and **Redeploy**.

Never set `TRUST_PROXY=true`: it trusts any client-supplied header. Optionally firewall ports 80/443 on the VPS to
Cloudflare's ranges so nobody can bypass the proxy.

## 4. Deploy

Click **Deploy** (or push to `main`). In **Deployments → logs**, expect the image build, then in **Logs** (app):
```
1 migration found in prisma/migrations        (first deploy; later: "No pending migrations to apply.")
All migrations have been successfully applied.
{"level":30,…,"msg":"API listening on http://localhost:3000"}
```
The container turns `healthy` after `/api/health` answers (start period 60 s). Then:
```bash
curl -s https://agora-hack.razifauzi.com/api/health
```
Expected: `{"status":"ok","db":"ok"}`.
````


- [ ] **Step 2: Append sections 5–10 to `docs/deploy/dokploy.md`**

Append exactly this content to the end of the file:

````markdown

## 5. First admin user (after Plan 3 is deployed)

Portal login arrives with Plan 3. Until then, skip this section. Once deployed:
Dokploy → `pothole` service → **Docker Terminal** → container `app` → shell `sh` (working directory `/app/server`)
and run Plan 3's user CLI directly with `tsx` (the container has no `.env`, so `npm run user:create` would fail
while that script uses `--env-file=.env`):
```sh
tsx scripts/create-user.ts --email <admin email> --name "Admin" --role ADMIN
```
It asks for the password with a hidden prompt (or reads `NEW_USER_PASSWORD` / the first line of piped stdin) and
never prints it. Then log in at https://agora-hack.razifauzi.com.

## 6. Register devices

In the same container terminal, once per ESP Mosaico device:
```sh
npm run device:create -- --name "Car 1"
```
Output: `.env not found. Continuing without it.` (expected), `Device created: <id> (Car 1)` and
`API key (shown once, store it on the device): <key>`. Store the key on the device; it cannot be shown again
(after Plan 3 an admin can rotate it in the portal). Firmware settings: base URL `https://agora-hack.razifauzi.com`,
header `X-Device-Key: <key>`. The device connects to Cloudflare's edge certificate, so the firmware needs a current
root CA bundle (not a pinned leaf certificate). Create one extra device named `Smoke Test` for section 7.

## 7. Smoke test against the public URL

From a dev machine with the repo checked out (Git Bash):
```bash
URL=https://agora-hack.razifauzi.com
KEY='<Smoke Test key>'
curl -s "$URL/api/health"; echo
mkdir -p data
(cd server && node -e "require('sharp')({create:{width:64,height:64,channels:3,background:'#555555'}}).jpeg().toFile('../data/smoke.jpg').then(()=>console.log('jpeg ok'))")
ID=$(node -e "console.log(crypto.randomUUID())")
DATA="{\"clientReportId\":\"$ID\",\"gps\":{\"lat\":3.139,\"lng\":101.6869,\"headingDeg\":90,\"speedKmh\":30},\"accel\":{\"peakG\":2.1}}"
for i in 1 2; do
  curl -s -w ' HTTP %{http_code}\n' -H "X-Device-Key: $KEY" --form-string "data=$DATA" \
    -F "photo=@data/smoke.jpg;type=image/jpeg" "$URL/api/v1/device/reports"
done
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H "X-Device-Key: wrong" "$URL/api/v1/device/heartbeat"
```
Expected: `{"status":"ok","db":"ok"}`; `… "isNewPothole":true} HTTP 201`; the same ids with `"isNewPothole":false} HTTP 200`; `401`.

With the simulator (Plan 4), keep the run small, since it creates real rows:
```bash
npm run sim -w @pothole/simulator -- --url https://agora-hack.razifauzi.com --keys "$KEY" --reports 10 --interval 1s --seed 42
```
Expected: the summary ends with `Errors         : 0`.

After Plans 3 and 5: open the site, log in as the admin, and check that the smoke potholes are on the map and list.
Reject them as `NOT_POTHOLE`, then deactivate the smoke device in the portal (or in the Postgres terminal:
`UPDATE "Device" SET active = false WHERE name = 'Smoke Test';`).

## 8. Backups

| What | Where it lives | How |
|---|---|---|
| Database, option (a) | Dokploy Postgres service | Postgres service → **Backups** → destination = your S3, database `pothole`, schedule `0 3 * * *`, keep ≥ 14. Click **Test/Run now** once and check the object appears in S3. |
| Database, option (b) | volume `<appName>_pgdata` | Prefer a logical dump: Dokploy → service → **Schedules** (cron command in container `pothole-db`): `pg_dump -U pothole -Fc pothole > /var/lib/postgresql/pothole-$(date +%u).dump` daily, then a **Volume Backup** of `<appName>_pgdata` to S3 after it (the dumps travel with the volume; 7 rolling files). A raw volume copy of a running Postgres is not guaranteed consistent; restore from the `.dump` with `pg_restore`. |
| Photos | volume `<appName>_photos` | Service → **Volume Backups** → volume `<appName>_photos`, destination S3, schedule `30 3 * * *`. |

`<appName>` is the Compose service's app name shown in Dokploy (volume names are `<appName>_<volume>`).
Run a restore drill once: restore the latest DB backup into a scratch database
(`CREATE DATABASE pothole_restore;` then `pg_restore -U <user> -d pothole_restore <file>`) and count `"Report"` rows.

Before deploying a release that contains a new Prisma migration, run a manual DB backup first (migrations only go forward).

## 9. Rollback

- **Code**: revert on `main` and push. Autodeploy builds the previous code:
  ```bash
  git revert <bad-commit-sha> && git push origin main
  ```
  Data and photos are in volumes/the DB service and are untouched by redeploys.
- **Bad migration**: `prisma migrate deploy` never rolls back. If a release's migration broke data, stop the app
  (service → **Stop**), restore the DB backup taken before the deploy (section 8), revert the commit that added the
  migration, push, and deploy. Additive migrations (new tables/nullable columns) usually do not need a DB restore to
  run the previous code.
- **Config**: fix the variable in **Environment** and **Redeploy**.

## 10. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Cloudflare `526 Invalid SSL certificate` | Origin has no valid cert yet. Set the DNS record to DNS only, wait for Let's Encrypt (section 3.4), then re-enable the proxy. |
| Cloudflare `521/522` | App not healthy or the domain is not attached to service `app` port `3000`. Check **Logs** and **Domains**. |
| `P1001: Can't reach database server` in logs | Wrong host in `DATABASE_URL`, app not on `dokploy-network` (Isolated Deployments on?), or the bundled db is not running (`COMPOSE_PROFILES=bundled` missing). |
| `extension "postgis" is not available` | Postgres service still runs `postgres:18`; do section 2.1 step 2. |
| `EACCES: permission denied … /data/photos` | `/data/photos` is a bind mount owned by root. Use the named volume from `docker-compose.yml` or `chown 1000:1000` the host directory. |
| `ERR_ERL_PERMISSIVE_TRUST_PROXY` warning | `TRUST_PROXY=true`; set a hop count (section 3.5). |
| Container `unhealthy`, restarting | `docker logs` in the service terminal: Zod env validation errors name the missing variable. |
| Build killed / `exit code: 137` during `npm ci` or `vite build` | VPS out of memory; add swap or build on a bigger node. |
````

- [ ] **Step 3: Add a "Deployment" section to `README.md`**

Append to the end of `README.md`:
````markdown

## Deployment
Production runs on Dokploy from `main`: one Docker image (`Dockerfile`) started by `docker-compose.yml`, served at
https://agora-hack.razifauzi.com. Full runbook (database options, environment, domain/Cloudflare, devices,
smoke test, backups, rollback): `docs/deploy/dokploy.md`. Variables: `.env.production.example` (placeholders only).

Local check of the production image (host port 3100):
```bash
docker compose -p pothole-local -f docker-compose.yml -f docker-compose.local.yml up -d --build --wait
curl -s localhost:3100/api/health
```
(Needs a root `.env` with `COMPOSE_PROFILES=bundled`, `POSTGRES_PASSWORD` and a matching `DATABASE_URL` pointing at `pothole-db`; see Plan 6 Task 4.)
````

- [ ] **Step 4: Check the runbook for leftovers and leaked secrets**

Run:
```bash
grep -nE "TODO|TBD|sk-[A-Za-z0-9]" docs/deploy/dokploy.md README.md .env.production.example || echo "clean"
grep -c "^## " docs/deploy/dokploy.md
```
Expected: `clean`, then `10` (sections 1–10).

- [ ] **Step 5: Commit**

```bash
git add docs/deploy/dokploy.md README.md
git commit -m "docs: add Dokploy deployment runbook"
```

---

### Task 6: First production deploy (operator, on Dokploy)

This task is executed by a person with Dokploy and Cloudflare access, after Tasks 1–5 are merged to `main`. Every step follows `docs/deploy/dokploy.md`; tick each box only when its expected result is seen. No code changes.

**Files:** none.

- [ ] **Step 1: Merge to `main`**

Open a PR from the plan branch to `main` and merge it after review (Opus review per project rules). Expected: `main` contains `Dockerfile`, `docker-compose.yml`, `docs/deploy/dokploy.md`.

- [ ] **Step 2: Database ready (runbook section 2)**

Option (a): Postgres service switched to `postgis/postgis:18-3.6`, backup taken first, database `pothole` created.
Expected: `SELECT postgis_lib_version();` in database `pothole` returns `3.6.x`.

- [ ] **Step 3: Compose service, environment and domain (runbook 3.1–3.3)**

Expected: **Preview Compose** shows `traefik.http.routers.<name>.rule` labels on `app` whose `Host(...)` is `agora-hack.razifauzi.com`, and the environment has no `CHANGE_ME` left.

- [ ] **Step 4: DNS only → deploy → certificate (runbook 3.4 steps 1–2, section 4)**

Run:
```bash
curl -s https://agora-hack.razifauzi.com/api/health; echo
curl -sv https://agora-hack.razifauzi.com/api/health -o /dev/null 2>&1 | grep -i "issuer"
```
Expected: `{"status":"ok","db":"ok"}` and an issuer line containing `Let's Encrypt`.

- [ ] **Step 5: Proxied + Full (strict) (runbook 3.4 steps 3–5)**

Run:
```bash
curl -sI https://agora-hack.razifauzi.com/api/health | grep -iE "^HTTP|^server|^cf-ray"
```
Expected: `HTTP/2 200`, `server: cloudflare`, a `cf-ray` header.

- [ ] **Step 6: Devices and smoke test (runbook sections 6–7)**

Expected: device keys created in the container terminal; smoke curls return `201` then `200` then `401`; simulator (if merged) reports `Errors         : 0`.

- [ ] **Step 7: Persistence across a push-triggered redeploy (spec success criterion 6)**

Note the counts in the Postgres terminal (`SELECT count(*) FROM "Report";`) and the app terminal (`find /data/photos -type f | wc -l`). Then push any commit to `main` (e.g. a README typo fix) and wait for the autodeploy to finish.
Expected: a new deployment appears in **Deployments** without clicking Deploy; health is `ok`; both counts are unchanged.

- [ ] **Step 8: Backups configured and tested (runbook section 8)**

Expected: one manual DB backup and one photos volume backup visible in the S3 bucket; schedules saved.

- [ ] **Step 9: Real client IPs (optional, runbook 3.5)**

If Traefik is configured to trust Cloudflare's ranges, set `TRUST_PROXY=2` and redeploy. Expected: health still `ok`. (Effect becomes observable with Plan 3's login rate limit.)

---

## Spec Coverage (Plan 6)

| Requirement (spec §13 + task scope) | Task |
|---|---|
| Dokploy Compose service from GitHub `main`, auto-deploy | 5 (runbook 3.1), 6 |
| Multi-stage Dockerfile: Vite build → static assets, server prod deps, `prisma generate`, Node runtime | 3 |
| `prisma migrate deploy` on start, Prisma CLI available at runtime (moved to dependencies) | 1, 3 |
| sharp/esbuild/Prisma native binaries built inside linux-x64, never host `node_modules`; `.dockerignore` | 3 |
| Works with Plan 1 alone; picks up `web/` (Plan 5), SPA serving (Plan 3), AI vars (Plan 2) without changes | 3 (`if [ -d web ]`), 4 (`env_file`), header notes |
| `WEB_DIST_DIR` configured + SPA verification | 3, 4 (Step 14) |
| Port 3000, healthcheck `GET /api/health` | 3 (HEALTHCHECK), 4 (Steps 7–8) |
| External Dokploy Postgres 18 switched to `postgis/postgis:18-3.6`, app on `dokploy-network` (default) | 4, 5 (runbook 2.1) |
| Bundled `postgis/postgis:18-3.6` via compose profile, volume at `/var/lib/postgresql` | 4, 5 (runbook 2.2) |
| Named photos volume `/data/photos`, restart policy, no host ports | 4 |
| Env vars set in Dokploy, never committed; `.env.production.example` placeholders | 4, 5 (runbook 3.2) |
| `TRUST_PROXY` / Express `trust proxy` behind Traefik (+ Cloudflare) | 2, 5 (runbook 3.5) |
| Domain + HTTPS (Traefik, Let's Encrypt), Cloudflare SSL Full (strict) | 5 (runbook 3.3–3.4), 6 |
| First-admin creation via Dokploy terminal | 5 (runbook 5; command from Plan 3) |
| Register devices in production | 1 (`--env-file-if-exists`), 4 (Step 9), 5 (runbook 6) |
| Smoke test with curl + simulator against public URL | 5 (runbook 7), 6 |
| Backups (DB + photos volume) | 5 (runbook 8), 6 |
| Rollback | 5 (runbook 9) |
| Local: `docker build`, bundled stack on another host port, health + device round trip, image size | 3 (Steps 4–6), 4 (Steps 7–12) |
| Data persists across redeploys (success criterion 6) | 4 (Step 11), 6 (Step 7) |
