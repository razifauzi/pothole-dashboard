import type { AiVerdict, SeverityLevel } from "@pothole/shared";

const SEVERITY_WEIGHT: Record<SeverityLevel, number> = { LOW: 0.25, MEDIUM: 0.5, HIGH: 0.75, CRITICAL: 1 };
const AI_WEIGHT: Record<AiVerdict, number> = {
  CONFIRMED: 1,
  PENDING: 0.5,
  NEEDS_REVIEW: 0.5,
  UNAVAILABLE: 0.5,
  SUSPECTED_FALSE: 0,
};

export interface PriorityInput {
  severityLevel: SeverityLevel;
  reportCount: number;
  areaCm2: number | null;
  firstReportedAt: string;
  aiVerdict: AiVerdict;
}

/** Spec §4.3, rounded to one decimal. The real server owns this formula; this copy only feeds mock data. */
export function priorityScore(p: PriorityInput, now: number = Date.now()): number {
  const daysOpen = Math.max(0, (now - Date.parse(p.firstReportedAt)) / 86_400_000);
  const score =
    40 * SEVERITY_WEIGHT[p.severityLevel] +
    20 * Math.min(Math.log2(1 + p.reportCount) / Math.log2(11), 1) +
    15 * Math.min((p.areaCm2 ?? 0) / 2000, 1) +
    15 * Math.min(daysOpen / 30, 1) +
    10 * AI_WEIGHT[p.aiVerdict];
  return Math.round(score * 10) / 10;
}
