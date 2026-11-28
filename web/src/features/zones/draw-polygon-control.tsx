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
