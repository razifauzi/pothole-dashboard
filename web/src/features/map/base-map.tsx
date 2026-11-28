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
