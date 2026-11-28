import { ai } from "../config/ai";
import type { AiVerdict } from "./priority";
import type { SeverityLevel } from "./severity";

export interface AnalysisSnapshot {
  status: "PENDING" | "DONE" | "FAILED";
  isPothole: boolean | null;
  confidence: number | null;
  visualSeverity: SeverityLevel | null;
  photoQuality: "GOOD" | "POOR" | "UNUSABLE" | null;
  /** Severity measured by the accelerometer for the analysed report; null when it had no peakG. */
  sensorSeverity: SeverityLevel | null;
  analyzedAt: Date | null;
}

const LEVEL: Record<SeverityLevel, number> = { LOW: 0, MEDIUM: 1, HIGH: 2, CRITICAL: 3 };

/** Pothole-level AI verdict from all analyses of its reports (spec 4.4). */
export function aggregateVerdict(analyses: AnalysisSnapshot[]): AiVerdict {
  const latest = analyses
    .filter((a) => a.status === "DONE")
    .sort((a, b) => (b.analyzedAt?.getTime() ?? 0) - (a.analyzedAt?.getTime() ?? 0))[0];

  if (!latest) {
    return analyses.length > 0 && analyses.every((a) => a.status === "FAILED") ? "UNAVAILABLE" : "PENDING";
  }
  if (latest.photoQuality === "UNUSABLE") return "NEEDS_REVIEW";

  const confident = (latest.confidence ?? 0) >= ai.verdict.confidenceThreshold;
  if (latest.isPothole && confident) {
    const mismatch =
      latest.sensorSeverity != null &&
      latest.visualSeverity != null &&
      Math.abs(LEVEL[latest.sensorSeverity] - LEVEL[latest.visualSeverity]) >= ai.verdict.severityMismatchLevels;
    return mismatch ? "NEEDS_REVIEW" : "CONFIRMED";
  }
  if (latest.isPothole === false && confident) return "SUSPECTED_FALSE";
  return "NEEDS_REVIEW";
}
