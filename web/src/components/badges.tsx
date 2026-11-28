import type { AiVerdict, PotholeStatus, SeverityLevel } from "@pothole/shared";
import { Badge } from "@/components/ui/badge";
import { AI_VERDICT_LABEL, SEVERITY_COLOR, SEVERITY_LABEL, STATUS_LABEL } from "@/lib/labels";
import { cn } from "@/lib/utils";

const STATUS_CLASS: Record<PotholeStatus, string> = {
  NEW: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  VERIFIED: "bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300",
  ASSIGNED: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300",
  IN_REPAIR: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  FIXED: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  REJECTED: "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
};

const VERDICT_CLASS: Record<AiVerdict, string> = {
  PENDING: "text-muted-foreground",
  CONFIRMED: "border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300",
  SUSPECTED_FALSE: "border-red-300 text-red-700 dark:border-red-900 dark:text-red-300",
  NEEDS_REVIEW: "border-amber-300 text-amber-700 dark:border-amber-800 dark:text-amber-300",
  UNAVAILABLE: "text-muted-foreground",
};

export function StatusBadge({ status, className }: { status: PotholeStatus; className?: string }) {
  return (
    <Badge variant="outline" data-status={status} className={cn("border-transparent", STATUS_CLASS[status], className)}>
      {STATUS_LABEL[status]}
    </Badge>
  );
}

export function SeverityBadge({ level, className }: { level: SeverityLevel; className?: string }) {
  return (
    <Badge variant="outline" data-severity={level} className={cn("gap-1.5", className)}>
      <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: SEVERITY_COLOR[level] }} />
      {SEVERITY_LABEL[level]}
    </Badge>
  );
}

export function AiVerdictBadge({ verdict, className }: { verdict: AiVerdict; className?: string }) {
  return (
    <Badge variant="outline" data-verdict={verdict} className={cn(VERDICT_CLASS[verdict], className)}>
      {AI_VERDICT_LABEL[verdict]}
    </Badge>
  );
}
