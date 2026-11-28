import { useQuery } from "@tanstack/react-query";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/api/client";
import { getDashboardStats } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";
import { DashboardCharts } from "./dashboard-charts";
import { KpiCards } from "./kpi-cards";
import { NeedsAttention } from "./needs-attention";

export function DashboardPage() {
  const stats = useQuery({ queryKey: queryKeys.stats, queryFn: getDashboardStats });
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Dashboard</h1>
      {stats.isPending ? (
        <Skeleton className="h-96 w-full" />
      ) : stats.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage(stats.error)}</AlertDescription>
        </Alert>
      ) : (
        <>
          <KpiCards kpis={stats.data.kpis} slaDays={stats.data.slaDays} />
          <DashboardCharts stats={stats.data} />
          <div className="space-y-2">
            <h2 className="text-lg font-semibold">Needs attention</h2>
            <NeedsAttention stats={stats.data} />
          </div>
        </>
      )}
    </div>
  );
}
