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
    mutationFn: (geometry: GeoPolygon): Promise<unknown> =>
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
      // Potholes in a deleted zone become unzoned.
      if (of === "zones") {
        void queryClient.invalidateQueries({ queryKey: queryKeys.potholes.all });
        void queryClient.invalidateQueries({ queryKey: queryKeys.stats });
      }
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
