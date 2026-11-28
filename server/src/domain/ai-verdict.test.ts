import { describe, expect, it } from "vitest";
import { aggregateVerdict, type AnalysisSnapshot } from "./ai-verdict";

function done(o: Partial<AnalysisSnapshot> = {}): AnalysisSnapshot {
  return {
    status: "DONE",
    isPothole: true,
    confidence: 0.9,
    visualSeverity: "MEDIUM",
    photoQuality: "GOOD",
    sensorSeverity: "MEDIUM",
    analyzedAt: new Date("2026-11-28T10:00:00Z"),
    ...o,
  };
}
const failed: AnalysisSnapshot = {
  status: "FAILED",
  isPothole: null,
  confidence: null,
  visualSeverity: null,
  photoQuality: null,
  sensorSeverity: "LOW",
  analyzedAt: null,
};
const pending: AnalysisSnapshot = { ...failed, status: "PENDING" };

describe("aggregateVerdict", () => {
  it("is PENDING with no analyses or only pending ones", () => {
    expect(aggregateVerdict([])).toBe("PENDING");
    expect(aggregateVerdict([pending])).toBe("PENDING");
    expect(aggregateVerdict([failed, pending])).toBe("PENDING");
  });

  it("is UNAVAILABLE when every analysis failed", () => {
    expect(aggregateVerdict([failed])).toBe("UNAVAILABLE");
    expect(aggregateVerdict([failed, failed])).toBe("UNAVAILABLE");
  });

  it("confirms a confident pothole", () => {
    expect(aggregateVerdict([done()])).toBe("CONFIRMED");
    expect(aggregateVerdict([done({ confidence: 0.7 })])).toBe("CONFIRMED");
  });

  it("flags a confident non-pothole as SUSPECTED_FALSE", () => {
    expect(aggregateVerdict([done({ isPothole: false, confidence: 0.85 })])).toBe("SUSPECTED_FALSE");
  });

  it("needs review when confidence is low either way", () => {
    expect(aggregateVerdict([done({ confidence: 0.69 })])).toBe("NEEDS_REVIEW");
    expect(aggregateVerdict([done({ isPothole: false, confidence: 0.5 })])).toBe("NEEDS_REVIEW");
  });

  it("needs review when the photo is unusable", () => {
    expect(aggregateVerdict([done({ photoQuality: "UNUSABLE" })])).toBe("NEEDS_REVIEW");
  });

  it("needs review when sensor and visual severity are 2+ levels apart", () => {
    expect(aggregateVerdict([done({ sensorSeverity: "LOW", visualSeverity: "HIGH" })])).toBe("NEEDS_REVIEW");
    expect(aggregateVerdict([done({ sensorSeverity: "CRITICAL", visualSeverity: "MEDIUM" })])).toBe("NEEDS_REVIEW");
    expect(aggregateVerdict([done({ sensorSeverity: "LOW", visualSeverity: "MEDIUM" })])).toBe("CONFIRMED");
  });

  it("skips the severity check when the report had no sensor severity", () => {
    expect(aggregateVerdict([done({ sensorSeverity: null, visualSeverity: "CRITICAL" })])).toBe("CONFIRMED");
  });

  it("uses the latest DONE analysis and ignores later failures", () => {
    const older = done({ isPothole: false, confidence: 0.9, analyzedAt: new Date("2026-11-28T09:00:00Z") });
    const newer = done({ analyzedAt: new Date("2026-11-28T11:00:00Z") });
    expect(aggregateVerdict([newer, older, failed])).toBe("CONFIRMED");
    expect(aggregateVerdict([older, failed])).toBe("SUSPECTED_FALSE");
  });
});
