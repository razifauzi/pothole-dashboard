import type { AiVerdict, AuditEvent, Note, PotholeStatus, RejectionReason, Report } from "@pothole/shared";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { SeverityBadge } from "@/components/badges";
import { errorMessage } from "@/api/client";
import { getAudit } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";
import { formatDateTime, formatPercent } from "@/lib/format";
import {
  AI_VERDICT_LABEL, AUDIT_ACTION_LABEL, MEASUREMENT_METHOD_LABEL, REJECTION_REASON_LABEL, STATUS_LABEL,
} from "@/lib/labels";
import { useAddNote } from "./mutations";

export function ReportsTab({ reports }: { reports: Report[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Captured</TableHead>
            <TableHead>Device</TableHead>
            <TableHead>Severity</TableHead>
            <TableHead className="text-right">Peak g</TableHead>
            <TableHead className="text-right">Speed</TableHead>
            <TableHead className="text-right">GPS ±</TableHead>
            <TableHead>Measured by</TableHead>
            <TableHead>AI</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {reports.map((r) => (
            <TableRow key={r.id}>
              <TableCell className="whitespace-nowrap">{formatDateTime(r.capturedAt)}</TableCell>
              <TableCell>{r.deviceName}</TableCell>
              <TableCell><SeverityBadge level={r.severityLevel} /></TableCell>
              <TableCell className="text-right">{r.peakG ?? "—"}</TableCell>
              <TableCell className="text-right">{r.speedKmh === null ? "—" : `${r.speedKmh} km/h`}</TableCell>
              <TableCell className={r.lowConfidenceLocation ? "text-right text-amber-600" : "text-right"}>
                {r.gpsAccuracyM === null ? "—" : `${r.gpsAccuracyM} m`}
              </TableCell>
              <TableCell>
                {r.measurementMethod ? `${MEASUREMENT_METHOD_LABEL[r.measurementMethod]} (${formatPercent(r.measurementConfidence)})` : "—"}
              </TableCell>
              <TableCell>{r.ai?.status === "DONE" ? (r.ai.isPothole ? "Pothole" : "Not pothole") : (r.ai?.status.toLowerCase() ?? "—")}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function NoteForm({ potholeId }: { potholeId: string }) {
  const addNote = useAddNote();
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);

  function submit(event: FormEvent) {
    event.preventDefault();
    addNote.mutate(
      { id: potholeId, text: text.trim(), photo: photo ?? undefined },
      {
        onSuccess: () => {
          setText("");
          setPhoto(null);
          setFileInputKey((k) => k + 1);
          toast.success("Note added");
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <Label htmlFor="note-text">Add a note</Label>
      <Textarea id="note-text" placeholder="What did you see or do?" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex flex-wrap items-center gap-2">
        <Input
          key={fileInputKey}
          type="file"
          accept="image/*"
          capture="environment"
          aria-label="Attach photo"
          className="w-auto"
          onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
        />
        <Button type="submit" size="sm" disabled={addNote.isPending || !text.trim()}>Add note</Button>
      </div>
    </form>
  );
}

export function NotesTab({ potholeId, notes }: { potholeId: string; notes: Note[] }) {
  return (
    <div className="space-y-4">
      {notes.length === 0 ? (
        <p className="text-sm text-muted-foreground">No notes yet.</p>
      ) : (
        <ul className="space-y-3">
          {notes.map((n) => (
            <li key={n.id} className="rounded-md border p-3 text-sm">
              <div className="mb-1 flex justify-between gap-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{n.authorName}</span>
                <span>{formatDateTime(n.createdAt)}</span>
              </div>
              <p className="whitespace-pre-wrap">{n.text}</p>
              {n.photoUrl && (
                <a href={n.photoUrl} target="_blank" rel="noreferrer">
                  <img src={n.photoUrl} alt="Note attachment" className="mt-2 max-h-40 rounded-md object-cover" />
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
      <NoteForm potholeId={potholeId} />
    </div>
  );
}

const statusText = (value: unknown) => (typeof value === "string" && value in STATUS_LABEL ? STATUS_LABEL[value as PotholeStatus] : "?");

export function describeAuditEvent(event: AuditEvent): string {
  const next = (event.newValue ?? {}) as Record<string, unknown>;
  const prev = (event.oldValue ?? {}) as Record<string, unknown>;
  switch (event.action) {
    case "STATUS_CHANGED": {
      const reason = typeof next.rejectionReason === "string" ? ` (${REJECTION_REASON_LABEL[next.rejectionReason as RejectionReason]})` : "";
      return `Status ${statusText(prev.status)} → ${statusText(next.status)}${reason}`;
    }
    case "REOPENED":
      return `Reopened (was ${statusText(prev.status)})`;
    case "ASSIGNED":
      return `Assigned to ${typeof next.assignedToName === "string" ? next.assignedToName : "crew"}`;
    case "AI_ANALYZED":
      return typeof next.aiVerdict === "string" ? `AI verdict: ${AI_VERDICT_LABEL[next.aiVerdict as AiVerdict]}` : AUDIT_ACTION_LABEL.AI_ANALYZED;
    default:
      return AUDIT_ACTION_LABEL[event.action];
  }
}

export function HistoryTab({ potholeId }: { potholeId: string }) {
  const audit = useQuery({ queryKey: queryKeys.potholes.audit(potholeId), queryFn: () => getAudit(potholeId) });
  if (audit.isPending) return <Skeleton className="h-32 w-full" />;
  if (audit.isError) return <p className="text-sm text-destructive">{errorMessage(audit.error)}</p>;
  return (
    <ol className="space-y-3 border-l pl-4">
      {audit.data.map((e) => (
        <li key={e.id} className="text-sm">
          <div className="font-medium">{describeAuditEvent(e)}</div>
          <div className="text-xs text-muted-foreground">
            {formatDateTime(e.createdAt)} · {e.actorName ?? e.actorType.toLowerCase()}
          </div>
        </li>
      ))}
    </ol>
  );
}
