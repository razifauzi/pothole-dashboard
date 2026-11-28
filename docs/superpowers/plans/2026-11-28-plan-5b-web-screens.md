# Plan 5b — Web Screens Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every portal screen from spec §8 on top of the Plan 5a foundation: ADMIN Dashboard, Map, Potholes table, Pothole detail, Devices, Zones & Ignore Zones, Users; CREW My Jobs and Job detail (mobile-first, proof photo on fix).

**Architecture:** Feature folders under `web/src/features/*`. Screens read and write only through `@/api/endpoints` + `@/api/query-keys` with TanStack Query; every status change goes through one set of mutation hooks and dialogs (`features/potholes/mutations.ts`, `transition-dialogs.tsx`) and one role-aware action bar (`PotholeActions`, driven by `allowedTransitions`). Filters live in the URL so Map and Potholes share them. Maps use react-leaflet with OSM tiles; zone drawing uses leaflet-geoman. Screens run against the MSW mock backend from Plan 5a with no server.

**Tech Stack:** React 19, React Router 8, TanStack Query 5, shadcn/ui (generated in 5a), react-leaflet 5, react-leaflet-cluster 4, @geoman-io/leaflet-geoman-free 2, shadcn Chart (Recharts 3), Sonner, Vitest + React Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-28-pothole-portal-design.md` (sections 4.5, 6, 8).

**Prerequisite:** Plan 5a is complete (all its tests pass). This plan uses only these 5a exports:
- `@pothole/shared`: portal-api schemas/types (`PotholeSummary`, `PotholeDetail`, `PotholeListParams`, `PotholeListQuery`, `PotholeStatus`, `SeverityLevel`, `AiVerdict`, `RejectionReason`, `Report`, `Note`, `AuditEvent`, `DashboardStats`, `Device`, `DeviceWithKey`, `Zone`, `IgnoreZone`, `GeoPolygon`, `User`, `Role`, `TransitionRequest`, `BulkTransitionRequest`, `BulkTransitionResponse`, `MeasurementMethod`).
- `@/api/client`: `isApiError`, `errorMessage`. `@/api/endpoints`: `listPotholes`, `getPothole`, `transitionPothole`, `bulkTransition`, `addNote`, `getAudit`, `getDashboardStats`, `listDevices`, `createDevice`, `updateDevice`, `rotateDeviceKey`, `listZones`, `createZone`, `deleteZone`, `listIgnoreZones`, `createIgnoreZone`, `deleteIgnoreZone`, `listUsers`, `createUser`, `updateUser`. `@/api/query-keys`: `queryKeys`.
- `@/auth/auth-context`: `useAuth`. `@/lib/transitions`: `allowedTransitions`. `@/lib/labels`: `STATUS_LABEL`, `SEVERITY_LABEL`, `SEVERITY_COLOR`, `AI_VERDICT_LABEL`, `REJECTION_REASON_LABEL`, `MEASUREMENT_METHOD_LABEL`, `DAMAGE_TYPE_LABEL`, `AUDIT_ACTION_LABEL`. `@/lib/format`: `formatAge`, `formatDateTime`, `shortId`, `formatCm`, `formatPercent`. `@/lib/utils`: `cn`.
- `@/components/badges`: `StatusBadge`, `SeverityBadge`, `AiVerdictBadge`. `@/app/routes`: `adminRoutes`, `crewRoutes`. `@/test/render`: `renderWithProviders`. shadcn components in `@/components/ui/*`.

**Conventions**
- Worktree `C:/Users/FAKHRURRAZI.FAUZ/desktop/razi-project/agora-wt-web`, branch `feat/web-portal`, **Git Bash**, commands from the repo root. Do not push.
- Import app code via `@/…`, no file extensions. Never hand-edit or paste shadcn component source.
- Each screen is registered by appending one entry to `adminRoutes` or `crewRoutes` in `web/src/app/routes.tsx` and importing the page component at the top of that file.
- Manual checks run `npm run dev -w @pothole/web` (mock mode) at http://localhost:5173, signed in as `admin@demo.my` / `demo1234` unless stated (`crew@demo.my` for crew screens). Stop the server afterwards.

---

## File Structure

```
web/src/index.css                                  (append) map marker styles
web/src/app/routes.tsx                             (modify) register screens
web/src/features/potholes/
  filters.ts                    PotholeFilters, filtersFromSearchParams, filtersToSearchParams, hasActiveFilters
  filter-bar.tsx                FilterBar
  filter-bar.test.tsx
  use-pothole-filters.ts        usePotholeFilters (URL-synced)
  mutations.ts                  invalidatePotholeData, useTransitionPothole, useBulkTransition, useAddNote
  transition-dialogs.tsx        RejectDialog, AssignDialog, MarkFixedDialog
  pothole-actions.tsx           PotholeActions (role-based buttons)
  pothole-actions.test.tsx
  potholes-page.tsx             PotholesPage (table, filters, search, pagination)
  bulk-action-bar.tsx           BulkActionBar
  photo-gallery.tsx             PhotoGallery (+ AI description)
  measurements-panel.tsx        MeasurementsPanel, LOW_CONFIDENCE
  report-points-map.tsx         ReportPointsMap
  detail-tabs.tsx               ReportsTab, NotesTab, HistoryTab, describeAuditEvent
  pothole-detail-page.tsx       PotholeDetailPage
web/src/features/map/
  base-map.tsx                  BaseMap, KL_CENTER, polygonToLatLngs
  marker-icon.ts                markerIcon, MARKER_SHAPES
  google-maps.ts                googleMapsUrl
  google-maps.test.ts
  pothole-sheet.tsx             PotholeSheet
  map-page.tsx                  MapPage
web/src/features/dashboard/
  kpi-cards.tsx                 KpiCards
  dashboard-charts.tsx          DashboardCharts
  needs-attention.tsx           NeedsAttention
  dashboard-page.tsx            DashboardPage
web/src/features/devices/
  device-dialogs.tsx            RegisterDeviceDialog, DeviceKeyDialog
  devices-page.tsx              DevicesPage
web/src/features/zones/
  draw-polygon-control.tsx      DrawPolygonControl (leaflet-geoman)
  zones-page.tsx                ZonesPage
web/src/features/users/
  user-form-dialog.tsx          UserFormDialog
  users-page.tsx                UsersPage
web/src/features/crew/
  my-jobs-page.tsx              MyJobsPage
  job-detail-page.tsx           JobDetailPage
```

---

### Task 1: Filter model and FilterBar

**Files:**
- Create: `web/src/features/potholes/filters.ts`, `web/src/features/potholes/filter-bar.tsx`, `web/src/features/potholes/use-pothole-filters.ts`
- Test: `web/src/features/potholes/filter-bar.test.tsx`

- [ ] **Step 1: Write the failing test `web/src/features/potholes/filter-bar.test.tsx`**

```tsx
import type { Zone } from "@pothole/shared";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FilterBar } from "./filter-bar";
import { filtersFromSearchParams, filtersToSearchParams } from "./filters";

const ZONE_ID = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";
const zones: Zone[] = [
  {
    id: ZONE_ID,
    name: "Bangsar",
    boundary: { type: "Polygon", coordinates: [[[101.65, 3.11], [101.68, 3.11], [101.68, 3.13], [101.65, 3.11]]] },
    createdAt: "2026-11-01T00:00:00.000Z",
  },
];

describe("filters <-> URL", () => {
  it("round-trips through search params", () => {
    const filters = { status: "NEW" as const, recurring: true, q: "ampang", zoneId: ZONE_ID, from: "2026-11-01" };
    expect(filtersFromSearchParams(filtersToSearchParams(filters))).toEqual(filters);
  });

  it("ignores unknown keys and drops invalid values", () => {
    expect(filtersFromSearchParams(new URLSearchParams("page=3&severity=HIGH"))).toEqual({ severity: "HIGH" });
    expect(filtersFromSearchParams(new URLSearchParams("status=BROKEN"))).toEqual({});
  });
});

describe("FilterBar", () => {
  it("adds a status filter while keeping the others", async () => {
    const onChange = vi.fn();
    render(<FilterBar value={{ severity: "HIGH" }} onChange={onChange} zones={zones} />);
    await userEvent.setup().selectOptions(screen.getByLabelText("Status"), "VERIFIED");
    expect(onChange).toHaveBeenCalledWith({ severity: "HIGH", status: "VERIFIED" });
  });

  it("removes a filter when 'Any' is picked", async () => {
    const onChange = vi.fn();
    render(<FilterBar value={{ status: "NEW" }} onChange={onChange} zones={zones} />);
    await userEvent.setup().selectOptions(screen.getByLabelText("Status"), "");
    expect(onChange).toHaveBeenCalledWith({ status: undefined });
  });

  it("offers the given zones and the recurring switch", async () => {
    const onChange = vi.fn();
    render(<FilterBar value={{}} onChange={onChange} zones={zones} />);
    expect(screen.getByRole("option", { name: "Bangsar" })).toBeInTheDocument();
    await userEvent.setup().selectOptions(screen.getByLabelText("Recurring"), "true");
    expect(onChange).toHaveBeenCalledWith({ recurring: true });
  });

  it("reports search text", async () => {
    const onChange = vi.fn();
    render(<FilterBar value={{}} onChange={onChange} zones={zones} />);
    await userEvent.setup().type(screen.getByLabelText("Search"), "J");
    expect(onChange).toHaveBeenCalledWith({ q: "J" });
  });

  it("clears every filter, and hides the button when nothing is set", async () => {
    const onChange = vi.fn();
    const { rerender } = render(<FilterBar value={{ status: "NEW", q: "x" }} onChange={onChange} zones={zones} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Clear filters" }));
    expect(onChange).toHaveBeenCalledWith({});
    rerender(<FilterBar value={{}} onChange={onChange} zones={zones} />);
    expect(screen.queryByRole("button", { name: "Clear filters" })).not.toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @pothole/web -- filter-bar`
Expected: FAIL — `Failed to resolve import "./filter-bar"`.

- [ ] **Step 3: Write `web/src/features/potholes/filters.ts`**

```ts
import { PotholeListQuery, type AiVerdict, type PotholeStatus, type SeverityLevel } from "@pothole/shared";

export interface PotholeFilters {
  status?: PotholeStatus;
  severity?: SeverityLevel;
  zoneId?: string;
  aiVerdict?: AiVerdict;
  recurring?: boolean;
  q?: string;
  from?: string;
  to?: string;
}

const FilterSchema = PotholeListQuery.pick({
  status: true, severity: true, zoneId: true, aiVerdict: true, recurring: true, q: true, from: true, to: true,
});
const FILTER_KEYS: readonly string[] = Object.keys(FilterSchema.shape);

export function filtersFromSearchParams(params: URLSearchParams): PotholeFilters {
  const raw = Object.fromEntries([...params].filter(([key, value]) => FILTER_KEYS.includes(key) && value !== ""));
  const parsed = FilterSchema.safeParse(raw);
  return parsed.success ? parsed.data : {};
}

export function filtersToSearchParams(filters: PotholeFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  return params;
}

export function hasActiveFilters(filters: PotholeFilters): boolean {
  return Object.values(filters).some((v) => v !== undefined && v !== "");
}
```

- [ ] **Step 4: Write `web/src/features/potholes/filter-bar.tsx`**

```tsx
import { AiVerdict, PotholeStatus, SeverityLevel, type Zone } from "@pothole/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { AI_VERDICT_LABEL, SEVERITY_LABEL, STATUS_LABEL } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { hasActiveFilters, type PotholeFilters } from "./filters";

export interface FilterBarProps {
  value: PotholeFilters;
  onChange(next: PotholeFilters): void;
  zones: Zone[];
  className?: string;
}

const orUndefined = (s: string) => (s === "" ? undefined : s);

export function FilterBar({ value, onChange, zones, className }: FilterBarProps) {
  const patch = (next: PotholeFilters) => onChange({ ...value, ...next });

  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <Input
        aria-label="Search"
        placeholder="Search ID, street or zone"
        className="w-full sm:w-56"
        value={value.q ?? ""}
        onChange={(e) => patch({ q: orUndefined(e.target.value) })}
      />
      <NativeSelect aria-label="Status" value={value.status ?? ""} onChange={(e) => patch({ status: orUndefined(e.target.value) as PotholeStatus | undefined })}>
        <NativeSelectOption value="">Any status</NativeSelectOption>
        {PotholeStatus.options.map((s) => (
          <NativeSelectOption key={s} value={s}>{STATUS_LABEL[s]}</NativeSelectOption>
        ))}
      </NativeSelect>
      <NativeSelect aria-label="Severity" value={value.severity ?? ""} onChange={(e) => patch({ severity: orUndefined(e.target.value) as SeverityLevel | undefined })}>
        <NativeSelectOption value="">Any severity</NativeSelectOption>
        {SeverityLevel.options.map((s) => (
          <NativeSelectOption key={s} value={s}>{SEVERITY_LABEL[s]}</NativeSelectOption>
        ))}
      </NativeSelect>
      <NativeSelect aria-label="Zone" value={value.zoneId ?? ""} onChange={(e) => patch({ zoneId: orUndefined(e.target.value) })}>
        <NativeSelectOption value="">Any zone</NativeSelectOption>
        {zones.map((z) => (
          <NativeSelectOption key={z.id} value={z.id}>{z.name}</NativeSelectOption>
        ))}
      </NativeSelect>
      <NativeSelect aria-label="AI verdict" value={value.aiVerdict ?? ""} onChange={(e) => patch({ aiVerdict: orUndefined(e.target.value) as AiVerdict | undefined })}>
        <NativeSelectOption value="">Any AI verdict</NativeSelectOption>
        {AiVerdict.options.map((v) => (
          <NativeSelectOption key={v} value={v}>{AI_VERDICT_LABEL[v]}</NativeSelectOption>
        ))}
      </NativeSelect>
      <NativeSelect
        aria-label="Recurring"
        value={value.recurring === undefined ? "" : String(value.recurring)}
        onChange={(e) => patch({ recurring: e.target.value === "" ? undefined : e.target.value === "true" })}
      >
        <NativeSelectOption value="">Recurring or not</NativeSelectOption>
        <NativeSelectOption value="true">Recurring only</NativeSelectOption>
        <NativeSelectOption value="false">Not recurring</NativeSelectOption>
      </NativeSelect>
      <Input type="date" aria-label="Reported from" className="w-auto" value={value.from ?? ""} onChange={(e) => patch({ from: orUndefined(e.target.value) })} />
      <Input type="date" aria-label="Reported to" className="w-auto" value={value.to ?? ""} onChange={(e) => patch({ to: orUndefined(e.target.value) })} />
      {hasActiveFilters(value) && (
        <Button variant="ghost" size="sm" onClick={() => onChange({})}>
          Clear filters
        </Button>
      )}
    </div>
  );
}
```

- [ ] **Step 5: Write `web/src/features/potholes/use-pothole-filters.ts`**

```ts
import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";
import { filtersFromSearchParams, filtersToSearchParams, type PotholeFilters } from "./filters";

/** Filters stored in the URL query string, so Map and Potholes links are shareable. */
export function usePotholeFilters(): readonly [PotholeFilters, (next: PotholeFilters) => void] {
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = useMemo(() => filtersFromSearchParams(searchParams), [searchParams]);
  const setFilters = useCallback(
    (next: PotholeFilters) => setSearchParams(filtersToSearchParams(next), { replace: true }),
    [setSearchParams],
  );
  return [filters, setFilters] as const;
}
```

- [ ] **Step 6: Run test to verify it passes**

Run: `npm test -w @pothole/web -- filter-bar`
Expected: PASS (7 tests).

- [ ] **Step 7: Commit**

```bash
git add web/src/features/potholes
git commit -m "feat(web): add URL-synced pothole filters and filter bar"
```

---
### Task 2: Pothole mutation hooks and transition dialogs

**Files:**
- Create: `web/src/features/potholes/mutations.ts`, `web/src/features/potholes/transition-dialogs.tsx`

Shared by the table (bulk), the detail page, the map sheet and the crew job page. Covered by the `PotholeActions` tests in Task 3.

- [ ] **Step 1: Write `web/src/features/potholes/mutations.ts`**

```ts
import type { BulkTransitionRequest, TransitionRequest } from "@pothole/shared";
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { errorMessage } from "@/api/client";
import { addNote, bulkTransition, transitionPothole } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";
import { shortId } from "@/lib/format";
import { STATUS_LABEL } from "@/lib/labels";

