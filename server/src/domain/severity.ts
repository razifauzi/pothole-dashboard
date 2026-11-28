import { scoring } from "../config/scoring";

export type SeverityLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

const RANK: Record<SeverityLevel, number> = { LOW: 0, MEDIUM: 1, HIGH: 2, CRITICAL: 3 };

const round2 = (n: number) => Math.round(n * 100) / 100;

export function speedFactor(speedKmh: number | null | undefined): number {
  if (speedKmh == null) return 1;
  const { referenceSpeedKmh, minFactor, maxFactor } = scoring.severity;
  const raw = referenceSpeedKmh / Math.max(speedKmh, 1);
  return Math.min(Math.max(raw, minFactor), maxFactor);
}

export function levelFor(score: number): SeverityLevel {
  const t = scoring.severity.thresholds;
  if (score < t.medium) return "LOW";
  if (score < t.high) return "MEDIUM";
  if (score < t.critical) return "HIGH";
  return "CRITICAL";
}

export function computeSeverity(
  peakG: number | null | undefined,
  speedKmh: number | null | undefined,
): { score: number; level: SeverityLevel } {
  if (peakG == null) return { score: 0, level: "LOW" };
  const score = round2(peakG * speedFactor(speedKmh));
  return { score, level: levelFor(score) };
}

export function maxSeverity(a: SeverityLevel, b: SeverityLevel): SeverityLevel {
  return RANK[a] >= RANK[b] ? a : b;
}
