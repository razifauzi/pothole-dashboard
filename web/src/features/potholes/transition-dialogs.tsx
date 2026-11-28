import { RejectionReason } from "@pothole/shared";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { listUsers } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";
import { REJECTION_REASON_LABEL } from "@/lib/labels";

interface BaseDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  pending?: boolean;
}

export function RejectDialog({ open, onOpenChange, pending, count = 1, onConfirm }: BaseDialogProps & {
  count?: number;
  onConfirm(reason: RejectionReason): void;
}) {
  const [reason, setReason] = useState<RejectionReason>("NOT_POTHOLE");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{count > 1 ? `Reject ${count} potholes` : "Reject pothole"}</DialogTitle>
          <DialogDescription>Rejected tickets leave the work queue. An admin can reopen them later.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="reject-reason">Reason</Label>
          <NativeSelect id="reject-reason" className="w-full" value={reason} onChange={(e) => setReason(e.target.value as RejectionReason)}>
            {RejectionReason.options.map((r) => (
              <NativeSelectOption key={r} value={r}>{REJECTION_REASON_LABEL[r]}</NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="destructive" disabled={pending} onClick={() => onConfirm(reason)}>Reject</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** zoneId: only crew of that zone are offered (null = unzoned pothole → nobody). undefined = all crew (mixed bulk selection). */
export function AssignDialog({ open, onOpenChange, pending, zoneId, onConfirm }: BaseDialogProps & {
  zoneId: string | null | undefined;
  onConfirm(crewId: string): void;
}) {
  const users = useQuery({ queryKey: queryKeys.users, queryFn: listUsers, enabled: open });
  const crews = (users.data ?? []).filter((u) => u.role === "CREW" && u.active && (zoneId === undefined || u.zoneId === zoneId));
  const [crewId, setCrewId] = useState("");
  const selected = crews.some((c) => c.id === crewId) ? crewId : (crews[0]?.id ?? "");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Assign to crew</DialogTitle>
          <DialogDescription>Only crew members who cover the pothole's zone can be assigned.</DialogDescription>
        </DialogHeader>
        {users.isPending ? (
          <p className="text-sm text-muted-foreground">Loading crew…</p>
        ) : crews.length === 0 ? (
          <p className="text-sm text-muted-foreground">No active crew covers this zone. Add one on the Users page.</p>
        ) : (
          <div className="space-y-2">
            <Label htmlFor="assign-crew">Crew member</Label>
            <NativeSelect id="assign-crew" className="w-full" value={selected} onChange={(e) => setCrewId(e.target.value)}>
              {crews.map((c) => (
                <NativeSelectOption key={c.id} value={c.id}>{c.name}</NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={pending || !selected} onClick={() => onConfirm(selected)}>Assign</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Spec §4.5: IN_REPAIR → FIXED requires a proof photo note. Opens the camera on phones. */
export function MarkFixedDialog({ open, onOpenChange, pending, onConfirm }: BaseDialogProps & {
  onConfirm(input: { text: string; photo: File }): void;
}) {
  const [photo, setPhoto] = useState<File | null>(null);
  const [text, setText] = useState("Repair completed.");
  const preview = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Mark as fixed</DialogTitle>
          <DialogDescription>Take a photo of the finished repair. It is saved as a note on the ticket.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="proof-photo">Proof photo</Label>
            <Input id="proof-photo" type="file" accept="image/*" capture="environment" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
          </div>
          {preview && <img src={preview} alt="Repair proof preview" className="max-h-48 w-full rounded-md object-cover" />}
          <div className="space-y-2">
            <Label htmlFor="proof-note">Note</Label>
            <Textarea id="proof-note" value={text} onChange={(e) => setText(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={pending || !photo || !text.trim()} onClick={() => photo && onConfirm({ text: text.trim(), photo })}>
            Mark fixed
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
