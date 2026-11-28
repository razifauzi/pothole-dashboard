import { useQuery } from "@tanstack/react-query";
import { ArrowLeftIcon, NavigationIcon } from "lucide-react";
import { Link, useParams } from "react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { SeverityBadge, StatusBadge } from "@/components/badges";
import { errorMessage } from "@/api/client";
import { getPothole } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";
import { useAuth } from "@/auth/auth-context";
import { shortId } from "@/lib/format";
import { googleMapsUrl } from "@/features/map/google-maps";
import { NotesTab } from "@/features/potholes/detail-tabs";
import { MeasurementsPanel } from "@/features/potholes/measurements-panel";
import { PhotoGallery } from "@/features/potholes/photo-gallery";
import { PotholeActions } from "@/features/potholes/pothole-actions";

export function JobDetailPage() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const detail = useQuery({ queryKey: queryKeys.potholes.detail(id), queryFn: () => getPothole(id) });

  if (detail.isPending) return <Skeleton className="mx-auto h-96 max-w-2xl" />;
  if (detail.isError) {
    return (
      <Alert variant="destructive" className="mx-auto max-w-2xl">
        <AlertDescription>{errorMessage(detail.error)}</AlertDescription>
      </Alert>
    );
  }
  const p = detail.data;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Button asChild variant="ghost" size="sm">
        <Link to="/jobs">
          <ArrowLeftIcon />
          My jobs
        </Link>
      </Button>
      <div className="space-y-2">
        <h1 className="text-xl font-semibold">{p.address ?? `Pothole ${shortId(p.id)}`}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={p.status} />
          <SeverityBadge level={p.severityLevel} />
          <span className="text-sm text-muted-foreground">{p.zoneName ?? "Unzoned"} · #{shortId(p.id)}</span>
        </div>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button asChild size="lg" variant="outline" className="sm:flex-1">
          <a href={googleMapsUrl(p.lat, p.lng)} target="_blank" rel="noreferrer">
            <NavigationIcon />
            Navigate
          </a>
        </Button>
        {user && <PotholeActions pothole={p} user={user} size="lg" className="sm:flex-1 [&>button]:flex-1" />}
      </div>
      {p.status === "IN_REPAIR" && (
        <p className="text-sm text-muted-foreground">Mark fixed asks for a photo of the finished repair.</p>
      )}
      <PhotoGallery reports={p.reports} />
      <MeasurementsPanel pothole={p} />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Notes</CardTitle>
        </CardHeader>
        <CardContent>
          <NotesTab potholeId={p.id} notes={p.notes} />
        </CardContent>
      </Card>
    </div>
  );
}
