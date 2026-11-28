import type { GeoPolygon } from "@pothole/shared";

/** Ray casting on the outer ring. Coordinates are GeoJSON [lng, lat]. */
export function pointInPolygon(lat: number, lng: number, polygon: GeoPolygon): boolean {
  const ring = polygon.coordinates[0]!;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function rectPolygon(minLng: number, minLat: number, maxLng: number, maxLat: number): GeoPolygon {
  return {
    type: "Polygon",
    coordinates: [[[minLng, minLat], [maxLng, minLat], [maxLng, maxLat], [minLng, maxLat], [minLng, minLat]]],
  };
}
