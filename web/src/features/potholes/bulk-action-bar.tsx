import type { BulkTransitionRequest, PotholeStatus, PotholeSummary } from "@pothole/shared";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { STATUS_LABEL } from "@/lib/labels";
import { useBulkTransition } from "./mutations";
import { AssignDialog, RejectDialog } from "./transition-dialogs";

const OPEN: readonly PotholeStatus[] = ["NEW", "VERIFIED", "ASSIGNED", "IN_REPAIR"];

export function BulkActionBar({ potholes, onDone }: { potholes: PotholeSummary[]; onDone(): void }) {
  const bulk = useBulkTransition();
  const [dialog, setDialog] = useState<"reject" | "assign" | null>(null);
  const idsIn = (statuses: readonly PotholeStatus[]) => potholes.filter((p) => statuses.includes(p.status)).map((p) => p.id);
  const verifiable = idsIn(["NEW"]);
  const assignable = idsIn(["VERIFIED"]);
  const rejectable = idsIn(OPEN);
  const assignZones = new Set(potholes.filter((p) => p.status === "VERIFIED").map((p) => p.zoneId));
  const sharedZone = assignZones.size === 1 ? [...assignZones][0] : undefined;

  const run = (ids: string[], body: Omit<BulkTransitionRequest, "ids">) => {
    if (ids.length === 0) {
      toast.info(`None of the selected potholes can move to ${STATUS_LABEL[body.to].toLowerCase()}`);
      return;
    }
    bulk.mutate({ ids, ...body }, { onSuccess: () => { setDialog(null); onDone(); } });
  };

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/50 p-2 text-sm">
      <span className="px-2 font-medium">{potholes.length} selected</span>
      <Button size="sm" disabled={bulk.isPending || verifiable.length === 0} onClick={() => run(verifiable, { to: "VERIFIED" })}>
        Verify ({verifiable.length})
      </Button>
      <Button size="sm" variant="secondary" disabled={bulk.isPending || assignable.length === 0} onClick={() => setDialog("assign")}>
        Assign ({assignable.length})
      </Button>
      <Button size="sm" variant="destructive" disabled={bulk.isPending || rejectable.length === 0} onClick={() => setDialog("reject")}>
        Reject ({rejectable.length})
      </Button>
      <Button size="sm" variant="ghost" onClick={onDone}>Clear selection</Button>
      <RejectDialog
        open={dialog === "reject"}
        onOpenChange={(open) => !open && setDialog(null)}
        pending={bulk.isPending}
        count={rejectable.length}
        onConfirm={(reason) => run(rejectable, { to: "REJECTED", rejectionReason: reason })}
      />
      <AssignDialog
        open={dialog === "assign"}
        onOpenChange={(open) => !open && setDialog(null)}
        pending={bulk.isPending}
        zoneId={sharedZone}
        onConfirm={(crewId) => run(assignable, { to: "ASSIGNED", assignedToId: crewId })}
      />
    </div>
  );
}
