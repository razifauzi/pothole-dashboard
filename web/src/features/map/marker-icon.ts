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
