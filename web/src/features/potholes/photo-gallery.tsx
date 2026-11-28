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
