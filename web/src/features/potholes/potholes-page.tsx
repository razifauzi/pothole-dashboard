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