/** Refresh every pothole list/detail/audit query and the dashboard. */
export function invalidatePotholeData(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: queryKeys.potholes.all });
  void queryClient.invalidateQueries({ queryKey: queryKeys.stats });
}

export function useTransitionPothole() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string } & TransitionRequest) => transitionPothole(id, body),
    onSuccess: (pothole) => {
      toast.success(`Pothole ${shortId(pothole.id)} is now ${STATUS_LABEL[pothole.status].toLowerCase()}`);
      invalidatePotholeData(queryClient);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
}

export function useBulkTransition() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: BulkTransitionRequest) => bulkTransition(body),
    onSuccess: ({ updated, failed }) => {
      if (updated.length > 0) toast.success(`${updated.length} pothole${updated.length === 1 ? "" : "s"} updated`);
      if (failed.length > 0) toast.warning(`${failed.length} could not be changed`, { description: failed[0]!.message });
      invalidatePotholeData(queryClient);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
}

export function useAddNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, text, photo }: { id: string; text: string; photo?: File }) => addNote(id, { text, photo }),
    onSuccess: () => invalidatePotholeData(queryClient),
    onError: (error) => toast.error(errorMessage(error)),
  });
}
```

- [ ] **Step 2: Write `web/src/features/potholes/transition-dialogs.tsx`**

```tsx
import { RejectionReason } from "@pothole/shared";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { listUsers } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";
import { REJECTION_REASON_LABEL } from "@/lib/labels";

interface BaseDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  pending?: boolean;
}

