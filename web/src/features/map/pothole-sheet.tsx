import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { AiVerdictBadge, SeverityBadge, StatusBadge } from "@/components/badges";
import { getPothole } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";
import { useAuth } from "@/auth/auth-context";
import { formatAge, shortId } from "@/lib/format";
import { PotholeActions } from "@/features/potholes/pothole-actions";

export function PotholeSheet({ potholeId, onClose }: { potholeId: string | null; onClose(): void }) {
  const { user } = useAuth();
  const detail = useQuery({
    queryKey: queryKeys.potholes.detail(potholeId ?? ""),
    queryFn: () => getPothole(potholeId!),
    enabled: potholeId !== null,
  });
  const p = detail.data;

  return (
    <Sheet open={potholeId !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{p ? `Pothole ${shortId(p.id)}` : "Pothole"}</SheetTitle>
          <SheetDescription>{p ? `${p.address ?? "No address"} · ${p.zoneName ?? "Unzoned"}` : "Loading…"}</SheetDescription>
        </SheetHeader>
        {p && user && (
          <div className="space-y-4 px-4 pb-4">
            {p.reports[0] && <img src={p.reports[0].photoUrl} alt="Latest report photo" className="aspect-[4/3] w-full rounded-md object-cover" />}
            <div className="flex flex-wrap gap-2">
              <StatusBadge status={p.status} />
              <SeverityBadge level={p.severityLevel} />
              <AiVerdictBadge verdict={p.aiVerdict} />
            </div>
            <dl className="grid grid-cols-3 gap-2 text-sm">
              <div>
                <dt className="text-muted-foreground">Priority</dt>
                <dd className="font-semibold">{Math.round(p.priorityScore)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Reports</dt>
                <dd className="font-semibold">{p.reportCount}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Age</dt>
                <dd className="font-semibold">{formatAge(p.firstReportedAt)}</dd>
              </div>
            </dl>
            <PotholeActions pothole={p} user={user} />
            <Button asChild variant="outline" className="w-full">
              <Link to={`/potholes/${p.id}`}>Open full details</Link>
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
