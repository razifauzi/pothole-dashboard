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
