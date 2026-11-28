import type { DashboardStats, PotholeSummary } from "@pothole/shared";
import { Link } from "react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SeverityBadge, StatusBadge } from "@/components/badges";
import { shortId } from "@/lib/format";

function PotholeList({ items }: { items: PotholeSummary[] }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">Nothing here.</p>;
  return (
    <ul className="divide-y">
      {items.map((p) => (
        <li key={p.id}>
          <Link to={`/potholes/${p.id}`} className="flex items-center gap-2 py-2 text-sm hover:bg-muted/50">
            <span className="font-mono">{shortId(p.id)}</span>
            <SeverityBadge level={p.severityLevel} />
            <StatusBadge status={p.status} />
            <span className="ml-auto truncate text-muted-foreground">{p.zoneName ?? "Unzoned"}</span>
            <span className="w-8 text-right font-medium tabular-nums">{Math.round(p.priorityScore)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function NeedsAttention({ stats }: { stats: DashboardStats }) {
  const sections = [
    { title: "Top priority", items: stats.topPriority },
    { title: "AI needs review", items: stats.needsReview },
    { title: "Recurring", items: stats.recurring },
  ];
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {sections.map((s) => (
        <Card key={s.title}>
          <CardHeader>
            <CardTitle className="text-base">{s.title}</CardTitle>
          </CardHeader>
          <CardContent>
            <PotholeList items={s.items} />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
