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