export function RejectDialog({ open, onOpenChange, pending, count = 1, onConfirm }: BaseDialogProps & {
  count?: number;
  onConfirm(reason: RejectionReason): void;
}) {
  const [reason, setReason] = useState<RejectionReason>("NOT_POTHOLE");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{count > 1 ? `Reject ${count} potholes` : "Reject pothole"}</DialogTitle>
          <DialogDescription>Rejected tickets leave the work queue. An admin can reopen them later.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="reject-reason">Reason</Label>
          <NativeSelect id="reject-reason" className="w-full" value={reason} onChange={(e) => setReason(e.target.value as RejectionReason)}>
            {RejectionReason.options.map((r) => (
              <NativeSelectOption key={r} value={r}>{REJECTION_REASON_LABEL[r]}</NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="destructive" disabled={pending} onClick={() => onConfirm(reason)}>Reject</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** zoneId: only crew of that zone are offered (null = unzoned pothole → nobody). undefined = all crew (mixed bulk selection). */
export function AssignDialog({ open, onOpenChange, pending, zoneId, onConfirm }: BaseDialogProps & {
  zoneId: string | null | undefined;
  onConfirm(crewId: string): void;
}) {
  const users = useQuery({ queryKey: queryKeys.users, queryFn: listUsers, enabled: open });
  const crews = (users.data ?? []).filter((u) => u.role === "CREW" && u.active && (zoneId === undefined || u.zoneId === zoneId));
  const [crewId, setCrewId] = useState("");
  const selected = crews.some((c) => c.id === crewId) ? crewId : (crews[0]?.id ?? "");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Assign to crew</DialogTitle>
          <DialogDescription>Only crew members who cover the pothole's zone can be assigned.</DialogDescription>
        </DialogHeader>
        {users.isPending ? (
          <p className="text-sm text-muted-foreground">Loading crew…</p>
        ) : crews.length === 0 ? (
          <p className="text-sm text-muted-foreground">No active crew covers this zone. Add one on the Users page.</p>
        ) : (
          <div className="space-y-2">
            <Label htmlFor="assign-crew">Crew member</Label>
            <NativeSelect id="assign-crew" className="w-full" value={selected} onChange={(e) => setCrewId(e.target.value)}>
              {crews.map((c) => (
                <NativeSelectOption key={c.id} value={c.id}>{c.name}</NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={pending || !selected} onClick={() => onConfirm(selected)}>Assign</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Spec §4.5: IN_REPAIR → FIXED requires a proof photo note. Opens the camera on phones. */
export function MarkFixedDialog({ open, onOpenChange, pending, onConfirm }: BaseDialogProps & {
  onConfirm(input: { text: string; photo: File }): void;
}) {
  const [photo, setPhoto] = useState<File | null>(null);
  const [text, setText] = useState("Repair completed.");
  const preview = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Mark as fixed</DialogTitle>
          <DialogDescription>Take a photo of the finished repair. It is saved as a note on the ticket.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="proof-photo">Proof photo</Label>
            <Input id="proof-photo" type="file" accept="image/*" capture="environment" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
          </div>
          {preview && <img src={preview} alt="Repair proof preview" className="max-h-48 w-full rounded-md object-cover" />}
          <div className="space-y-2">
            <Label htmlFor="proof-note">Note</Label>
            <Textarea id="proof-note" value={text} onChange={(e) => setText(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={pending || !photo || !text.trim()} onClick={() => photo && onConfirm({ text: text.trim(), photo })}>
            Mark fixed
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
```

- [ ] **Step 3: Type-check and commit**

Run: `npm run typecheck -w @pothole/web`
Expected: exits 0.

```bash
git add web/src/features/potholes/mutations.ts web/src/features/potholes/transition-dialogs.tsx
git commit -m "feat(web): add pothole mutation hooks and transition dialogs"
```

---

### Task 3: Role-based PotholeActions

**Files:**
- Create: `web/src/features/potholes/pothole-actions.tsx`
- Test: `web/src/features/potholes/pothole-actions.test.tsx`

Buttons come straight from `allowedTransitions(status, { role, isAssignee })`, so the UI never offers what the server would refuse.

- [ ] **Step 1: Write the failing test `web/src/features/potholes/pothole-actions.test.tsx`**

```tsx
import type { PotholeStatus, PotholeSummary, User } from "@pothole/shared";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { transitionPothole } from "@/api/endpoints";
import { renderWithProviders } from "@/test/render";
import { PotholeActions } from "./pothole-actions";

vi.mock("@/api/endpoints", () => ({
  transitionPothole: vi.fn(),
  bulkTransition: vi.fn(),
  addNote: vi.fn(),
  listUsers: vi.fn().mockResolvedValue([]),
}));

const POTHOLE_ID = "11111111-1111-4111-8111-111111111111";
const ZONE_ID = "22222222-2222-4222-8222-222222222222";
const base = { email: "x@demo.my", active: true, createdAt: "2026-11-01T00:00:00.000Z" };
const admin: User = { ...base, id: "33333333-3333-4333-8333-333333333333", name: "Admin", role: "ADMIN", zoneId: null };
const crew: User = { ...base, id: "44444444-4444-4444-8444-444444444444", name: "Crew", role: "CREW", zoneId: ZONE_ID };

const pothole = (status: PotholeStatus, assignedToId: string | null = null) => ({ id: POTHOLE_ID, status, zoneId: ZONE_ID, assignedToId });
const buttonNames = () => screen.queryAllByRole("button").map((b) => b.textContent);

beforeEach(() => {
  vi.mocked(transitionPothole).mockReset();
});

describe("PotholeActions", () => {
  it.each([
    ["NEW", ["Verify", "Reject"]],
    ["VERIFIED", ["Assign", "Reject"]],
    ["ASSIGNED", ["Unassign", "Start repair", "Reject"]],
    ["IN_REPAIR", ["Mark fixed", "Reject"]],
    ["FIXED", ["Reopen"]],
    ["REJECTED", ["Reopen"]],
  ] as const)("ADMIN on a %s pothole sees %j", (status, expected) => {
    renderWithProviders(<PotholeActions pothole={pothole(status, crew.id)} user={admin} />);
    expect(buttonNames()).toEqual(expected);
  });

  it("gives the assigned crew member only the repair steps", () => {
    const { unmount } = renderWithProviders(<PotholeActions pothole={pothole("ASSIGNED", crew.id)} user={crew} />);
    expect(buttonNames()).toEqual(["Start repair"]);
    unmount();
    renderWithProviders(<PotholeActions pothole={pothole("IN_REPAIR", crew.id)} user={crew} />);
    expect(buttonNames()).toEqual(["Mark fixed"]);
  });

  it("shows nothing to crew that is not assigned", () => {
    renderWithProviders(<PotholeActions pothole={pothole("ASSIGNED", admin.id)} user={crew} />);
    expect(buttonNames()).toEqual([]);
  });

  it("verifies through the API", async () => {
    vi.mocked(transitionPothole).mockResolvedValue({ id: POTHOLE_ID, status: "VERIFIED" } as PotholeSummary);
    renderWithProviders(<PotholeActions pothole={pothole("NEW")} user={admin} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Verify" }));
    await waitFor(() => expect(transitionPothole).toHaveBeenCalledWith(POTHOLE_ID, { to: "VERIFIED" }));
  });

  it("lets the crew start the repair", async () => {
    vi.mocked(transitionPothole).mockResolvedValue({ id: POTHOLE_ID, status: "IN_REPAIR" } as PotholeSummary);
    renderWithProviders(<PotholeActions pothole={pothole("ASSIGNED", crew.id)} user={crew} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Start repair" }));
    await waitFor(() => expect(transitionPothole).toHaveBeenCalledWith(POTHOLE_ID, { to: "IN_REPAIR" }));
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @pothole/web -- pothole-actions`
Expected: FAIL — `Failed to resolve import "./pothole-actions"`.

- [ ] **Step 3: Write `web/src/features/potholes/pothole-actions.tsx`**

```tsx
import type { PotholeSummary, TransitionRequest, User } from "@pothole/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { allowedTransitions } from "@/lib/transitions";
import { cn } from "@/lib/utils";
import { useAddNote, useTransitionPothole } from "./mutations";
import { AssignDialog, MarkFixedDialog, RejectDialog } from "./transition-dialogs";

export interface PotholeActionsProps {
  pothole: Pick<PotholeSummary, "id" | "status" | "zoneId" | "assignedToId">;
  user: User;
  size?: "sm" | "lg";
  className?: string;
}

type OpenDialog = "reject" | "assign" | "fixed" | null;

export function PotholeActions({ pothole, user, size = "sm", className }: PotholeActionsProps) {
  const transition = useTransitionPothole();
  const addNote = useAddNote();
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const allowed = allowedTransitions(pothole.status, { role: user.role, isAssignee: pothole.assignedToId === user.id });
  if (allowed.length === 0) return null;

  const busy = transition.isPending || addNote.isPending;
  const closeDialog = (open: boolean) => {
    if (!open) setDialog(null);
  };
  const run = (body: TransitionRequest) => transition.mutate({ id: pothole.id, ...body }, { onSuccess: () => setDialog(null) });
  const markFixed = async ({ text, photo }: { text: string; photo: File }) => {
    try {
      await addNote.mutateAsync({ id: pothole.id, text, photo });
      run({ to: "FIXED" });
    } catch {
      // useAddNote already shows the error toast
    }
  };

  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {allowed.includes("VERIFIED") && (
        <Button size={size} disabled={busy} onClick={() => run({ to: "VERIFIED" })}>
          {pothole.status === "ASSIGNED" ? "Unassign" : "Verify"}
        </Button>
      )}
      {allowed.includes("ASSIGNED") && (
        <Button size={size} disabled={busy} onClick={() => setDialog("assign")}>Assign</Button>
      )}
      {allowed.includes("IN_REPAIR") && (
        <Button size={size} disabled={busy} onClick={() => run({ to: "IN_REPAIR" })}>Start repair</Button>
      )}
      {allowed.includes("FIXED") && (
        <Button size={size} disabled={busy} onClick={() => setDialog("fixed")}>Mark fixed</Button>
      )}
      {allowed.includes("NEW") && (
        <Button size={size} variant="outline" disabled={busy} onClick={() => run({ to: "NEW" })}>Reopen</Button>
      )}
      {allowed.includes("REJECTED") && (
        <Button size={size} variant="destructive" disabled={busy} onClick={() => setDialog("reject")}>Reject</Button>
      )}
      <RejectDialog open={dialog === "reject"} onOpenChange={closeDialog} pending={busy} onConfirm={(reason) => run({ to: "REJECTED", rejectionReason: reason })} />
      <AssignDialog
        open={dialog === "assign"}
        onOpenChange={closeDialog}
        pending={busy}
        zoneId={pothole.zoneId}
        onConfirm={(crewId) => run({ to: "ASSIGNED", assignedToId: crewId })}
      />
      <MarkFixedDialog open={dialog === "fixed"} onOpenChange={closeDialog} pending={busy} onConfirm={(input) => void markFixed(input)} />
    </div>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -w @pothole/web -- pothole-actions`
Expected: PASS (10 tests).

- [ ] **Step 5: Commit**

```bash
git add web/src/features/potholes/pothole-actions.tsx web/src/features/potholes/pothole-actions.test.tsx
git commit -m "feat(web): add role-based pothole action buttons"
```

---

### Task 4: Map building blocks

**Files:**
- Create: `web/src/features/map/base-map.tsx`, `web/src/features/map/marker-icon.ts`, `web/src/features/map/google-maps.ts`
- Modify: `web/src/index.css` (append)
- Test: `web/src/features/map/google-maps.test.ts`

- [ ] **Step 1: Write the failing test `web/src/features/map/google-maps.test.ts`**

```ts
import { expect, it } from "vitest";
import { googleMapsUrl } from "./google-maps";

it("builds a Google Maps directions link to the pothole", () => {
  expect(googleMapsUrl(3.139, 101.6869)).toBe("https://www.google.com/maps/dir/?api=1&destination=3.139%2C101.6869");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @pothole/web -- google-maps`
Expected: FAIL — `Failed to resolve import "./google-maps"`.

- [ ] **Step 3: Write `web/src/features/map/google-maps.ts`**

```ts
/** Opens turn-by-turn directions in the Google Maps app (mobile) or website. */
export function googleMapsUrl(lat: number, lng: number): string {
  const params = new URLSearchParams({ api: "1", destination: `${lat},${lng}` });
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -w @pothole/web -- google-maps`
Expected: PASS (1 test).

- [ ] **Step 5: Write `web/src/features/map/base-map.tsx`**

```tsx
import "leaflet/dist/leaflet.css";
import type { GeoPolygon } from "@pothole/shared";
import type { LatLngExpression, LatLngTuple } from "leaflet";
import type { ReactNode } from "react";
import { MapContainer, TileLayer } from "react-leaflet";
import { cn } from "@/lib/utils";

export const KL_CENTER: LatLngTuple = [3.139, 101.6869];

export interface BaseMapProps {
  center?: LatLngExpression;
  zoom?: number;
  className?: string;
  children?: ReactNode;
}

/** OpenStreetMap base layer. `z-0` keeps Leaflet's panes below sheets and dialogs. */
export function BaseMap({ center = KL_CENTER, zoom = 12, className, children }: BaseMapProps) {
  return (
    <MapContainer center={center} zoom={zoom} scrollWheelZoom className={cn("z-0 h-full w-full", className)}>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {children}
    </MapContainer>
  );
}

/** GeoJSON rings are [lng, lat]; Leaflet wants [lat, lng]. */
export function polygonToLatLngs(polygon: GeoPolygon): LatLngTuple[] {
  return polygon.coordinates[0]!.map(([lng, lat]) => [lat, lng]);
}
```

- [ ] **Step 6: Write `web/src/features/map/marker-icon.ts`**

```ts
import type { PotholeStatus, SeverityLevel } from "@pothole/shared";
import L from "leaflet";
import { SEVERITY_COLOR } from "@/lib/labels";

type Shape = "circle" | "square" | "diamond";

/** Colour = severity, shape = status group (spec §8 Map). */
const SHAPE: Record<PotholeStatus, Shape> = {
  NEW: "circle",
  VERIFIED: "circle",
  ASSIGNED: "square",
  IN_REPAIR: "square",
  FIXED: "diamond",
  REJECTED: "diamond",
};

export const MARKER_SHAPES: readonly { shape: Shape; label: string }[] = [
  { shape: "circle", label: "New / verified" },
  { shape: "square", label: "Assigned / in repair" },
  { shape: "diamond", label: "Fixed / rejected" },
];

const cache = new Map<string, L.DivIcon>();

export function markerIcon(status: PotholeStatus, severity: SeverityLevel): L.DivIcon {
  const key = `${status}:${severity}`;
  let icon = cache.get(key);
  if (!icon) {
    const closed = status === "FIXED" || status === "REJECTED" ? " pothole-marker--closed" : "";
    icon = L.divIcon({
      className: "",
      html: `<span class="pothole-marker pothole-marker--${SHAPE[status]}${closed}" style="background:${SEVERITY_COLOR[severity]}"></span>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    });
    cache.set(key, icon);
  }
  return icon;
}
```

- [ ] **Step 7: Append the marker styles to the end of `web/src/index.css`**

```css
/* Map markers (features/map/marker-icon.ts) */
.pothole-marker {
  display: block;
  width: 18px;
  height: 18px;
  border: 2px solid #fff;
  box-shadow: 0 1px 3px rgb(0 0 0 / 0.45);
}
.pothole-marker--circle {
  border-radius: 9999px;
}
.pothole-marker--square {
  border-radius: 3px;
}
.pothole-marker--diamond {
  border-radius: 2px;
  transform: rotate(45deg) scale(0.85);
}
.pothole-marker--closed {
  opacity: 0.55;
}
```

- [ ] **Step 8: Type-check and commit**

Run: `npm run typecheck -w @pothole/web`
Expected: exits 0.

```bash
git add web/src/features/map web/src/index.css
git commit -m "feat(web): add base map, severity markers and Google Maps links"
```

---

### Task 5: Potholes table with bulk actions

**Files:**
- Create: `web/src/features/potholes/bulk-action-bar.tsx`, `web/src/features/potholes/potholes-page.tsx`
- Modify: `web/src/app/routes.tsx`

- [ ] **Step 1: Write `web/src/features/potholes/bulk-action-bar.tsx`**

Each bulk action only sends the selected tickets whose current status allows it (verify: NEW, assign: VERIFIED, reject: any open), so "Verify" never silently unassigns an ASSIGNED ticket.

```tsx
import type { BulkTransitionRequest, PotholeStatus, PotholeSummary } from "@pothole/shared";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { STATUS_LABEL } from "@/lib/labels";
import { useBulkTransition } from "./mutations";
import { AssignDialog, RejectDialog } from "./transition-dialogs";

const OPEN: readonly PotholeStatus[] = ["NEW", "VERIFIED", "ASSIGNED", "IN_REPAIR"];

export function BulkActionBar({ potholes, onDone }: { potholes: PotholeSummary[]; onDone(): void }) {
  const bulk = useBulkTransition();
  const [dialog, setDialog] = useState<"reject" | "assign" | null>(null);
  const idsIn = (statuses: readonly PotholeStatus[]) => potholes.filter((p) => statuses.includes(p.status)).map((p) => p.id);
  const verifiable = idsIn(["NEW"]);
  const assignable = idsIn(["VERIFIED"]);
  const rejectable = idsIn(OPEN);
  const assignZones = new Set(potholes.filter((p) => p.status === "VERIFIED").map((p) => p.zoneId));
  const sharedZone = assignZones.size === 1 ? [...assignZones][0] : undefined;

  const run = (ids: string[], body: Omit<BulkTransitionRequest, "ids">) => {
    if (ids.length === 0) {
      toast.info(`None of the selected potholes can move to ${STATUS_LABEL[body.to].toLowerCase()}`);
      return;
    }
    bulk.mutate({ ids, ...body }, { onSuccess: () => { setDialog(null); onDone(); } });
  };

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/50 p-2 text-sm">
      <span className="px-2 font-medium">{potholes.length} selected</span>
      <Button size="sm" disabled={bulk.isPending || verifiable.length === 0} onClick={() => run(verifiable, { to: "VERIFIED" })}>
        Verify ({verifiable.length})
      </Button>
      <Button size="sm" variant="secondary" disabled={bulk.isPending || assignable.length === 0} onClick={() => setDialog("assign")}>
        Assign ({assignable.length})
      </Button>
      <Button size="sm" variant="destructive" disabled={bulk.isPending || rejectable.length === 0} onClick={() => setDialog("reject")}>
        Reject ({rejectable.length})
      </Button>
      <Button size="sm" variant="ghost" onClick={onDone}>Clear selection</Button>
      <RejectDialog
        open={dialog === "reject"}
        onOpenChange={(open) => !open && setDialog(null)}
        pending={bulk.isPending}
        count={rejectable.length}
        onConfirm={(reason) => run(rejectable, { to: "REJECTED", rejectionReason: reason })}
      />
      <AssignDialog
        open={dialog === "assign"}
        onOpenChange={(open) => !open && setDialog(null)}
        pending={bulk.isPending}
        zoneId={sharedZone}
        onConfirm={(crewId) => run(assignable, { to: "ASSIGNED", assignedToId: crewId })}
      />
    </div>
  );
}
```

- [ ] **Step 2: Write `web/src/features/potholes/potholes-page.tsx`**

```tsx
import type { PotholeListParams } from "@pothole/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { RepeatIcon } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AiVerdictBadge, SeverityBadge, StatusBadge } from "@/components/badges";
import { errorMessage } from "@/api/client";
import { listPotholes, listZones } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";
import { formatAge, shortId } from "@/lib/format";
import { BulkActionBar } from "./bulk-action-bar";
import { FilterBar } from "./filter-bar";
import type { PotholeFilters } from "./filters";
import { usePotholeFilters } from "./use-pothole-filters";

const PAGE_SIZE = 25;
const COLUMNS = 11;

export function PotholesPage() {
  const [filters, setFilters] = usePotholeFilters();
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const zones = useQuery({ queryKey: queryKeys.zones, queryFn: listZones });
  const params: PotholeListParams = { ...filters, sort: "priority", page, pageSize: PAGE_SIZE };
  const list = useQuery({ queryKey: queryKeys.potholes.list(params), queryFn: () => listPotholes(params), placeholderData: keepPreviousData });

  const items = list.data?.items ?? [];
  const total = list.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const selectedItems = items.filter((p) => selected.includes(p.id));
  const allSelected = items.length > 0 && items.every((p) => selected.includes(p.id));

  const changeFilters = (next: PotholeFilters) => {
    setFilters(next);
    setPage(1);
    setSelected([]);
  };
  const changePage = (next: number) => {
    setPage(next);
    setSelected([]);
  };
  const toggle = (id: string, on: boolean) => setSelected((s) => (on ? [...s, id] : s.filter((x) => x !== id)));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Potholes</h1>
        <p className="text-sm text-muted-foreground">{total} tickets, highest priority first</p>
      </div>
      <FilterBar value={filters} onChange={changeFilters} zones={zones.data ?? []} />
      {selectedItems.length > 0 && <BulkActionBar potholes={selectedItems} onDone={() => setSelected([])} />}
      {list.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage(list.error)}</AlertDescription>
        </Alert>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    aria-label="Select all on this page"
                    checked={allSelected}
                    onCheckedChange={(checked) => setSelected(checked === true ? items.map((p) => p.id) : [])}
                  />
                </TableHead>
                <TableHead>Photo</TableHead>
                <TableHead>ID</TableHead>
                <TableHead>Zone</TableHead>
                <TableHead>Severity</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>AI</TableHead>
                <TableHead className="text-right">Reports</TableHead>
                <TableHead>Age</TableHead>
                <TableHead>Assignee</TableHead>
                <TableHead className="text-right">Priority</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.isPending ? (
                <TableRow>
                  <TableCell colSpan={COLUMNS} className="py-10 text-center text-muted-foreground">Loading…</TableCell>
                </TableRow>
              ) : items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={COLUMNS} className="py-10 text-center text-muted-foreground">No potholes match these filters.</TableCell>
                </TableRow>
              ) : (
                items.map((p) => (
                  <TableRow key={p.id} data-state={selected.includes(p.id) ? "selected" : undefined}>
                    <TableCell>
                      <Checkbox aria-label={`Select ${shortId(p.id)}`} checked={selected.includes(p.id)} onCheckedChange={(c) => toggle(p.id, c === true)} />
                    </TableCell>
                    <TableCell>
                      {p.thumbnailUrl && <img src={p.thumbnailUrl} alt="" className="h-10 w-14 rounded object-cover" />}
                    </TableCell>
                    <TableCell className="font-mono">
                      <Link to={`/potholes/${p.id}`} className="underline-offset-4 hover:underline">{shortId(p.id)}</Link>
                      {p.isRecurring && <RepeatIcon aria-label="Recurring" className="ml-1 inline size-3.5 text-amber-600" />}
                    </TableCell>
                    <TableCell>{p.zoneName ?? "Unzoned"}</TableCell>
                    <TableCell><SeverityBadge level={p.severityLevel} /></TableCell>
                    <TableCell><StatusBadge status={p.status} /></TableCell>
                    <TableCell><AiVerdictBadge verdict={p.aiVerdict} /></TableCell>
                    <TableCell className="text-right">{p.reportCount}</TableCell>
                    <TableCell>{formatAge(p.firstReportedAt)}</TableCell>
                    <TableCell>{p.assignedToName ?? "—"}</TableCell>
                    <TableCell className="text-right font-medium">{Math.round(p.priorityScore)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      )}
      <div className="flex items-center justify-end gap-2 text-sm">
        <span className="text-muted-foreground">Page {page} of {pageCount}</span>
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => changePage(page - 1)}>Previous</Button>
        <Button variant="outline" size="sm" disabled={page >= pageCount} onClick={() => changePage(page + 1)}>Next</Button>
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Register the route**

In `web/src/app/routes.tsx` add below the existing imports:

```tsx
import { PotholesPage } from "@/features/potholes/potholes-page";
```

and replace `export const adminRoutes: RouteObject[] = [];` with:

```tsx
export const adminRoutes: RouteObject[] = [
  { path: "potholes", Component: PotholesPage },
];
```

- [ ] **Step 4: Type-check and test**

Run: `npm run typecheck -w @pothole/web && npm test -w @pothole/web`
Expected: exits 0; all tests PASS.

- [ ] **Step 5: Manual check**

Open http://localhost:5173/potholes (dev server, admin). Expected: 25 rows sorted by priority (highest first), thumbnails visible, at least "51 tickets" (the mock feed adds potholes every 20 s); Status = New narrows the list and the URL shows `?status=NEW`; typing `bangsar` in Search filters by zone; tick 3 New rows → bar shows "Verify (3)" → click → success toast, rows become Verified; select a Verified row → Assign → only that zone's crew is listed → Assign → status Assigned with assignee name; Reject with reason → Rejected. Next/Previous paginate.

- [ ] **Step 6: Commit**

```bash
git add web/src/features/potholes web/src/app/routes.tsx
git commit -m "feat(web): add potholes table with filters, search and bulk actions"
```

---

### Task 6: Pothole detail panels — photos with AI, measurements, report map

**Files:**
- Create: `web/src/features/potholes/photo-gallery.tsx`, `web/src/features/potholes/measurements-panel.tsx`, `web/src/features/potholes/report-points-map.tsx`

Reused by the crew Job detail screen (Task 13).

- [ ] **Step 1: Write `web/src/features/potholes/photo-gallery.tsx`**

```tsx
import type { Report } from "@pothole/shared";
import { SparklesIcon } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime, formatPercent } from "@/lib/format";
import { DAMAGE_TYPE_LABEL } from "@/lib/labels";
import { cn } from "@/lib/utils";

function AiDescription({ report }: { report: Report }) {
  const ai = report.ai;
  if (!ai) return <p className="text-sm text-muted-foreground">This photo was not sampled for AI analysis.</p>;
  if (ai.status === "PENDING") return <p className="text-sm text-muted-foreground">AI analysis pending…</p>;
  if (ai.status === "FAILED") return <p className="text-sm text-muted-foreground">AI analysis failed after retries.</p>;
  return (
    <div className="rounded-md border bg-muted/40 p-3 text-sm">
      <div className="mb-1 flex flex-wrap items-center gap-2 font-medium">
        <SparklesIcon className="size-4" />
        <span>AI: {ai.isPothole ? "pothole" : "not a pothole"}</span>
        {ai.damageType && <Badge variant="outline">{DAMAGE_TYPE_LABEL[ai.damageType]}</Badge>}
        <span className="font-normal text-muted-foreground">{formatPercent(ai.confidence)} confidence</span>
        {ai.photoQuality && ai.photoQuality !== "GOOD" && <Badge variant="outline">Photo quality: {ai.photoQuality.toLowerCase()}</Badge>}
      </div>
      {ai.description && <p className="text-muted-foreground">{ai.description}</p>}
    </div>
  );
}

/** Reports arrive newest first; the first photo is shown by default. */
export function PhotoGallery({ reports, className }: { reports: Report[]; className?: string }) {
  const [index, setIndex] = useState(0);
  const current = reports[Math.min(index, reports.length - 1)];
  if (!current) {
    return (
      <Card className={className}>
        <CardContent className="py-10 text-center text-muted-foreground">No photos yet.</CardContent>
      </Card>
    );
  }
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="text-base">Photos ({reports.length})</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <img src={current.photoUrl} alt={`Photo from ${current.deviceName}`} className="aspect-[4/3] w-full rounded-md bg-muted object-cover" />
        <p className="text-xs text-muted-foreground">
          {current.deviceName} · {formatDateTime(current.capturedAt)}
        </p>
        <AiDescription report={current} />
        {reports.length > 1 && (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {reports.map((r, i) => (
              <button
                key={r.id}
                type="button"
                aria-label={`Show photo ${i + 1}`}
                onClick={() => setIndex(i)}
                className={cn("shrink-0 overflow-hidden rounded border-2", i === index ? "border-primary" : "border-transparent")}
              >
                <img src={r.thumbUrl} alt="" className="h-14 w-20 object-cover" />
              </button>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
```

- [ ] **Step 2: Write `web/src/features/potholes/measurements-panel.tsx`**

```tsx
import type { PotholeDetail } from "@pothole/shared";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCm, formatPercent } from "@/lib/format";
import { MEASUREMENT_METHOD_LABEL } from "@/lib/labels";
import { cn } from "@/lib/utils";

/** Below this the numbers are shown greyed out (spec §8: low confidence greyed). */
export const LOW_CONFIDENCE = 0.5;

type MeasurementFields = Pick<
  PotholeDetail,
  "lengthCm" | "widthCm" | "depthCm" | "areaCm2" | "measurementMethod" | "measurementConfidence"
>;

export function MeasurementsPanel({ pothole }: { pothole: MeasurementFields }) {
  const confidence = pothole.measurementConfidence;
  const low = confidence === null || confidence < LOW_CONFIDENCE;
  const rows: [string, string][] = [
    ["Length", formatCm(pothole.lengthCm)],
    ["Width", formatCm(pothole.widthCm)],
    ["Depth", formatCm(pothole.depthCm)],
    ["Area", pothole.areaCm2 === null ? "—" : `${Math.round(pothole.areaCm2).toLocaleString()} cm²`],
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Measurements</CardTitle>
        <CardDescription>
          {pothole.measurementMethod ? MEASUREMENT_METHOD_LABEL[pothole.measurementMethod] : "Not measured"} ·{" "}
          {formatPercent(confidence)} confidence{low && " (low)"}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <dl data-low-confidence={low} className={cn("grid grid-cols-2 gap-3", low && "opacity-50")}>
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-lg font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}
```

- [ ] **Step 3: Write `web/src/features/potholes/report-points-map.tsx`**

```tsx
import type { PotholeDetail } from "@pothole/shared";
import { CircleMarker, Tooltip } from "react-leaflet";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/format";
import { SEVERITY_COLOR } from "@/lib/labels";
import { BaseMap } from "@/features/map/base-map";
import { googleMapsUrl } from "@/features/map/google-maps";

export function ReportPointsMap({ pothole }: { pothole: Pick<PotholeDetail, "lat" | "lng" | "severityLevel" | "reports"> }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Location</CardTitle>
        <CardDescription>Ticket position (large dot) and each report's GPS fix</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="h-56 overflow-hidden rounded-md border">
          <BaseMap center={[pothole.lat, pothole.lng]} zoom={18}>
            {pothole.reports.map((r) => (
              <CircleMarker
                key={r.id}
                center={[r.lat, r.lng]}
                radius={4}
                pathOptions={{ color: "#2563eb", weight: 1, fillOpacity: 0.7, dashArray: r.lowConfidenceLocation ? "2 2" : undefined }}
              >
                <Tooltip>
                  {formatDateTime(r.capturedAt)} · ±{r.gpsAccuracyM ?? "?"} m
                </Tooltip>
              </CircleMarker>
            ))}
            <CircleMarker
              center={[pothole.lat, pothole.lng]}
              radius={9}
              pathOptions={{ color: "#ffffff", weight: 2, fillColor: SEVERITY_COLOR[pothole.severityLevel], fillOpacity: 1 }}
            />
          </BaseMap>
        </div>
        <a className="mt-2 inline-block text-sm underline-offset-4 hover:underline" href={googleMapsUrl(pothole.lat, pothole.lng)} target="_blank" rel="noreferrer">
          Open in Google Maps
        </a>
      </CardContent>
    </Card>
  );
}
```

- [ ] **Step 4: Type-check and commit**

Run: `npm run typecheck -w @pothole/web`
Expected: exits 0.

```bash
git add web/src/features/potholes
git commit -m "feat(web): add photo gallery, measurements panel and report map"
```

---

### Task 7: Pothole detail page with Reports / Notes / History tabs

**Files:**
- Create: `web/src/features/potholes/detail-tabs.tsx`, `web/src/features/potholes/pothole-detail-page.tsx`
- Modify: `web/src/app/routes.tsx`

- [ ] **Step 1: Write `web/src/features/potholes/detail-tabs.tsx`**

```tsx
import type { AiVerdict, AuditEvent, Note, PotholeStatus, RejectionReason, Report } from "@pothole/shared";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { SeverityBadge } from "@/components/badges";
import { errorMessage } from "@/api/client";
import { getAudit } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";
import { formatDateTime, formatPercent } from "@/lib/format";
import {
  AI_VERDICT_LABEL, AUDIT_ACTION_LABEL, MEASUREMENT_METHOD_LABEL, REJECTION_REASON_LABEL, STATUS_LABEL,
} from "@/lib/labels";
import { useAddNote } from "./mutations";

export function ReportsTab({ reports }: { reports: Report[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Captured</TableHead>
            <TableHead>Device</TableHead>
            <TableHead>Severity</TableHead>
            <TableHead className="text-right">Peak g</TableHead>
            <TableHead className="text-right">Speed</TableHead>
            <TableHead className="text-right">GPS ±</TableHead>
            <TableHead>Measured by</TableHead>
            <TableHead>AI</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {reports.map((r) => (
            <TableRow key={r.id}>
              <TableCell className="whitespace-nowrap">{formatDateTime(r.capturedAt)}</TableCell>
              <TableCell>{r.deviceName}</TableCell>
              <TableCell><SeverityBadge level={r.severityLevel} /></TableCell>
              <TableCell className="text-right">{r.peakG ?? "—"}</TableCell>
              <TableCell className="text-right">{r.speedKmh === null ? "—" : `${r.speedKmh} km/h`}</TableCell>
              <TableCell className={r.lowConfidenceLocation ? "text-right text-amber-600" : "text-right"}>
                {r.gpsAccuracyM === null ? "—" : `${r.gpsAccuracyM} m`}
              </TableCell>
              <TableCell>
                {r.measurementMethod ? `${MEASUREMENT_METHOD_LABEL[r.measurementMethod]} (${formatPercent(r.measurementConfidence)})` : "—"}
              </TableCell>
              <TableCell>{r.ai?.status === "DONE" ? (r.ai.isPothole ? "Pothole" : "Not pothole") : (r.ai?.status.toLowerCase() ?? "—")}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function NoteForm({ potholeId }: { potholeId: string }) {
  const addNote = useAddNote();
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);

  function submit(event: FormEvent) {
    event.preventDefault();
    addNote.mutate(
      { id: potholeId, text: text.trim(), photo: photo ?? undefined },
      {
        onSuccess: () => {
          setText("");
          setPhoto(null);
          setFileInputKey((k) => k + 1);
          toast.success("Note added");
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <Label htmlFor="note-text">Add a note</Label>
      <Textarea id="note-text" placeholder="What did you see or do?" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex flex-wrap items-center gap-2">
        <Input
          key={fileInputKey}
          type="file"
          accept="image/*"
          capture="environment"
          aria-label="Attach photo"
          className="w-auto"
          onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
        />
        <Button type="submit" size="sm" disabled={addNote.isPending || !text.trim()}>Add note</Button>
      </div>
    </form>
  );
}

export function NotesTab({ potholeId, notes }: { potholeId: string; notes: Note[] }) {
  return (
    <div className="space-y-4">
      {notes.length === 0 ? (
        <p className="text-sm text-muted-foreground">No notes yet.</p>
      ) : (
        <ul className="space-y-3">
          {notes.map((n) => (
            <li key={n.id} className="rounded-md border p-3 text-sm">
              <div className="mb-1 flex justify-between gap-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{n.authorName}</span>
                <span>{formatDateTime(n.createdAt)}</span>
              </div>
              <p className="whitespace-pre-wrap">{n.text}</p>
              {n.photoUrl && (
                <a href={n.photoUrl} target="_blank" rel="noreferrer">
                  <img src={n.photoUrl} alt="Note attachment" className="mt-2 max-h-40 rounded-md object-cover" />
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
      <NoteForm potholeId={potholeId} />
    </div>
  );
}

const statusText = (value: unknown) => (typeof value === "string" && value in STATUS_LABEL ? STATUS_LABEL[value as PotholeStatus] : "?");

export function describeAuditEvent(event: AuditEvent): string {
  const next = (event.newValue ?? {}) as Record<string, unknown>;
  const prev = (event.oldValue ?? {}) as Record<string, unknown>;
  switch (event.action) {
    case "STATUS_CHANGED": {
      const reason = typeof next.rejectionReason === "string" ? ` (${REJECTION_REASON_LABEL[next.rejectionReason as RejectionReason]})` : "";
      return `Status ${statusText(prev.status)} → ${statusText(next.status)}${reason}`;
    }
    case "REOPENED":
      return `Reopened (was ${statusText(prev.status)})`;
    case "ASSIGNED":
      return `Assigned to ${typeof next.assignedToName === "string" ? next.assignedToName : "crew"}`;
    case "AI_ANALYZED":
      return typeof next.aiVerdict === "string" ? `AI verdict: ${AI_VERDICT_LABEL[next.aiVerdict as AiVerdict]}` : AUDIT_ACTION_LABEL.AI_ANALYZED;
    default:
      return AUDIT_ACTION_LABEL[event.action];
  }
}

export function HistoryTab({ potholeId }: { potholeId: string }) {
  const audit = useQuery({ queryKey: queryKeys.potholes.audit(potholeId), queryFn: () => getAudit(potholeId) });
  if (audit.isPending) return <Skeleton className="h-32 w-full" />;
  if (audit.isError) return <p className="text-sm text-destructive">{errorMessage(audit.error)}</p>;
  return (
    <ol className="space-y-3 border-l pl-4">
      {audit.data.map((e) => (
        <li key={e.id} className="text-sm">
          <div className="font-medium">{describeAuditEvent(e)}</div>
          <div className="text-xs text-muted-foreground">
            {formatDateTime(e.createdAt)} · {e.actorName ?? e.actorType.toLowerCase()}
          </div>
        </li>
      ))}
    </ol>
  );
}
```

- [ ] **Step 2: Write `web/src/features/potholes/pothole-detail-page.tsx`**

```tsx
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftIcon, RepeatIcon } from "lucide-react";
import { Link, useParams } from "react-router";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AiVerdictBadge, SeverityBadge, StatusBadge } from "@/components/badges";
import { errorMessage } from "@/api/client";
import { getPothole } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";
import { useAuth } from "@/auth/auth-context";
import { formatDateTime, shortId } from "@/lib/format";
import { REJECTION_REASON_LABEL } from "@/lib/labels";
import { HistoryTab, NotesTab, ReportsTab } from "./detail-tabs";
import { MeasurementsPanel } from "./measurements-panel";
import { PhotoGallery } from "./photo-gallery";
import { PotholeActions } from "./pothole-actions";
import { ReportPointsMap } from "./report-points-map";

export function PotholeDetailPage() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const detail = useQuery({ queryKey: queryKeys.potholes.detail(id), queryFn: () => getPothole(id) });

  if (detail.isPending) return <Skeleton className="h-96 w-full" />;
  if (detail.isError) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{errorMessage(detail.error)}</AlertDescription>
      </Alert>
    );
  }
  const p = detail.data;

  return (
    <div className="space-y-4">
      <Button asChild variant="ghost" size="sm">
        <Link to="/potholes">
          <ArrowLeftIcon />
          Potholes
        </Link>
      </Button>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">Pothole {shortId(p.id)}</h1>
          <p className="text-sm text-muted-foreground">
            {p.address ?? "No address"} · {p.zoneName ?? "Unzoned"} · first reported {formatDateTime(p.firstReportedAt)}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={p.status} />
            <SeverityBadge level={p.severityLevel} />
            <AiVerdictBadge verdict={p.aiVerdict} />
            <span className="text-sm text-muted-foreground">
              Priority <span className="font-semibold text-foreground">{Math.round(p.priorityScore)}</span> · {p.reportCount} reports
              {p.assignedToName && ` · assigned to ${p.assignedToName}`}
            </span>
          </div>
        </div>
        {user && <PotholeActions pothole={p} user={user} />}
      </div>

      {p.isRecurring && p.previousPotholeId && (
        <Alert>
          <RepeatIcon />
          <AlertTitle>Recurring pothole</AlertTitle>
          <AlertDescription>
            This spot was repaired within the last 90 days.{" "}
            <Link className="underline underline-offset-4" to={`/potholes/${p.previousPotholeId}`}>View the previous ticket</Link>
          </AlertDescription>
        </Alert>
      )}
      {p.status === "REJECTED" && p.rejectionReason && (
        <Alert>
          <AlertTitle>Rejected: {REJECTION_REASON_LABEL[p.rejectionReason]}</AlertTitle>
        </Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <PhotoGallery reports={p.reports} className="lg:col-span-2" />
        <div className="space-y-4">
          <MeasurementsPanel pothole={p} />
          <ReportPointsMap pothole={p} />
        </div>
      </div>

      <Tabs defaultValue="reports">
        <TabsList>
          <TabsTrigger value="reports">Reports ({p.reports.length})</TabsTrigger>
          <TabsTrigger value="notes">Notes ({p.notes.length})</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>
        <TabsContent value="reports"><ReportsTab reports={p.reports} /></TabsContent>
        <TabsContent value="notes"><NotesTab potholeId={p.id} notes={p.notes} /></TabsContent>
        <TabsContent value="history"><HistoryTab potholeId={p.id} /></TabsContent>
      </Tabs>
    </div>
  );
}
```

- [ ] **Step 3: Register the route**

In `web/src/app/routes.tsx` add the import:

```tsx
import { PotholeDetailPage } from "@/features/potholes/pothole-detail-page";
```

and add this entry to the `adminRoutes` array, after the `potholes` entry:

```tsx
  { path: "potholes/:id", Component: PotholeDetailPage },
```

- [ ] **Step 4: Type-check and test**

Run: `npm run typecheck -w @pothole/web && npm test -w @pothole/web`
Expected: exits 0; all tests PASS.

- [ ] **Step 5: Manual check**

From `/potholes`, open a few tickets. Expected: header badges + priority; photo gallery switches photos and shows the AI description, damage type and confidence; measurements greyed out when confidence is below 50%; mini-map shows the large severity dot and small report dots; tabs list reports, notes (add a note with and without a photo → appears immediately) and history (status changes, assignment, AI verdicts). Filter `Recurring only` on `/potholes`, open one → amber "Recurring pothole" banner whose link opens the fixed predecessor. On a New ticket click Verify → badge changes to Verified and History gains a row.

- [ ] **Step 6: Commit**

```bash
git add web/src/features/potholes web/src/app/routes.tsx
git commit -m "feat(web): add pothole detail page with actions and tabs"
```

---

### Task 8: Dashboard — KPIs, charts, needs attention

**Files:**
- Create: `web/src/features/dashboard/kpi-cards.tsx`, `web/src/features/dashboard/dashboard-charts.tsx`, `web/src/features/dashboard/needs-attention.tsx`, `web/src/features/dashboard/dashboard-page.tsx`
- Modify: `web/src/app/routes.tsx`

Live events (5a `useLiveEvents`) invalidate `queryKeys.stats`, so the dashboard refreshes by itself.

- [ ] **Step 1: Write `web/src/features/dashboard/kpi-cards.tsx`**

```tsx
import type { DashboardStats } from "@pothole/shared";
import { Link } from "react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface Kpi {
  label: string;
  value: number | string;
  to?: string;
  alert?: boolean;
}

export function KpiCards({ kpis, slaDays }: { kpis: DashboardStats["kpis"]; slaDays: number }) {
  const items: Kpi[] = [
    { label: "Open potholes", value: kpis.open, to: "/potholes" },
    { label: "New today", value: kpis.newToday, to: "/potholes?status=NEW" },
    { label: "Critical open", value: kpis.criticalOpen, to: "/potholes?severity=CRITICAL", alert: kpis.criticalOpen > 0 },
    { label: "Avg days to fix", value: kpis.avgDaysToFix ?? "—" },
    { label: `Overdue (> ${slaDays} days)`, value: kpis.overdue, alert: kpis.overdue > 0 },
    { label: "Devices offline", value: kpis.devicesOffline, to: "/devices", alert: kpis.devicesOffline > 0 },
  ];
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
      {items.map((kpi) => {
        const value = <span className={cn("text-3xl font-semibold tabular-nums", kpi.alert && "text-red-600 dark:text-red-400")}>{kpi.value}</span>;
        return (
          <Card key={kpi.label}>
            <CardHeader className="pb-1">
              <CardTitle className="text-sm font-medium text-muted-foreground">{kpi.label}</CardTitle>
            </CardHeader>
            <CardContent>{kpi.to ? <Link to={kpi.to} className="hover:underline">{value}</Link> : value}</CardContent>
          </Card>
        );
      })}
    </div>
  );
}
```

- [ ] **Step 2: Write `web/src/features/dashboard/dashboard-charts.tsx`**

```tsx
import type { DashboardStats } from "@pothole/shared";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { STATUS_LABEL } from "@/lib/labels";

const reportsConfig = { count: { label: "Reports", color: "var(--chart-1)" } } satisfies ChartConfig;
const zoneConfig = { count: { label: "Open potholes", color: "var(--chart-2)" } } satisfies ChartConfig;
const statusConfig = { count: { label: "Potholes", color: "var(--chart-3)" } } satisfies ChartConfig;

export function DashboardCharts({ stats }: { stats: DashboardStats }) {
  const statusData = stats.statusBreakdown.map((s) => ({ status: STATUS_LABEL[s.status], count: s.count }));
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-3">
        <CardHeader>
          <CardTitle>Reports per day</CardTitle>
          <CardDescription>Device reports received over the last 30 days</CardDescription>
        </CardHeader>
        <CardContent>
          <ChartContainer config={reportsConfig} className="h-56 w-full">
            <BarChart data={stats.reportsPerDay}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="date" tickLine={false} axisLine={false} minTickGap={16} tickFormatter={(d: string) => d.slice(5)} />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={28} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Bar dataKey="count" fill="var(--color-count)" radius={3} />
            </BarChart>
          </ChartContainer>
        </CardContent>
      </Card>
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Open potholes by zone</CardTitle>
        </CardHeader>
        <CardContent>
          <ChartContainer config={zoneConfig} className="h-56 w-full">
            <BarChart data={stats.openByZone} layout="vertical" margin={{ left: 8 }}>
              <XAxis type="number" allowDecimals={false} hide />
              <YAxis type="category" dataKey="zoneName" width={110} tickLine={false} axisLine={false} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Bar dataKey="count" fill="var(--color-count)" radius={3} />
            </BarChart>
          </ChartContainer>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Status breakdown</CardTitle>
        </CardHeader>
        <CardContent>
          <ChartContainer config={statusConfig} className="h-56 w-full">
            <BarChart data={statusData}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="status" tickLine={false} axisLine={false} interval={0} angle={-30} textAnchor="end" height={50} />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={28} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Bar dataKey="count" fill="var(--color-count)" radius={3} />
            </BarChart>
          </ChartContainer>
        </CardContent>
      </Card>
    </div>
  );
}
```

- [ ] **Step 3: Write `web/src/features/dashboard/needs-attention.tsx`**

```tsx
import type { DashboardStats, PotholeSummary } from "@pothole/shared";
import { Link } from "react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SeverityBadge, StatusBadge } from "@/components/badges";
import { shortId } from "@/lib/format";

function PotholeList({ items }: { items: PotholeSummary[] }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">Nothing here.</p>;
  return (
    <ul className="divide-y">
      {items.map((p) => (
        <li key={p.id}>
          <Link to={`/potholes/${p.id}`} className="flex items-center gap-2 py-2 text-sm hover:bg-muted/50">
            <span className="font-mono">{shortId(p.id)}</span>
            <SeverityBadge level={p.severityLevel} />
            <StatusBadge status={p.status} />
            <span className="ml-auto truncate text-muted-foreground">{p.zoneName ?? "Unzoned"}</span>
            <span className="w-8 text-right font-medium tabular-nums">{Math.round(p.priorityScore)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function NeedsAttention({ stats }: { stats: DashboardStats }) {
  const sections = [
    { title: "Top priority", items: stats.topPriority },
    { title: "AI needs review", items: stats.needsReview },
    { title: "Recurring", items: stats.recurring },
  ];
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {sections.map((s) => (
        <Card key={s.title}>
          <CardHeader>
            <CardTitle className="text-base">{s.title}</CardTitle>
          </CardHeader>
          <CardContent>
            <PotholeList items={s.items} />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
```

- [ ] **Step 4: Write `web/src/features/dashboard/dashboard-page.tsx`**

```tsx
import { useQuery } from "@tanstack/react-query";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/api/client";
import { getDashboardStats } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";
import { DashboardCharts } from "./dashboard-charts";
import { KpiCards } from "./kpi-cards";
import { NeedsAttention } from "./needs-attention";

export function DashboardPage() {
  const stats = useQuery({ queryKey: queryKeys.stats, queryFn: getDashboardStats });
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Dashboard</h1>
      {stats.isPending ? (
        <Skeleton className="h-96 w-full" />
      ) : stats.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage(stats.error)}</AlertDescription>
        </Alert>
      ) : (
        <>
          <KpiCards kpis={stats.data.kpis} slaDays={stats.data.slaDays} />
          <DashboardCharts stats={stats.data} />
          <div className="space-y-2">
            <h2 className="text-lg font-semibold">Needs attention</h2>
            <NeedsAttention stats={stats.data} />
          </div>
        </>
      )}
    </div>
  );
}
```

- [ ] **Step 5: Register the route**

In `web/src/app/routes.tsx` add the import:

```tsx
import { DashboardPage } from "@/features/dashboard/dashboard-page";
```

and add this entry as the first element of the `adminRoutes` array:

```tsx
  { path: "dashboard", Component: DashboardPage },
```

- [ ] **Step 6: Type-check, test, manual check**

Run: `npm run typecheck -w @pothole/web && npm test -w @pothole/web`
Expected: exits 0; all tests PASS.

Open http://localhost:5173/dashboard. Expected: six KPI cards (Devices offline = 1 for the seeded lorry), a 30-day reports bar chart, open-by-zone and status charts that follow the dark/light theme, and three "Needs attention" lists linking to tickets. Within ~20 s of a "New pothole detected" toast the Open count increases without reloading.

- [ ] **Step 7: Commit**

```bash
git add web/src/features/dashboard web/src/app/routes.tsx
git commit -m "feat(web): add dashboard with KPIs, charts and needs-attention lists"
```

---

### Task 9: Map with clustered markers, filters and side sheet

**Files:**
- Create: `web/src/features/map/pothole-sheet.tsx`, `web/src/features/map/map-page.tsx`
- Modify: `web/src/app/routes.tsx`

- [ ] **Step 1: Write `web/src/features/map/pothole-sheet.tsx`**

```tsx
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { AiVerdictBadge, SeverityBadge, StatusBadge } from "@/components/badges";
import { getPothole } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";
import { useAuth } from "@/auth/auth-context";
import { formatAge, shortId } from "@/lib/format";
import { PotholeActions } from "@/features/potholes/pothole-actions";

export function PotholeSheet({ potholeId, onClose }: { potholeId: string | null; onClose(): void }) {
  const { user } = useAuth();
  const detail = useQuery({
    queryKey: queryKeys.potholes.detail(potholeId ?? ""),
    queryFn: () => getPothole(potholeId!),
    enabled: potholeId !== null,
  });
  const p = detail.data;

  return (
    <Sheet open={potholeId !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{p ? `Pothole ${shortId(p.id)}` : "Pothole"}</SheetTitle>
          <SheetDescription>{p ? `${p.address ?? "No address"} · ${p.zoneName ?? "Unzoned"}` : "Loading…"}</SheetDescription>
        </SheetHeader>
        {p && user && (
          <div className="space-y-4 px-4 pb-4">
            {p.reports[0] && <img src={p.reports[0].photoUrl} alt="Latest report photo" className="aspect-[4/3] w-full rounded-md object-cover" />}
            <div className="flex flex-wrap gap-2">
              <StatusBadge status={p.status} />
              <SeverityBadge level={p.severityLevel} />
              <AiVerdictBadge verdict={p.aiVerdict} />
            </div>
            <dl className="grid grid-cols-3 gap-2 text-sm">
              <div>
                <dt className="text-muted-foreground">Priority</dt>
                <dd className="font-semibold">{Math.round(p.priorityScore)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Reports</dt>
                <dd className="font-semibold">{p.reportCount}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Age</dt>
                <dd className="font-semibold">{formatAge(p.firstReportedAt)}</dd>
              </div>
            </dl>
            <PotholeActions pothole={p} user={user} />
            <Button asChild variant="outline" className="w-full">
              <Link to={`/potholes/${p.id}`}>Open full details</Link>
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
```

- [ ] **Step 2: Write `web/src/features/map/map-page.tsx`**

```tsx
import "react-leaflet-cluster/dist/assets/MarkerCluster.css";
import "react-leaflet-cluster/dist/assets/MarkerCluster.Default.css";
import { SeverityLevel, type PotholeListParams } from "@pothole/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Marker } from "react-leaflet";
import MarkerClusterGroup from "react-leaflet-cluster";
import { listPotholes, listZones } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";
import { SEVERITY_COLOR, SEVERITY_LABEL } from "@/lib/labels";
import { FilterBar } from "@/features/potholes/filter-bar";
import { usePotholeFilters } from "@/features/potholes/use-pothole-filters";
import { BaseMap } from "./base-map";
import { MARKER_SHAPES, markerIcon } from "./marker-icon";
import { PotholeSheet } from "./pothole-sheet";

export function MapPage() {
  const [filters, setFilters] = usePotholeFilters();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const zones = useQuery({ queryKey: queryKeys.zones, queryFn: listZones });
  const params: PotholeListParams = { ...filters, sort: "priority", pageSize: 500 };
  const list = useQuery({ queryKey: queryKeys.potholes.list(params), queryFn: () => listPotholes(params), placeholderData: keepPreviousData });
  const items = list.data?.items ?? [];

  return (
    <div className="flex h-[calc(100svh-7rem)] flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold">Map</h1>
        <span className="text-sm text-muted-foreground">{items.length} potholes shown</span>
      </div>
      <FilterBar value={filters} onChange={setFilters} zones={zones.data ?? []} />
      <div className="min-h-0 flex-1 overflow-hidden rounded-lg border">
        <BaseMap>
          <MarkerClusterGroup chunkedLoading>
            {items.map((p) => (
              <Marker
                key={p.id}
                position={[p.lat, p.lng]}
                icon={markerIcon(p.status, p.severityLevel)}
                eventHandlers={{ click: () => setSelectedId(p.id) }}
              />
            ))}
          </MarkerClusterGroup>
        </BaseMap>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {SeverityLevel.options.map((s) => (
          <span key={s} className="flex items-center gap-1">
            <span className="size-3 rounded-full" style={{ backgroundColor: SEVERITY_COLOR[s] }} />
            {SEVERITY_LABEL[s]}
          </span>
        ))}
        {MARKER_SHAPES.map(({ shape, label }) => (
          <span key={shape} className="flex items-center gap-1">
            <span className={`pothole-marker pothole-marker--${shape} size-3! bg-muted-foreground`} />
            {label}
          </span>
        ))}
      </div>
      <PotholeSheet potholeId={selectedId} onClose={() => setSelectedId(null)} />
    </div>
  );
}
```

- [ ] **Step 3: Register the route**

In `web/src/app/routes.tsx` add the import:

```tsx
import { MapPage } from "@/features/map/map-page";
```

and add this entry to the `adminRoutes` array, after the `dashboard` entry:

```tsx
  { path: "map", Component: MapPage },
```

- [ ] **Step 4: Type-check, test, manual check**

Run: `npm run typecheck -w @pothole/web && npm test -w @pothole/web`
Expected: exits 0; all tests PASS.

Open http://localhost:5173/map. Expected: OSM map of Kuala Lumpur with numbered clusters that split into coloured markers when zooming (circle = new/verified, square = assigned/in repair, faded diamond = fixed/rejected); severity filter `Critical` leaves only red markers and updates the URL; clicking a marker opens the right-hand sheet with photo, badges and the same actions as the detail page (Verify on a New pothole works and the marker shape stays in sync after the list refreshes). The page has no horizontal scroll at phone width (DevTools device toolbar, 390 px).

- [ ] **Step 5: Commit**

```bash
git add web/src/features/map web/src/app/routes.tsx
git commit -m "feat(web): add clustered pothole map with filters and side sheet"
```

---

### Task 10: Devices — register (key shown once), disable, rotate key

**Files:**
- Create: `web/src/features/devices/device-dialogs.tsx`, `web/src/features/devices/devices-page.tsx`
- Modify: `web/src/app/routes.tsx`

- [ ] **Step 1: Write `web/src/features/devices/device-dialogs.tsx`**

```tsx
import type { DeviceWithKey } from "@pothole/shared";
import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/api/client";
import { createDevice } from "@/api/endpoints";

export function RegisterDeviceDialog({ open, onOpenChange, onRegistered }: {
  open: boolean;
  onOpenChange(open: boolean): void;
  onRegistered(result: DeviceWithKey): void;
}) {
  const [name, setName] = useState("");
  const create = useMutation({
    mutationFn: () => createDevice({ name: name.trim() }),
    onSuccess: (result) => {
      setName("");
      onRegistered(result);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    create.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Register device</DialogTitle>
            <DialogDescription>Give the ESP Mosaico unit a name you will recognise, such as the vehicle plate.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="device-name">Name</Label>
            <Input id="device-name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={create.isPending || !name.trim()}>Register</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Shows a freshly issued device key. It cannot be retrieved again after closing. */
export function DeviceKeyDialog({ result, onClose }: { result: DeviceWithKey | null; onClose(): void }) {
  async function copy() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.apiKey);
      toast.success("Key copied");
    } catch {
      toast.error("Copy failed. Select the key and copy it manually.");
    }
  }

  return (
    <Dialog open={result !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Device key for {result?.device.name}</DialogTitle>
          <DialogDescription>Flash this key into the device as the X-Device-Key header value.</DialogDescription>
        </DialogHeader>
        <code className="block break-all rounded-md bg-muted p-3 font-mono text-sm">{result?.apiKey}</code>
        <Alert>
          <AlertDescription>This key is shown only once. Store it now; you can rotate it later if it is lost.</AlertDescription>
        </Alert>
        <DialogFooter>
          <Button variant="outline" onClick={() => void copy()}>Copy key</Button>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
```

- [ ] **Step 2: Write `web/src/features/devices/devices-page.tsx`**

```tsx
import type { Device, DeviceWithKey } from "@pothole/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { errorMessage } from "@/api/client";
import { listDevices, rotateDeviceKey, updateDevice } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";
import { formatAge } from "@/lib/format";
import { DeviceKeyDialog, RegisterDeviceDialog } from "./device-dialogs";

function DeviceStatus({ device }: { device: Device }) {
  if (!device.active) return <Badge variant="secondary">Disabled</Badge>;
  return device.online ? (
    <Badge variant="outline" className="border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300">Online</Badge>
  ) : (
    <Badge variant="outline" className="border-red-300 text-red-700 dark:border-red-900 dark:text-red-300">Offline</Badge>
  );
}

export function DevicesPage() {
  const queryClient = useQueryClient();
  const devices = useQuery({ queryKey: queryKeys.devices, queryFn: listDevices });
  const [registerOpen, setRegisterOpen] = useState(false);
  const [issued, setIssued] = useState<DeviceWithKey | null>(null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: queryKeys.devices });

  const setActive = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) => updateDevice(id, { active }),
    onSuccess: (d) => {
      toast.success(`${d.name} ${d.active ? "enabled" : "disabled"}`);
      refresh();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const rotate = useMutation({
    mutationFn: (id: string) => rotateDeviceKey(id),
    onSuccess: (result) => {
      setIssued(result);
      refresh();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  function confirmRotate(device: Device) {
    if (window.confirm(`Rotate the key for ${device.name}? The old key stops working immediately.`)) rotate.mutate(device.id);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold">Devices</h1>
          <p className="text-sm text-muted-foreground">A device is offline after 30 minutes without a report or heartbeat.</p>
        </div>
        <Button onClick={() => setRegisterOpen(true)}>
          <PlusIcon />
          Register device
        </Button>
      </div>
      {devices.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage(devices.error)}</AlertDescription>
        </Alert>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last seen</TableHead>
                <TableHead>Firmware</TableHead>
                <TableHead className="text-right">Battery</TableHead>
                <TableHead className="text-right">Reports (24 h)</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(devices.data ?? []).map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="font-medium">{d.name}</TableCell>
                  <TableCell><DeviceStatus device={d} /></TableCell>
                  <TableCell>{d.lastSeenAt ? formatAge(d.lastSeenAt) : "Never"}</TableCell>
                  <TableCell>{d.firmwareVersion ?? "—"}</TableCell>
                  <TableCell className={d.batteryPct !== null && d.batteryPct < 20 ? "text-right text-red-600" : "text-right"}>
                    {d.batteryPct === null ? "—" : `${d.batteryPct}%`}
                  </TableCell>
                  <TableCell className="text-right">{d.reports24h}</TableCell>
                  <TableCell className="space-x-2 text-right whitespace-nowrap">
                    <Button size="sm" variant="outline" disabled={rotate.isPending} onClick={() => confirmRotate(d)}>Rotate key</Button>
                    <Button size="sm" variant={d.active ? "destructive" : "secondary"} disabled={setActive.isPending} onClick={() => setActive.mutate({ id: d.id, active: !d.active })}>
                      {d.active ? "Disable" : "Enable"}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <RegisterDeviceDialog
        open={registerOpen}
        onOpenChange={setRegisterOpen}
        onRegistered={(result) => {
          setRegisterOpen(false);
          setIssued(result);
          refresh();
        }}
      />
      <DeviceKeyDialog result={issued} onClose={() => setIssued(null)} />
    </div>
  );
}
```

- [ ] **Step 3: Register the route**

In `web/src/app/routes.tsx` add the import:

```tsx
import { DevicesPage } from "@/features/devices/devices-page";
```

and add this entry to the end of the `adminRoutes` array:

```tsx
  { path: "devices", Component: DevicesPage },
```

- [ ] **Step 4: Type-check, test, manual check**

Run: `npm run typecheck -w @pothole/web && npm test -w @pothole/web`
Expected: exits 0; all tests PASS.

Open http://localhost:5173/devices. Expected: 4 devices, "Lorry WXY 2231" Offline with a red 12% battery; Register device → name → dialog shows a 43-character key with "shown only once", Copy key works; closing it, the new device appears with "Never"; Rotate key (confirm) shows a different key; Disable turns the badge to Disabled and the button to Enable.

- [ ] **Step 5: Commit**

```bash
git add web/src/features/devices web/src/app/routes.tsx
git commit -m "feat(web): add devices screen with registration, key rotation and disable"
```

---

### Task 11: Zones and Ignore Zones with polygon drawing

**Files:**
- Create: `web/src/features/zones/draw-polygon-control.tsx`, `web/src/features/zones/zones-page.tsx`
- Modify: `web/src/app/routes.tsx`

- [ ] **Step 1: Write `web/src/features/zones/draw-polygon-control.tsx`**

```tsx
import "@geoman-io/leaflet-geoman-free";
import "@geoman-io/leaflet-geoman-free/dist/leaflet-geoman.css";
import type { GeoPolygon } from "@pothole/shared";
import type { Layer, Polygon } from "leaflet";
import { useEffect, useRef } from "react";
import { useMap } from "react-leaflet";

/** Adds polygon/rectangle draw buttons to the map. Each finished shape is handed over as GeoJSON and removed from the map. */
export function DrawPolygonControl({ onCreate }: { onCreate(polygon: GeoPolygon): void }) {
  const map = useMap();
  const onCreateRef = useRef(onCreate);
  onCreateRef.current = onCreate;

  useEffect(() => {
    map.pm.addControls({
      position: "topleft",
      drawPolygon: true,
      drawRectangle: true,
      drawMarker: false,
      drawCircleMarker: false,
      drawPolyline: false,
      drawCircle: false,
      drawText: false,
      editMode: false,
      dragMode: false,
      cutPolygon: false,
      removalMode: false,
      rotateMode: false,
    });
    const handleCreate = ({ layer }: { layer: Layer }) => {
      const feature = (layer as Polygon).toGeoJSON();
      layer.remove();
      if (feature.geometry.type === "Polygon") {
        onCreateRef.current({ type: "Polygon", coordinates: feature.geometry.coordinates as [number, number][][] });
      }
    };
    map.on("pm:create", handleCreate);
    return () => {
      map.off("pm:create", handleCreate);
      map.pm.removeControls();
    };
  }, [map]);

  return null;
}
```

- [ ] **Step 2: Write `web/src/features/zones/zones-page.tsx`**

```tsx
import type { GeoPolygon } from "@pothole/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { TrashIcon } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Polygon, Tooltip } from "react-leaflet";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { errorMessage } from "@/api/client";
import { createIgnoreZone, createZone, deleteIgnoreZone, deleteZone, listIgnoreZones, listZones } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";
import { BaseMap, polygonToLatLngs } from "@/features/map/base-map";
import { DrawPolygonControl } from "./draw-polygon-control";

type Kind = "zones" | "ignore";

function NameShapeDialog({ kind, polygon, onClose }: { kind: Kind; polygon: GeoPolygon | null; onClose(): void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const save = useMutation({
    mutationFn: (geometry: GeoPolygon) =>
      kind === "zones" ? createZone({ name: name.trim(), boundary: geometry }) : createIgnoreZone({ label: name.trim(), area: geometry }),
    onSuccess: () => {
      toast.success(kind === "zones" ? "Zone created" : "Ignore zone created");
      void queryClient.invalidateQueries({ queryKey: kind === "zones" ? queryKeys.zones : queryKeys.ignoreZones });
      setName("");
      onClose();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (polygon) save.mutate(polygon);
  }

  return (
    <Dialog open={polygon !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{kind === "zones" ? "New zone" : "New ignore zone"}</DialogTitle>
            <DialogDescription>
              {kind === "zones" ? "Crew members are assigned to zones." : "Reports inside this area are stored but never create potholes."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="shape-name">{kind === "zones" ? "Zone name" : "Label"}</Label>
            <Input id="shape-name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={save.isPending || !name.trim()}>Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ZonesPage() {
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<Kind>("zones");
  const [draft, setDraft] = useState<GeoPolygon | null>(null);
  const zones = useQuery({ queryKey: queryKeys.zones, queryFn: listZones });
  const ignoreZones = useQuery({ queryKey: queryKeys.ignoreZones, queryFn: listIgnoreZones });

  const remove = useMutation({
    mutationFn: ({ id, of }: { id: string; of: Kind }) => (of === "zones" ? deleteZone(id) : deleteIgnoreZone(id)),
    onSuccess: (_, { of }) => {
      toast.success("Deleted");
      void queryClient.invalidateQueries({ queryKey: of === "zones" ? queryKeys.zones : queryKeys.ignoreZones });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const confirmDelete = (id: string, label: string) => {
    if (window.confirm(`Delete "${label}"?`)) remove.mutate({ id, of: kind });
  };

  const rows =
    kind === "zones"
      ? (zones.data ?? []).map((z) => ({ id: z.id, label: z.name }))
      : (ignoreZones.data ?? []).map((z) => ({ id: z.id, label: z.label }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Zones</h1>
        <Tabs value={kind} onValueChange={(v) => setKind(v as Kind)}>
          <TabsList>
            <TabsTrigger value="zones">Zones</TabsTrigger>
            <TabsTrigger value="ignore">Ignore zones</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      <p className="text-sm text-muted-foreground">
        Use the polygon or rectangle tool at the top left of the map to draw a new {kind === "zones" ? "zone" : "ignore zone"}.
        Blue areas are zones, dashed red areas are ignore zones.
      </p>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="h-[480px] overflow-hidden rounded-lg border lg:col-span-2">
          <BaseMap>
            <DrawPolygonControl onCreate={setDraft} />
            {(zones.data ?? []).map((z) => (
              <Polygon key={z.id} positions={polygonToLatLngs(z.boundary)} pathOptions={{ color: "#2563eb", weight: 2, fillOpacity: kind === "zones" ? 0.15 : 0.05 }}>
                <Tooltip sticky>{z.name}</Tooltip>
              </Polygon>
            ))}
            {(ignoreZones.data ?? []).map((z) => (
              <Polygon key={z.id} positions={polygonToLatLngs(z.area)} pathOptions={{ color: "#dc2626", weight: 2, dashArray: "4 4", fillOpacity: kind === "ignore" ? 0.2 : 0.05 }}>
                <Tooltip sticky>{z.label}</Tooltip>
              </Polygon>
            ))}
          </BaseMap>
        </div>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{kind === "zones" ? "Zones" : "Ignore zones"} ({rows.length})</CardTitle>
          </CardHeader>
          <CardContent>
            {rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">None yet. Draw one on the map.</p>
            ) : (
              <ul className="divide-y">
                {rows.map((row) => (
                  <li key={row.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <span>{row.label}</span>
                    <Button size="icon" variant="ghost" aria-label={`Delete ${row.label}`} disabled={remove.isPending} onClick={() => confirmDelete(row.id, row.label)}>
                      <TrashIcon />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
      <NameShapeDialog kind={kind} polygon={draft} onClose={() => setDraft(null)} />
    </div>
  );
}
```

- [ ] **Step 3: Register the route**

In `web/src/app/routes.tsx` add the import:

```tsx
import { ZonesPage } from "@/features/zones/zones-page";
```

and add this entry to the end of the `adminRoutes` array:

```tsx
  { path: "zones", Component: ZonesPage },
```

- [ ] **Step 4: Type-check, test, manual check**

Run: `npm run typecheck -w @pothole/web && npm test -w @pothole/web`
Expected: exits 0; all tests PASS. (If `tsc` reports that `pm` does not exist on `Map`, the geoman type augmentation was not loaded: confirm the first line of `draw-polygon-control.tsx` is `import "@geoman-io/leaflet-geoman-free";`.)

Open http://localhost:5173/zones. Expected: four blue zones and one dashed red ignore zone; draw a rectangle → "New zone" dialog → Save → the zone appears in the list and on the map; switch to "Ignore zones", draw a polygon, label it → appears dashed red; delete it (confirm) → removed. Deleting a seeded zone answers "Move the crew members in this zone to another zone first" (409 from the mock).

- [ ] **Step 5: Commit**

```bash
git add web/src/features/zones web/src/app/routes.tsx
git commit -m "feat(web): add zones and ignore zones screen with polygon drawing"
```

---

### Task 12: Users — create, role, zone, reset password, deactivate

**Files:**
- Create: `web/src/features/users/user-form-dialog.tsx`, `web/src/features/users/users-page.tsx`
- Modify: `web/src/app/routes.tsx`

- [ ] **Step 1: Write `web/src/features/users/user-form-dialog.tsx`**

```tsx
import type { Role, User, Zone } from "@pothole/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { errorMessage, isApiError } from "@/api/client";
import { createUser, updateUser } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";

/** Create when `user` is null, edit otherwise. Remount with a new `key` to reset the form. */
export function UserFormDialog({ open, onOpenChange, user, zones }: {
  open: boolean;
  onOpenChange(open: boolean): void;
  user: User | null;
  zones: Zone[];
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(user?.name ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [role, setRole] = useState<Role>(user?.role ?? "CREW");
  const [zoneId, setZoneId] = useState(user?.zoneId ?? "");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const save = useMutation({
    mutationFn: () =>
      user
        ? updateUser(user.id, { name: name.trim(), role, zoneId: zoneId || null, ...(password ? { password } : {}) })
        : createUser({ name: name.trim(), email, password, role, zoneId: zoneId || null }),
    onSuccess: (saved) => {
      toast.success(user ? `${saved.name} updated` : `${saved.name} created`);
      void queryClient.invalidateQueries({ queryKey: queryKeys.users });
      onOpenChange(false);
    },
    onError: (error) => {
      setFieldErrors(isApiError(error) ? error.fields : {});
      toast.error(errorMessage(error));
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setFieldErrors({});
    save.mutate();
  }

  const fieldError = (field: string) =>
    fieldErrors[field] ? <p className="text-xs text-destructive">{fieldErrors[field]}</p> : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{user ? `Edit ${user.name}` : "New user"}</DialogTitle>
            <DialogDescription>Crew members only see potholes assigned to them and must belong to a zone.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="user-name">Name</Label>
            <Input id="user-name" required value={name} onChange={(e) => setName(e.target.value)} />
            {fieldError("name")}
          </div>
          <div className="space-y-2">
            <Label htmlFor="user-email">Email</Label>
            <Input id="user-email" type="email" required disabled={user !== null} value={email} onChange={(e) => setEmail(e.target.value)} />
            {fieldError("email")}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="user-role">Role</Label>
              <NativeSelect id="user-role" className="w-full" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                <NativeSelectOption value="CREW">Crew</NativeSelectOption>
                <NativeSelectOption value="ADMIN">Admin</NativeSelectOption>
              </NativeSelect>
            </div>
            <div className="space-y-2">
              <Label htmlFor="user-zone">Zone</Label>
              <NativeSelect id="user-zone" className="w-full" required={role === "CREW"} value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
                <NativeSelectOption value="">No zone</NativeSelectOption>
                {zones.map((z) => (
                  <NativeSelectOption key={z.id} value={z.id}>{z.name}</NativeSelectOption>
                ))}
              </NativeSelect>
              {fieldError("zoneId")}
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="user-password">{user ? "New password (leave blank to keep)" : "Password"}</Label>
            <Input
              id="user-password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required={user === null}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {fieldError("password")}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>{user ? "Save" : "Create"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
```

- [ ] **Step 2: Write `web/src/features/users/users-page.tsx`**

```tsx
import type { User } from "@pothole/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { errorMessage } from "@/api/client";
import { listUsers, listZones, updateUser } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";
import { UserFormDialog } from "./user-form-dialog";

export function UsersPage() {
  const queryClient = useQueryClient();
  const users = useQuery({ queryKey: queryKeys.users, queryFn: listUsers });
  const zones = useQuery({ queryKey: queryKeys.zones, queryFn: listZones });
  const [editing, setEditing] = useState<User | "new" | null>(null);

  const toggleActive = useMutation({
    mutationFn: (u: User) => updateUser(u.id, { active: !u.active }),
    onSuccess: (u) => {
      toast.success(`${u.name} ${u.active ? "reactivated" : "deactivated"}`);
      void queryClient.invalidateQueries({ queryKey: queryKeys.users });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const zoneName = (id: string | null) => zones.data?.find((z) => z.id === id)?.name ?? "—";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Users</h1>
        <Button onClick={() => setEditing("new")}>
          <PlusIcon />
          New user
        </Button>
      </div>
      {users.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage(users.error)}</AlertDescription>
        </Alert>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Zone</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(users.data ?? []).map((u) => (
                <TableRow key={u.id} className={u.active ? undefined : "text-muted-foreground"}>
                  <TableCell className="font-medium">{u.name}</TableCell>
                  <TableCell>{u.email}</TableCell>
                  <TableCell>{u.role === "ADMIN" ? "Admin" : "Crew"}</TableCell>
                  <TableCell>{zoneName(u.zoneId)}</TableCell>
                  <TableCell>{u.active ? <Badge variant="outline">Active</Badge> : <Badge variant="secondary">Deactivated</Badge>}</TableCell>
                  <TableCell className="space-x-2 text-right whitespace-nowrap">
                    <Button size="sm" variant="outline" onClick={() => setEditing(u)}>Edit</Button>
                    <Button size="sm" variant={u.active ? "destructive" : "secondary"} disabled={toggleActive.isPending} onClick={() => toggleActive.mutate(u)}>
                      {u.active ? "Deactivate" : "Reactivate"}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <UserFormDialog
        key={editing === null ? "closed" : editing === "new" ? "new" : editing.id}
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        user={editing === "new" ? null : editing}
        zones={zones.data ?? []}
      />
    </div>
  );
}
```

- [ ] **Step 3: Register the route**

In `web/src/app/routes.tsx` add the import:

```tsx
import { UsersPage } from "@/features/users/users-page";
```

and add this entry to the end of the `adminRoutes` array:

```tsx
  { path: "users", Component: UsersPage },
```

- [ ] **Step 4: Type-check, test, manual check**

Run: `npm run typecheck -w @pothole/web && npm test -w @pothole/web`
Expected: exits 0; all tests PASS.

Open http://localhost:5173/users. Expected: 5 users. New user → role Crew, no zone → the browser blocks submit (zone required); pick a zone → created. Creating `admin@demo.my` again shows "Email already in use" under Email. Edit a crew member → change zone and set a new password → saved; sign out and sign in with the new password works. Deactivate a crew member → row greys out; deactivating your own account shows "You cannot deactivate or demote your own account".

- [ ] **Step 5: Commit**

```bash
git add web/src/features/users web/src/app/routes.tsx
git commit -m "feat(web): add users screen with create, edit, reset password and deactivate"
```

---

### Task 13: Crew — My Jobs and Job detail (mobile-first)

**Files:**
- Create: `web/src/features/crew/my-jobs-page.tsx`, `web/src/features/crew/job-detail-page.tsx`
- Modify: `web/src/app/routes.tsx`

The server (and mock) only returns the signed-in crew member's assignments, so these screens list whatever `listPotholes` returns. "Mark fixed" uses `PotholeActions` → `MarkFixedDialog`, whose file input is `accept="image/*" capture="environment"` (opens the rear camera on phones).

- [ ] **Step 1: Write `web/src/features/crew/my-jobs-page.tsx`**

```tsx
import type { PotholeListParams, PotholeStatus } from "@pothole/shared";
import { useQuery } from "@tanstack/react-query";
import { NavigationIcon } from "lucide-react";
import { Link } from "react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { SeverityBadge, StatusBadge } from "@/components/badges";
import { errorMessage } from "@/api/client";
import { listPotholes } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";
import { formatAge } from "@/lib/format";
import { googleMapsUrl } from "@/features/map/google-maps";

const ACTIVE: readonly PotholeStatus[] = ["ASSIGNED", "IN_REPAIR"];
const PARAMS: PotholeListParams = { sort: "priority", pageSize: 100 };

export function MyJobsPage() {
  const jobs = useQuery({ queryKey: queryKeys.potholes.list(PARAMS), queryFn: () => listPotholes(PARAMS) });
  const active = (jobs.data?.items ?? []).filter((p) => ACTIVE.includes(p.status));

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">My jobs</h1>
        <p className="text-sm text-muted-foreground">Highest priority first. New assignments appear automatically.</p>
      </div>
      {jobs.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : jobs.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage(jobs.error)}</AlertDescription>
        </Alert>
      ) : active.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">No open jobs right now.</p>
      ) : (
        <ul className="space-y-3">
          {active.map((p) => (
            <li key={p.id}>
              <Card className="overflow-hidden py-0">
                <Link to={`/jobs/${p.id}`}>
                  {p.thumbnailUrl && <img src={p.thumbnailUrl} alt="" className="aspect-video w-full object-cover" />}
                </Link>
                <CardContent className="space-y-3 pb-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={p.status} />
                    <SeverityBadge level={p.severityLevel} />
                    <span className="ml-auto text-sm text-muted-foreground">Priority {Math.round(p.priorityScore)}</span>
                  </div>
                  <div>
                    <div className="font-medium">{p.address ?? "No address"}</div>
                    <div className="text-sm text-muted-foreground">
                      {p.zoneName ?? "Unzoned"} · reported {formatAge(p.firstReportedAt)} ago · {p.reportCount} reports
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button asChild size="lg" className="flex-1">
                      <a href={googleMapsUrl(p.lat, p.lng)} target="_blank" rel="noreferrer">
                        <NavigationIcon />
                        Navigate
                      </a>
                    </Button>
                    <Button asChild size="lg" variant="outline" className="flex-1">
                      <Link to={`/jobs/${p.id}`}>Open</Link>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Write `web/src/features/crew/job-detail-page.tsx`**

```tsx
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftIcon, NavigationIcon } from "lucide-react";
import { Link, useParams } from "react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { SeverityBadge, StatusBadge } from "@/components/badges";
import { errorMessage } from "@/api/client";
import { getPothole } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";
import { useAuth } from "@/auth/auth-context";
import { shortId } from "@/lib/format";
import { googleMapsUrl } from "@/features/map/google-maps";
import { NotesTab } from "@/features/potholes/detail-tabs";
import { MeasurementsPanel } from "@/features/potholes/measurements-panel";
import { PhotoGallery } from "@/features/potholes/photo-gallery";
import { PotholeActions } from "@/features/potholes/pothole-actions";

export function JobDetailPage() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const detail = useQuery({ queryKey: queryKeys.potholes.detail(id), queryFn: () => getPothole(id) });

  if (detail.isPending) return <Skeleton className="mx-auto h-96 max-w-2xl" />;
  if (detail.isError) {
    return (
      <Alert variant="destructive" className="mx-auto max-w-2xl">
        <AlertDescription>{errorMessage(detail.error)}</AlertDescription>
      </Alert>
    );
  }
  const p = detail.data;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Button asChild variant="ghost" size="sm">
        <Link to="/jobs">
          <ArrowLeftIcon />
          My jobs
        </Link>
      </Button>
      <div className="space-y-2">
        <h1 className="text-xl font-semibold">{p.address ?? `Pothole ${shortId(p.id)}`}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={p.status} />
          <SeverityBadge level={p.severityLevel} />
          <span className="text-sm text-muted-foreground">{p.zoneName ?? "Unzoned"} · #{shortId(p.id)}</span>
        </div>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button asChild size="lg" variant="outline" className="sm:flex-1">
          <a href={googleMapsUrl(p.lat, p.lng)} target="_blank" rel="noreferrer">
            <NavigationIcon />
            Navigate
          </a>
        </Button>
        {user && <PotholeActions pothole={p} user={user} size="lg" className="sm:flex-1 [&>button]:flex-1" />}
      </div>
      {p.status === "IN_REPAIR" && (
        <p className="text-sm text-muted-foreground">Mark fixed asks for a photo of the finished repair.</p>
      )}
      <PhotoGallery reports={p.reports} />
      <MeasurementsPanel pothole={p} />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Notes</CardTitle>
        </CardHeader>
        <CardContent>
          <NotesTab potholeId={p.id} notes={p.notes} />
        </CardContent>
      </Card>
    </div>
  );
}
```

- [ ] **Step 3: Register the routes**

In `web/src/app/routes.tsx` add the imports:

```tsx
import { JobDetailPage } from "@/features/crew/job-detail-page";
import { MyJobsPage } from "@/features/crew/my-jobs-page";
```

and replace `export const crewRoutes: RouteObject[] = [];` with:

```tsx
export const crewRoutes: RouteObject[] = [
  { path: "jobs", Component: MyJobsPage },
  { path: "jobs/:id", Component: JobDetailPage },
];
```

- [ ] **Step 4: Type-check, test, manual check (phone width)**

Run: `npm run typecheck -w @pothole/web && npm test -w @pothole/web`
Expected: exits 0; all tests PASS.

Sign in as `crew@demo.my` / `demo1234` with DevTools device toolbar at 390 px. Expected: `/jobs` shows full-width cards (KL City Centre jobs only) with photo, badges, address; Navigate opens `https://www.google.com/maps/dir/?api=1&destination=…` in a new tab. Open an Assigned job → only "Start repair" is offered → tap → status In repair → "Mark fixed" appears; the dialog keeps "Mark fixed" disabled until a photo is chosen; choose any image → confirm → status Fixed, the proof photo shows in Notes, and the job leaves My Jobs. Add a plain note → appears in Notes. Visiting `/potholes` as crew redirects to `/jobs`.

- [ ] **Step 5: Commit**

```bash
git add web/src/features/crew web/src/app/routes.tsx
git commit -m "feat(web): add crew job list and job detail with proof-photo repair flow"
```

---

### Task 14: Final verification

- [ ] **Step 1: Check the final route table**

`web/src/app/routes.tsx` must now contain:

```tsx
export const adminRoutes: RouteObject[] = [
  { path: "dashboard", Component: DashboardPage },
  { path: "map", Component: MapPage },
  { path: "potholes", Component: PotholesPage },
  { path: "potholes/:id", Component: PotholeDetailPage },
  { path: "devices", Component: DevicesPage },
  { path: "zones", Component: ZonesPage },
  { path: "users", Component: UsersPage },
];

export const crewRoutes: RouteObject[] = [
  { path: "jobs", Component: MyJobsPage },
  { path: "jobs/:id", Component: JobDetailPage },
];
```

- [ ] **Step 2: Run the full suite and build**

Run: `npm test -w @pothole/shared && npm test -w @pothole/web && npm run typecheck -w @pothole/web && npm run build -w @pothole/web`
Expected: all tests PASS (web adds filter-bar, pothole-actions and google-maps to the Plan 5a files); tsc exits 0; `vite build` prints `✓ built`. A chunk-size warning from Vite is acceptable.

- [ ] **Step 3: End-to-end walkthrough in mock mode**

Run `npm run dev -w @pothole/web` and, as admin: Dashboard → click "Critical open" → Potholes filtered by Critical → open one → Verify → Assign to the zone's crew. Sign out, sign in as that zone's crew (`crew@demo.my` covers KL City Centre, `crew2@demo.my` Bangsar, `crew3@demo.my` Cheras, `crew4@demo.my` Kepong) → the job is in My Jobs → Start repair → Mark fixed with a photo. Sign back in as admin → the ticket shows Fixed with the full history; Reopen returns it to New. Toggle dark mode on each screen; nothing is unreadable.

- [ ] **Step 4: Confirm a clean tree**

Run: `git status --short`
Expected: no output.

---

## Spec Coverage (Plan 5b)

| Spec §8 item | Task(s) |
|---|---|
| Dashboard: KPI cards (open, new today, critical open, avg days-to-fix, overdue > SLA, devices offline) | 8 |
| Dashboard: charts (reports/day 30 d, open by zone, status breakdown), needs attention (top priority, NEEDS_REVIEW, recurring) | 8 |
| Map: clustered markers coloured by severity, shape by status, filter bar, side sheet with photo + quick actions | 4, 9 |
| Potholes: table sorted by priority, columns thumbnail/ID/zone/severity/status/AI/reports/age/assignee, filters + search, bulk verify/reject/assign | 1, 5 |
| Pothole detail: header badges, recurring banner linking previous, gallery with AI descriptions, measurements (method + confidence, low greyed), mini-map with report points, actions Verify/Reject/Assign/Reopen, tabs Reports/Notes/History | 2, 3, 6, 7 |
| Devices: online, last seen, firmware, battery, reports 24 h; register (key shown once), disable, rotate key | 10 |
| Zones / Ignore Zones: map with draw tools, list, delete | 11 |
| Users: create, deactivate, role, zone, reset password | 12 |
| Crew My Jobs: cards by priority, Navigate (Google Maps) | 4, 13 |
| Crew Job detail: photos, measurements, notes, Start Repair, Mark Fixed with camera proof photo | 2, 3, 13 |
| §4.5 transition rules in the UI (buttons from `allowedTransitions`, server/mocks enforce) | 3 |
| §11 frontend tests: filter bar, role-based action buttons (status badges + API client in 5a) | 1, 3 |
