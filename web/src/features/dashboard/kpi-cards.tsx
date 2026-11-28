import type { DashboardStats } from "@pothole/shared";
import { Link } from "react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface Kpi {
  label: string;
  value: number | string;
  to?: string;
  alert?: boolean;
}

export function KpiCards({ kpis, slaDays }: { kpis: DashboardStats["kpis"]; slaDays: number }) {
  const items: Kpi[] = [
    { label: "Open potholes", value: kpis.open, to: "/potholes" },
    // "Today" is the UTC date, matching the list's `from` filter.
    { label: "New today", value: kpis.newToday, to: `/potholes?from=${new Date().toISOString().slice(0, 10)}` },
    // No link: the list has no "open only" filter, so severity=CRITICAL would also show fixed and rejected ones.
    { label: "Critical open", value: kpis.criticalOpen, alert: kpis.criticalOpen > 0 },
    { label: "Avg days to fix", value: kpis.avgDaysToFix ?? "—" },
    { label: `Overdue (> ${slaDays} days)`, value: kpis.overdue, alert: kpis.overdue > 0 },
    { label: "Devices offline", value: kpis.devicesOffline, to: "/devices", alert: kpis.devicesOffline > 0 },
  ];
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
      {items.map((kpi) => {
        const value = <span className={cn("text-3xl font-semibold tabular-nums", kpi.alert && "text-red-600 dark:text-red-400")}>{kpi.value}</span>;
        return (
          <Card key={kpi.label}>
            <CardHeader className="pb-1">
              <CardTitle className="text-sm font-medium text-muted-foreground">{kpi.label}</CardTitle>
            </CardHeader>
            <CardContent>{kpi.to ? <Link to={kpi.to} className="hover:underline">{value}</Link> : value}</CardContent>
          </Card>
        );
      })}
    </div>
  );
}
