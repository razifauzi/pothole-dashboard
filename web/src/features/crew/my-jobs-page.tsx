import type { PotholeListParams, PotholeStatus } from "@pothole/shared";
import { useQuery } from "@tanstack/react-query";
import { NavigationIcon } from "lucide-react";
import { Link } from "react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { SeverityBadge, StatusBadge } from "@/components/badges";
import { errorMessage } from "@/api/client";
import { listPotholes } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";
import { formatAge } from "@/lib/format";

const ageText = (iso: string) => {
  const age = formatAge(iso);
  return age === "just now" ? age : `${age} ago`;
};
import { googleMapsUrl } from "@/features/map/google-maps";

const ACTIVE: readonly PotholeStatus[] = ["ASSIGNED", "IN_REPAIR"];
const PARAMS: PotholeListParams = { sort: "priority", pageSize: 100 };

export function MyJobsPage() {
  const jobs = useQuery({ queryKey: queryKeys.potholes.list(PARAMS), queryFn: () => listPotholes(PARAMS) });
  const active = (jobs.data?.items ?? []).filter((p) => ACTIVE.includes(p.status));

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">My jobs</h1>
        <p className="text-sm text-muted-foreground">Highest priority first. New assignments appear automatically.</p>
      </div>
      {jobs.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : jobs.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage(jobs.error)}</AlertDescription>
        </Alert>
      ) : active.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">No open jobs right now.</p>
      ) : (
        <ul className="space-y-3">
          {active.map((p) => (
            <li key={p.id}>
              <Card className="overflow-hidden py-0">
                <Link to={`/jobs/${p.id}`}>
                  {p.thumbnailUrl && <img src={p.thumbnailUrl} alt="" className="aspect-video w-full object-cover" />}
                </Link>
                <CardContent className="space-y-3 pb-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={p.status} />
                    <SeverityBadge level={p.severityLevel} />
                    <span className="ml-auto text-sm text-muted-foreground">Priority {Math.round(p.priorityScore)}</span>
                  </div>
                  <div>
                    <div className="font-medium">{p.address ?? "No address"}</div>
                    <div className="text-sm text-muted-foreground">
                      {p.zoneName ?? "Unzoned"} · reported {ageText(p.firstReportedAt)} · {p.reportCount} reports
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button asChild size="lg" className="flex-1">
                      <a href={googleMapsUrl(p.lat, p.lng)} target="_blank" rel="noreferrer">
                        <NavigationIcon />
                        Navigate
                      </a>
                    </Button>
                    <Button asChild size="lg" variant="outline" className="flex-1">
                      <Link to={`/jobs/${p.id}`}>Open</Link>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
