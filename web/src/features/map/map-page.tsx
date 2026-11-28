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
