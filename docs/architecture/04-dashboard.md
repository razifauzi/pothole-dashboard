# 04 · Web Portal (`@pothole/web`)

[← 03 Backend](03-backend.md) · [Index](README.md) · Next: [05 Data model →](05-data-model.md)

> **Status: [IN REVIEW].** All the code lives on branch `feat/web-portal` (worktree `agora-wt-web`), built from
> [Plan 5a](../superpowers/plans/) (foundation) and Plan 5b (screens). Both plan files are on that branch only. Every
> screen runs against the **MSW mock backend**. Some review fixes are still uncommitted (e.g. `query-client.ts`,
> `config.ts`, `filters.ts`, `mocks/db.ts`, `vite.config.ts`). The real portal API is
> [in progress](03-backend.md#portal-api-surface).

## Stack

| Concern | Choice |
|---|---|
| Framework / build | React 19, Vite 8, TypeScript 5.9, path alias `@` → `web/src` |
| UI | shadcn/ui (radix base, generated into `src/components/ui/*`), Tailwind CSS 4 (`@tailwindcss/vite`), lucide icons, Geist font, Sonner toasts, `next-themes` |
| Routing | React Router 8 (data mode, `createBrowserRouter`) |
| Server state | TanStack Query 5 |
| Contract | `@pothole/shared` → `shared/src/portal-api.ts` (Zod 4) |
| Maps | Leaflet 1.9 + react-leaflet 5, `react-leaflet-cluster`, `@geoman-io/leaflet-geoman-free` (zone drawing), OSM tiles (`tile.openstreetmap.org`) |
| Charts | shadcn Chart (Recharts 3) |
| Mocks | MSW 2 (service worker in `public/mockServiceWorker.js`) |
| Tests | Vitest 5 + React Testing Library + jsdom (`maxWorkers: 4` because jsdom workers start slowly on Windows) |

## Folder structure

```
web/src/
  main.tsx                 boot: start MSW if __USE_MOCKS__, then render <AppProviders><RouterProvider/>
  config.ts / env.d.ts     USE_MOCKS (compile-time literal __USE_MOCKS__)
  app/                     providers, router, routes, app-shell, app-sidebar, nav (per role), theme-toggle, user-menu, not-found
  auth/                    auth-context (me/login/logout), guards (RequireAuth, RequireRole, HomeRedirect), home-path, login-page
  api/                     client (fetch + Zod + ApiError), endpoints (one fn per route), query-keys, query-client
  realtime/                event-stream (SSE or mock feed), use-live-events (invalidate + toast, polling fallback)
  lib/                     transitions (spec §4.5 mirror), labels, format, utils
  components/              badges (status/severity/AI) + ui/* (shadcn)
  features/
    dashboard/             dashboard-page, kpi-cards, dashboard-charts, needs-attention
    map/                   map-page, base-map, marker-icon, pothole-sheet, google-maps
    potholes/              potholes-page, filter-bar, filters, use-pothole-filters, bulk-action-bar,
                           pothole-detail-page, detail-tabs, photo-gallery, measurements-panel,
                           report-points-map, pothole-actions, transition-dialogs, mutations
    devices/               devices-page, device-dialogs
    zones/                 zones-page, draw-polygon-control
    users/                 users-page, user-form-dialog
    crew/                  my-jobs-page, job-detail-page
  mocks/                   browser, handlers, db, seed, instance, live, geo, priority, random, photos
  test/                    setup, render helper, smoke test
```

## Routing and role guards

```mermaid
flowchart TD
    ROOT["/"] --> RA{"RequireAuth<br/>(GET /auth/me)"}
    LOGIN["/login"]
    RA -- "loading" --> LOAD["Loading…"]
    RA -- "no user" --> LOGIN
    RA --> SHELL["AppShell<br/>sidebar + top bar + useLiveEvents"]
    SHELL --> HOME["index → HomeRedirect<br/>ADMIN → /dashboard, CREW → /jobs"]
    SHELL --> RAD{"RequireRole ADMIN"}
    SHELL --> RCR{"RequireRole CREW"}
    RAD --> A1["/dashboard"]
    RAD --> A2["/map"]
    RAD --> A3["/potholes"]
    RAD --> A4["/potholes/:id"]
    RAD --> A5["/devices"]
    RAD --> A6["/zones"]
    RAD --> A7["/users"]
    RCR --> C1["/jobs"]
    RCR --> C2["/jobs/:id"]
    SHELL --> NF["* → NotFoundPage"]
```

- A wrong role is redirected to that role's home (`homePathFor`), not shown a 403.
- The sidebar comes from `NAV_ITEMS[role]` in `app/nav.ts`: ADMIN has six entries, CREW has "My jobs".
- Guards are a UX convenience only. **The server enforces roles and ownership.** A CREW gets `404` for potholes not
  assigned to them.

## Data layer

```mermaid
flowchart LR
    SCREEN["Screen / hook"] --> Q["TanStack Query<br/>useQuery / useMutation"]
    Q --> EP["api/endpoints.ts<br/>listPotholes, transitionPothole, …"]
    EP --> CL["api/client.ts apiRequest(path, zodSchema, opts)"]
    CL -- "fetch /api/v1/*<br/>credentials: include" --> NET{"USE_MOCKS?"}
    NET -- yes --> MSW["MSW handlers → mocks/db"]
    NET -- no --> SRV["Express portal API"]
    CL -- "response.safeParse(schema)" --> SH["@pothole/shared portal-api.ts"]
```

| Piece | Behaviour |
|---|---|
| `apiRequest` | JSON or `FormData` body. `204` returns `undefined`. A non-2xx response parses `ApiErrorBody` into `ApiError {status, code, message, fields}`. A network failure becomes `NETWORK_ERROR`. A response that fails the schema becomes `BAD_RESPONSE` (contract drift shows up immediately) |
| `query-client.ts` | `staleTime` 15 s. Retries network/5xx errors twice and never retries 4xx. Any `401` on a query or mutation clears `queryKeys.me`, so the guards send the user to `/login` |
| `query-keys.ts` | `me`, `potholes.{all,list,detail,audit}`, `stats`, `devices`, `zones`, `ignoreZones`, `users`. Invalidating `potholes.all` refreshes every list, detail and audit query |
| Mutations | `features/potholes/mutations.ts` (`useTransitionPothole`, `useBulkTransition`, note). Success shows a toast and invalidates pothole data + stats. An error shows a toast with the server's message |
| Filters | URL search params (`use-pothole-filters.ts`), so Map and Potholes share them and links are bookmarkable. They map onto `PotholeListQuery` |

## Mock layer (how `VITE_USE_MOCKS` works)

| Command | Mocks |
|---|---|
| `npm run dev -w @pothole/web` | **On** (Vite serve default) |
| `VITE_USE_MOCKS=false npm run dev -w @pothole/web` | Off. `/api` is proxied to `http://localhost:3000` |
| `npm run build -w @pothole/web` | **Off** (build default). The mock chunk is dropped and `public/` (MSW worker) is not copied |
| `VITE_USE_MOCKS=true npm run build` | On (demo build without a server) |

How it works: `vite.config.ts` reads `VITE_USE_MOCKS` and writes a **literal** `__USE_MOCKS__` via `define`.
`main.tsx` awaits `import("./mocks/browser")` → `worker.start()` only when that literal is true, so production bundles
contain no mock code.

| Mock module | Role |
|---|---|
| `mocks/seed.ts` | Deterministic seed (`SEED = 20261128`) around Kuala Lumpur. 4 zones (KL City Centre, Bangsar, Cheras, Kepong) plus an unzoned Petaling Jaya area, an ADMIN, 4 CREW, devices named like real fleet vehicles, potholes in every status with reports, AI analyses, notes and audit events |
| `mocks/db.ts` | In-memory operations that **enforce the same transition rules and role checks** as the server (`transitionPothole`, `bulkTransition`, `addNote`, `dashboardStats`, `listPotholes` with filters) and return the same error codes |
| `mocks/handlers.ts` | 23 MSW handlers covering every `/api/v1` endpoint the client calls. The session is kept in `sessionStorage` (`pothole-mock-session`) |
| `mocks/live.ts` | Mock SSE: while someone is subscribed, `simulateReport` emits a `report.created` every 20 s |
| `mocks/priority.ts`, `geo.ts`, `random.ts`, `photos.ts` | Priority formula copy, polygon helpers, seeded PRNG, placeholder photos |

**Demo logins (mock mode only):** `admin@demo.my` and `crew@demo.my`, sharing the mock-only password shown on the login
page. They exist only in `mocks/seed.ts` and **do not apply to the real server**. Real users are created with
`user:create` and the Users screen.

## Screens

| Route | Role | Purpose (spec §8) | Main components |
|---|---|---|---|
| `/login` | public | Email + password sign-in. Pre-filled in mock mode | `auth/login-page.tsx` |
| `/dashboard` | ADMIN | KPI cards (open, new today, critical open, avg days-to-fix, overdue vs `slaDays`, devices offline), charts (reports/day for 30 days, open by zone, status breakdown), needs-attention lists (top priority, NEEDS_REVIEW, recurring) | `kpi-cards`, `dashboard-charts`, `needs-attention` |
| `/map` | ADMIN | Clustered markers: **colour = severity, shape = status group** (circle new/verified, square assigned/in-repair, diamond fixed/rejected). Shared filter bar. Clicking a marker opens a side Sheet with photo and quick actions | `map-page`, `marker-icon`, `pothole-sheet` |
| `/potholes` | ADMIN | Table sorted by priority, with filters, search and bulk verify/reject/assign | `potholes-page`, `filter-bar`, `bulk-action-bar` |
| `/potholes/:id` | ADMIN | Header (status, severity, priority, AI verdict, recurring banner), photo gallery with AI descriptions, measurements panel, mini-map of report points, actions, tabs Reports / Notes / History | `pothole-detail-page`, `photo-gallery`, `measurements-panel`, `report-points-map`, `detail-tabs`, `pothole-actions` |
| `/devices` | ADMIN | Online state, last seen, firmware, battery, reports in 24 h. Register (key shown once), disable, rotate key | `devices-page`, `device-dialogs` |
| `/zones` | ADMIN | Zones and ignore zones drawn on a map with leaflet-geoman | `zones-page`, `draw-polygon-control` |
| `/users` | ADMIN | Create user, set role and zone, reset password, deactivate | `users-page`, `user-form-dialog` |
| `/jobs` | CREW | Mobile-first job cards by priority, with a "Navigate" Google Maps directions link | `my-jobs-page`, `google-maps.ts` |
| `/jobs/:id` | CREW | Photos, measurements, notes. Start repair. Mark fixed (asks for a proof photo with `capture="environment"`) | `job-detail-page`, `transition-dialogs` |

## Map

| Feature | Implementation |
|---|---|
| Base map | `features/map/base-map.tsx`: `MapContainer` + OSM `TileLayer`, can draw zone polygons |
| Clustering | `react-leaflet-cluster` (`MarkerClusterGroup`) on `/map` |
| Markers | `marker-icon.ts` builds divIcon shapes from `SEVERITY_COLOR` |
| Drawing | `zones/draw-polygon-control.tsx` uses leaflet-geoman and emits a GeoJSON `Polygon` that matches `GeoPolygon` in the contract |
| Navigation | `googleMapsUrl(lat, lng)` → `https://www.google.com/maps/dir/?api=1&destination=…` (the Waze link from the spec is not built) |
| CSP | The server needs a CSP that allows the OSM tile host (Plan 3 Task 16, planned) |

## Realtime

`useLiveEvents` is mounted once in `AppShell`:

```mermaid
sequenceDiagram
    participant Shell as AppShell
    participant Hook as useLiveEvents
    participant ES as EventSource /api/v1/events
    participant QC as QueryClient
    Shell->>Hook: mount
    Hook->>ES: open (withCredentials)
    ES-->>Hook: onopen, stop polling
    ES-->>Hook: report.created / pothole.updated / ai.analyzed
    Hook->>Hook: LiveEvent.safeParse
    Hook->>QC: invalidate potholes.all + stats
    Hook-->>Shell: onReportCreated, toast "New pothole detected"
    ES-->>Hook: onerror (EventSource keeps retrying)
    Hook->>QC: start 30 s polling (POLL_INTERVAL_MS) until reopened
```

In mock mode `openEventStream` subscribes to `mocks/live.ts` instead of an `EventSource`.

## Transition rules: UI vs server

| Layer | File | Role |
|---|---|---|
| UI | `web/src/lib/transitions.ts` (`allowedTransitions`, `canTransition`) | Decides which buttons appear and in what order (`PotholeActions`). Dialogs collect `assignedToId`, `rejectionReason` and the proof photo |
| Mock | `web/src/mocks/db.ts` | Enforces the same matrix and the same 403/409 codes |
| Server (authoritative) | `server/src/domain/transitions.ts` + `server/src/portal/transition-pothole.ts` (`feat/portal-api`) | Same rule table (the comment points to the web file). Also checks zone membership, proof photo and ownership. `transitionExists` separates `403 FORBIDDEN` from `409 INVALID_TRANSITION` |

The rule table now exists in two places. A shared module in `@pothole/shared` would remove the duplication
(recommendation).

## Theming

`next-themes` (`attribute="class"`, default `system`) and a toggle in the top bar. shadcn CSS variables are in
`src/index.css`. Status, severity and AI badges come from `components/badges.tsx` and `lib/labels.ts`.

## Testing

| Test | Covers |
|---|---|
| `api/client.test.ts`, `api/query-client.test.ts` | Error envelope, schema failures, 401 sign-out, retry policy |
| `auth/guards.test.tsx` | Redirects per role |
| `lib/transitions.test.ts` | Spec §4.5 matrix |
| `mocks/{db,seed,priority,random}.test.ts` | Mock rules, deterministic seed, priority formula |
| `realtime/use-live-events.test.tsx` | Invalidation, toast callback, polling fallback |
| `features/potholes/{filter-bar,pothole-actions}.test.tsx`, `components/badges.test.tsx`, `map/google-maps.test.ts` | UI units |
| E2E (Playwright) | **[PLANNED]**, not implemented |

## Switching from mocks to the real API

1. Merge `feat/portal-api` once the remaining endpoints (stats, devices, zones, users, notes/photos, `/events`) are done.
2. Local: run the server (`npm run dev -w @pothole/server`, needs `JWT_SECRET` and `COOKIE_SECURE=false` for plain
   HTTP), then `VITE_USE_MOCKS=false npm run dev -w @pothole/web`. Vite proxies `/api` → `:3000`.
3. Production: `npm run build -w @pothole/web` (mocks off by default). The Docker `web-build` stage builds `web/dist`.
   The server serves it from `WEB_DIST_DIR=/app/web/dist` on the same origin, so cookies and SSE work without CORS.
4. If responses drift from the contract, the client reports `BAD_RESPONSE`. Run the server integration tests that
   `parse()` responses with the same schemas.
5. Merge note: `feat/web-portal`'s root `package.json` lists the workspaces `shared, server, web` (no `simulator`),
   while `main` has `shared, server, simulator`. Keep all four.
