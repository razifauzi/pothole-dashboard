import { scoring } from "../config/scoring";
import type { SeverityLevel } from "./severity";

export type AiVerdict = "PENDING" | "CONFIRMED" | "SUSPECTED_FALSE" | "NEEDS_REVIEW" | "UNAVAILABLE";

export interface PriorityInput {
  severityLevel: SeverityLevel;
  reportCount: number;
  areaCm2: number | null;
  firstReportedAt: Date;
  aiVerdict: AiVerdict;
  now?: Date;
}

const SEVERITY_VALUE: Record<SeverityLevel, number> = { LOW: 0.25, MEDIUM: 0.5, HIGH: 0.75, CRITICAL: 1 };
const AI_VALUE: Record<AiVerdict, number> = {
  CONFIRMED: 1,
  SUSPECTED_FALSE: 0,
  PENDING: 0.5,
  NEEDS_REVIEW: 0.5,
  UNAVAILABLE: 0.5,
};

export function computePriority(input: PriorityInput): number {
  const p = scoring.priority;
  const w = p.weights;
  const now = input.now ?? new Date();

  const reports = Math.min(Math.log2(1 + input.reportCount) / Math.log2(1 + p.reportsSaturation), 1);
  const area = Math.min((input.areaCm2 ?? 0) / p.areaSaturationCm2, 1);
  const daysOpen = Math.max(0, (now.getTime() - input.firstReportedAt.getTime()) / 86_400_000);
  const age = Math.min(daysOpen / p.ageSaturationDays, 1);

  const score =
    w.severity * SEVERITY_VALUE[input.severityLevel] +
    w.reports * reports +
    w.area * area +
    w.age * age +
    w.ai * AI_VALUE[input.aiVerdict];

  return Math.round(score * 10) / 10;
}
