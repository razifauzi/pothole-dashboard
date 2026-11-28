import { useQuery } from "@tanstack/react-query";
import { ArrowLeftIcon, RepeatIcon } from "lucide-react";
import { Link, useParams } from "react-router";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AiVerdictBadge, SeverityBadge, StatusBadge } from "@/components/badges";
import { errorMessage } from "@/api/client";
import { getPothole } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";
import { useAuth } from "@/auth/auth-context";
import { formatDateTime, shortId } from "@/lib/format";
import { REJECTION_REASON_LABEL } from "@/lib/labels";
import { HistoryTab, NotesTab, ReportsTab } from "./detail-tabs";
import { MeasurementsPanel } from "./measurements-panel";
import { PhotoGallery } from "./photo-gallery";
import { PotholeActions } from "./pothole-actions";
import { ReportPointsMap } from "./report-points-map";

export function PotholeDetailPage() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const detail = useQuery({ queryKey: queryKeys.potholes.detail(id), queryFn: () => getPothole(id) });

  if (detail.isPending) return <Skeleton className="h-96 w-full" />;
  if (detail.isError) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{errorMessage(detail.error)}</AlertDescription>
      </Alert>
    );
  }
  const p = detail.data;

  return (
    <div className="space-y-4">
      <Button asChild variant="ghost" size="sm">
        <Link to="/potholes">
          <ArrowLeftIcon />
          Potholes
        </Link>
      </Button>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">Pothole {shortId(p.id)}</h1>
          <p className="text-sm text-muted-foreground">
            {p.address ?? "No address"} · {p.zoneName ?? "Unzoned"} · first reported {formatDateTime(p.firstReportedAt)}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={p.status} />
            <SeverityBadge level={p.severityLevel} />
            <AiVerdictBadge verdict={p.aiVerdict} />
            <span className="text-sm text-muted-foreground">
              Priority <span className="font-semibold text-foreground">{Math.round(p.priorityScore)}</span> · {p.reportCount} reports
              {p.assignedToName && ` · assigned to ${p.assignedToName}`}
            </span>
          </div>
        </div>
        {user && <PotholeActions pothole={p} user={user} />}
      </div>

      {p.isRecurring && p.previousPotholeId && (
        <Alert>
          <RepeatIcon />
          <AlertTitle>Recurring pothole</AlertTitle>
          <AlertDescription>
            This spot was repaired within the last 90 days.{" "}
            <Link className="underline underline-offset-4" to={`/potholes/${p.previousPotholeId}`}>View the previous ticket</Link>
          </AlertDescription>
        </Alert>
      )}
      {p.status === "REJECTED" && p.rejectionReason && (
        <Alert>
          <AlertTitle>Rejected: {REJECTION_REASON_LABEL[p.rejectionReason]}</AlertTitle>
        </Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <PhotoGallery reports={p.reports} className="lg:col-span-2" />
        <div className="space-y-4">
          <MeasurementsPanel pothole={p} />
          <ReportPointsMap pothole={p} />
        </div>
      </div>

      <Tabs defaultValue="reports">
        <TabsList>
          <TabsTrigger value="reports">Reports ({p.reports.length})</TabsTrigger>
          <TabsTrigger value="notes">Notes ({p.notes.length})</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>
        <TabsContent value="reports"><ReportsTab reports={p.reports} /></TabsContent>
        <TabsContent value="notes"><NotesTab potholeId={p.id} notes={p.notes} /></TabsContent>
        <TabsContent value="history"><HistoryTab potholeId={p.id} /></TabsContent>
      </Tabs>
    </div>
  );
}
