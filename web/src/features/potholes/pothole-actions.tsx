import type { PotholeSummary, TransitionRequest, User } from "@pothole/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { allowedTransitions } from "@/lib/transitions";
import { cn } from "@/lib/utils";
import { useAddNote, useTransitionPothole } from "./mutations";
import { AssignDialog, MarkFixedDialog, RejectDialog } from "./transition-dialogs";

export interface PotholeActionsProps {
  pothole: Pick<PotholeSummary, "id" | "status" | "zoneId" | "assignedToId">;
  user: User;
  size?: "sm" | "lg";
  className?: string;
}

type OpenDialog = "reject" | "assign" | "fixed" | null;

export function PotholeActions({ pothole, user, size = "sm", className }: PotholeActionsProps) {
  const transition = useTransitionPothole();
  const addNote = useAddNote();
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const allowed = allowedTransitions(pothole.status, { role: user.role, isAssignee: pothole.assignedToId === user.id });
  if (allowed.length === 0) return null;

  const busy = transition.isPending || addNote.isPending;
  const closeDialog = (open: boolean) => {
    if (!open) setDialog(null);
  };
  const run = (body: TransitionRequest) => transition.mutate({ id: pothole.id, ...body }, { onSuccess: () => setDialog(null) });
  const markFixed = async ({ text, photo }: { text: string; photo: File }) => {
    try {
      await addNote.mutateAsync({ id: pothole.id, text, photo });
      run({ to: "FIXED" });
    } catch {
      // useAddNote already shows the error toast
    }
  };

  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {allowed.includes("VERIFIED") && (
        <Button size={size} disabled={busy} onClick={() => run({ to: "VERIFIED" })}>
          {pothole.status === "ASSIGNED" ? "Unassign" : "Verify"}
        </Button>
      )}
      {allowed.includes("ASSIGNED") && (
        <Button size={size} disabled={busy} onClick={() => setDialog("assign")}>Assign</Button>
      )}
      {allowed.includes("IN_REPAIR") && (
        <Button size={size} disabled={busy} onClick={() => run({ to: "IN_REPAIR" })}>Start repair</Button>
      )}
      {allowed.includes("FIXED") && (
        <Button size={size} disabled={busy} onClick={() => setDialog("fixed")}>Mark fixed</Button>
      )}
      {allowed.includes("NEW") && (
        <Button size={size} variant="outline" disabled={busy} onClick={() => run({ to: "NEW" })}>Reopen</Button>
      )}
      {allowed.includes("REJECTED") && (
        <Button size={size} variant="destructive" disabled={busy} onClick={() => setDialog("reject")}>Reject</Button>
      )}
      <RejectDialog open={dialog === "reject"} onOpenChange={closeDialog} pending={busy} onConfirm={(reason) => run({ to: "REJECTED", rejectionReason: reason })} />
      <AssignDialog
        open={dialog === "assign"}
        onOpenChange={closeDialog}
        pending={busy}
        zoneId={pothole.zoneId}
        onConfirm={(crewId) => run({ to: "ASSIGNED", assignedToId: crewId })}
      />
      <MarkFixedDialog open={dialog === "fixed"} onOpenChange={closeDialog} pending={busy} onConfirm={(input) => void markFixed(input)} />
    </div>
  );
}
